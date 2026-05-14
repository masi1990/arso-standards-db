import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import type { PrismaClient } from "@prisma/client";

import type { MemoryKv } from "../lib/memoryKv.js";

type ServiceDeps = {
  prisma: PrismaClient;
  kv: MemoryKv;
};

export class AdminPasswordResetError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = "AdminPasswordResetError";
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new AdminPasswordResetError(500, `Missing required environment variable: ${name}`, "CONFIG_MISSING");
  return v;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getBaseUrl(): string {
  const base = (process.env.FRONTEND_URL ?? process.env.APP_URL ?? "").trim();
  if (!base) throw new AdminPasswordResetError(500, "Missing FRONTEND_URL/APP_URL for reset links", "URL_MISSING");
  return base;
}

function buildConfirmUrl(token: string): string {
  const base = getBaseUrl();
  const url = new URL("/admin/reset-password", base);
  url.searchParams.set("token", token);
  return url.toString();
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function hashEmailForRateLimit(email: string): string {
  return createHash("sha256").update(normalizeEmail(email)).digest("hex").slice(0, 40);
}

function assertResetPasswordStrength(password: string): void {
  if (password.length < 12) {
    throw new AdminPasswordResetError(400, "Password must be at least 12 characters.", "PASSWORD_WEAK");
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    throw new AdminPasswordResetError(
      400,
      "Password must include upper/lowercase letters, a number, and a symbol.",
      "PASSWORD_WEAK",
    );
  }
}

async function sendEmail(to: string, subject: string, html: string, text: string): Promise<void> {
  const host = requiredEnv("SMTP_HOST");
  const port = Number(process.env.SMTP_PORT ?? 587);
  const secure = (process.env.SMTP_SECURE ?? "false").toLowerCase() === "true";
  const from = requiredEnv("SMTP_FROM");

  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user && pass ? { user, pass } : undefined,
  });

  await transporter.sendMail({
    from,
    to,
    subject,
    html,
    text,
    headers: { "X-ARSO-Email-Type": "admin_password_reset" },
  });
}

const TOKEN_TTL_SEC = Number(process.env.ADMIN_PASSWORD_RESET_TOKEN_TTL_SECONDS ?? 3600);
const FORGOT_WINDOW_SEC = Number(process.env.ADMIN_FORGOT_PASSWORD_WINDOW_SECONDS ?? 3600);
const FORGOT_MAX_PER_IP = Number(process.env.ADMIN_FORGOT_PASSWORD_MAX_PER_IP ?? 20);
const FORGOT_MAX_PER_EMAIL = Number(process.env.ADMIN_FORGOT_PASSWORD_MAX_PER_EMAIL ?? 5);

export class AdminPasswordResetService {
  private readonly bcryptSaltRounds = 12;

  constructor(private readonly deps: ServiceDeps) {}

  /**
   * Request a reset link. Does not throw for missing/invalid accounts (anti-enumeration).
   * Best-effort email; SMTP failures are swallowed.
   */
  async requestPasswordReset(emailRaw: string, ipRaw: string): Promise<void> {
    const ip = (ipRaw || "unknown").replace(/[^\w.:]/g, "_").slice(0, 128);

    const ipKey = `admin:forgotpw:ip:${ip}`;
    const ipCount = await this.deps.kv.incr(ipKey);
    if (ipCount === 1) await this.deps.kv.expire(ipKey, FORGOT_WINDOW_SEC);
    if (ipCount > FORGOT_MAX_PER_IP) return;

    const e = normalizeEmail(emailRaw);
    if (!e || !isValidEmail(e)) return;

    const emKey = `admin:forgotpw:em:${hashEmailForRateLimit(e)}`;
    const emCount = await this.deps.kv.incr(emKey);
    if (emCount === 1) await this.deps.kv.expire(emKey, FORGOT_WINDOW_SEC);
    if (emCount > FORGOT_MAX_PER_EMAIL) return;

    const admin = await this.deps.prisma.adminUser.findFirst({
      where: { email: e, isActive: true },
      select: { id: true, email: true },
    });
    if (!admin) return;

    const token = randomBytes(32).toString("hex");
    const tokenKey = `admin:pwreset:tok:${token}`;
    await this.deps.kv.set(tokenKey, admin.id, { EX: TOKEN_TTL_SEC });

    try {
      const confirmUrl = buildConfirmUrl(token);
      const subject = process.env.ADMIN_FORGOT_PASSWORD_EMAIL_SUBJECT ?? "Reset your admin password";
      const html = `
        <div style="font-family: Arial, sans-serif; line-height:1.4; color:#0f172a;">
          <h2 style="margin:0 0 8px;">Password reset requested</h2>
          <p style="margin:0 0 12px;">Use the link below to choose a new password. It expires in about ${Math.floor(TOKEN_TTL_SEC / 60)} minutes.</p>
          <p style="margin:0 0 16px;">
            <a href="${escapeHtml(confirmUrl)}" style="display:inline-block;background:#0EA5E9;color:#fff;padding:10px 14px;border-radius:8px;text-decoration:none;font-weight:700;">
              Set new password
            </a>
          </p>
          <p style="margin:0; color:#475569; font-size:13px;">
            If you didn’t request this, you can ignore this email.
          </p>
        </div>`;
      const text = `Password reset requested.\n\nSet new password: ${confirmUrl}\n`;
      await sendEmail(admin.email, subject, html, text);
    } catch {
      await this.deps.kv.del(tokenKey);
    }
  }

  async completePasswordReset(tokenRaw: string, newPassword: string): Promise<void> {
    const token = String(tokenRaw ?? "").trim();
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      throw new AdminPasswordResetError(400, "Invalid or expired reset link.", "RESET_TOKEN_INVALID");
    }

    assertResetPasswordStrength(newPassword);

    const tokenKey = `admin:pwreset:tok:${token}`;
    const adminId = await this.deps.kv.get(tokenKey);
    if (!adminId) {
      throw new AdminPasswordResetError(400, "Invalid or expired reset link.", "RESET_TOKEN_INVALID");
    }

    await this.deps.kv.del(tokenKey);

    const admin = await this.deps.prisma.adminUser.findFirst({
      where: { id: adminId, isActive: true },
      select: { id: true },
    });
    if (!admin) {
      throw new AdminPasswordResetError(400, "Invalid or expired reset link.", "RESET_TOKEN_INVALID");
    }

    const passwordHash = await bcrypt.hash(newPassword, this.bcryptSaltRounds);
    await this.deps.prisma.adminUser.update({
      where: { id: admin.id },
      data: { passwordHash },
    });

    await this.deps.prisma.auditLog.create({
      data: {
        action: "ADMIN_USER_UPDATE",
        adminId: admin.id,
        details: { kind: "PASSWORD_RESET_SELF_SERVICE" },
      },
    });
  }
}
