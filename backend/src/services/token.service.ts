import { createHmac, randomBytes } from "node:crypto";
import jwt, { type SignOptions } from "jsonwebtoken";
import nodemailer from "nodemailer";
import { type createClient } from "redis";
import type { PrismaClient, PublicSessionToken, PublicUser } from "@prisma/client";

import { encrypt } from "../lib/encryption.js";

type RedisClient = ReturnType<typeof createClient>;

export type CreateTokenResult = {
  user: Pick<PublicUser, "id" | "emailHash" | "createdAt">;
  session: Pick<
    PublicSessionToken,
    | "id"
    | "userId"
    | "expiresAt"
    | "lastUsedAt"
    | "usedCount"
    | "ipAddresses"
    | "revokedAt"
    | "createdAt"
  >;
  accessToken: string;
  refreshToken: string;
  magicLinkUrl: string;
};

export type ValidateTokenResult = {
  session: Pick<PublicSessionToken, "id" | "expiresAt">;
  accessToken: string;
  refreshToken: string;
};

const TOKEN_VALIDITY_MS = 3 * 86_400_000; // 3 days

export type TokenServiceOptions = {
  prisma: PrismaClient;
  redis: RedisClient;
};

class ServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new ServiceError(500, `Missing required environment variable: ${name}`, "CONFIG_MISSING");
  return v;
}

function requiredAnyEnv(...names: string[]): string {
  for (const name of names) {
    const v = process.env[name];
    if (v) return v;
  }
  throw new ServiceError(500, `Missing required environment variable: one of ${names.join(", ")}`, "CONFIG_MISSING");
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  // Pragmatic validation; rely on verification via magic link delivery.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function nowPlusMs(ms: number): Date {
  return new Date(Date.now() + ms);
}

function parseDurationToMs(input: string, fallbackMs: number): number {
  // Supports: "900s", "15m", "1h", "7d"
  const m = /^(\d+)\s*([smhd])$/.exec(input.trim());
  if (!m) return fallbackMs;
  const n = Number(m[1]);
  const unit = m[2];
  const mult = unit === "s" ? 1000 : unit === "m" ? 60_000 : unit === "h" ? 3_600_000 : 86_400_000;
  return n * mult;
}

export class TokenService {
  private prisma: PrismaClient;
  private redis: RedisClient;

  constructor(opts: TokenServiceOptions) {
    this.prisma = opts.prisma;
    this.redis = opts.redis;
  }

  /**
   * Create a new session + magic link tokens for a user.
   */
  async createToken(
    name: string,
    email: string,
    ipAddress: string,
    userAgent: string,
    country?: string,
  ): Promise<CreateTokenResult> {
    this.validateInput(name, email);
    await this.checkRateLimit(ipAddress);

    const normalizedEmail = normalizeEmail(email);
    const emailHash = this.hashEmail(normalizedEmail);

    let emailEncrypted: string;
    let nameEncrypted: string;
    try {
      [emailEncrypted, nameEncrypted] = await Promise.all([encrypt(normalizedEmail), encrypt(name.trim())]);
    } catch (e) {
      throw new ServiceError(500, "Failed to encrypt user data", "ENCRYPTION_FAILED", { cause: String(e) });
    }

    const user = await this.prisma.publicUser.upsert({
      where: { emailHash },
      update: {
        emailEncrypted,
        nameEncrypted,
        // Keep retention moving forward; you can choose not to update it here.
        dataRetentionUntil: this.calculateRetentionDate(),
      },
      create: {
        emailHash,
        emailEncrypted,
        nameEncrypted,
        consentGivenAt: new Date(),
        consentVersion: process.env.CONSENT_VERSION ?? "v1",
        dataRetentionUntil: this.calculateRetentionDate(),
      },
      select: { id: true, emailHash: true, createdAt: true },
    });

    const sessionTokenRaw = randomBytes(32).toString("base64url");
    const sessionExpiresAt = nowPlusMs(TOKEN_VALIDITY_MS);

    const session = await this.prisma.publicSessionToken.create({
      data: {
        token: sessionTokenRaw,
        userId: user.id,
        expiresAt: sessionExpiresAt,
        ipAddresses: ipAddress ? [ipAddress] : [],
      },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        lastUsedAt: true,
        usedCount: true,
        ipAddresses: true,
        revokedAt: true,
        createdAt: true,
      },
    });

    const accessToken = this.generateAccessToken(user.id);
    const refreshToken = this.generateRefreshToken(user.id);

    const magicLinkUrl = this.buildMagicLinkUrl(sessionTokenRaw);
    await this.sendMagicLinkEmail({
      toEmail: normalizedEmail,
      toName: name.trim(),
      magicLinkUrl,
    });

    await this.prisma.auditLog.create({
      data: {
        action: "TOKEN_REQUEST",
        userId: user.id,
        sessionTokenId: session.id,
        ipAddress,
        userAgent,
        details: {
          emailHash,
          country: (country ?? "").trim() || undefined,
          magicLinkSent: true,
        },
      },
    });

    return {
      user,
      session,
      accessToken,
      refreshToken,
      magicLinkUrl,
    };
  }

  /**
   * Validate a session token (magic link/session lookup).
   */
  async validateToken(token: string, ipAddress: string): Promise<ValidateTokenResult> {
    if (!token || token.length < 16) {
      throw new ServiceError(400, "Invalid token", "TOKEN_INVALID");
    }

    const session = await this.prisma.publicSessionToken.findUnique({ where: { token } });
    if (!session) throw new ServiceError(404, "Session not found", "SESSION_NOT_FOUND");
    if (session.revokedAt) throw new ServiceError(401, "Session revoked", "SESSION_REVOKED");
    if (session.expiresAt.getTime() <= Date.now()) throw new ServiceError(401, "Session expired", "SESSION_EXPIRED");

    const ipAddresses = ipAddress
      ? Array.from(new Set([...(session.ipAddresses ?? []), ipAddress])).slice(-20)
      : session.ipAddresses ?? [];

    const updated = await this.prisma.publicSessionToken.update({
      where: { id: session.id },
      data: {
        lastUsedAt: new Date(),
        usedCount: { increment: 1 },
        ipAddresses,
      },
    });

    const accessToken = this.generateAccessToken(updated.userId);
    const refreshToken = this.generateRefreshToken(updated.userId);

    return {
      session: {
        id: updated.id,
        expiresAt: updated.expiresAt,
      },
      accessToken,
      refreshToken,
    };
  }

  /**
   * Refresh access token given a refresh token.
   */
  async refreshAccessToken(refreshToken: string): Promise<{ accessToken: string }> {
    if (!refreshToken) throw new ServiceError(400, "Missing refresh token", "REFRESH_TOKEN_MISSING");

    const secret = requiredEnv("JWT_REFRESH_SECRET");

    let payload: unknown;
    try {
      payload = jwt.verify(refreshToken, secret);
    } catch {
      throw new ServiceError(401, "Invalid refresh token", "REFRESH_TOKEN_INVALID");
    }

    const userId =
      typeof payload === "object" && payload !== null && "sub" in payload && typeof (payload as any).sub === "string"
        ? String((payload as any).sub)
        : null;
    if (!userId) throw new ServiceError(401, "Invalid refresh token payload", "REFRESH_TOKEN_INVALID");

    const accessToken = this.generateAccessToken(userId);
    return { accessToken };
  }

  /**
   * Revoke a session (mark it invalid and set revocation timestamp).
   */
  async revokeSession(sessionId: string): Promise<void> {
    if (!sessionId) throw new ServiceError(400, "Missing sessionId", "SESSION_ID_MISSING");

    const updated = await this.prisma.publicSessionToken.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: "manual_revoke" },
    });

    if (updated.count === 0) {
      // Idempotent: revoking an already revoked session is ok, but revoking a non-existent session is not.
      const exists = await this.prisma.publicSessionToken.findUnique({ where: { id: sessionId }, select: { id: true } });
      if (!exists) throw new ServiceError(404, "Session not found", "SESSION_NOT_FOUND");
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private generateAccessToken(userId: string): string {
    const secret = requiredEnv("JWT_ACCESS_SECRET");
    const expiresIn = (process.env.JWT_ACCESS_EXPIRES_IN ?? "15m") as SignOptions["expiresIn"];
    return jwt.sign({}, secret, {
      subject: userId,
      expiresIn,
      audience: process.env.JWT_AUDIENCE,
      issuer: process.env.JWT_ISSUER,
    });
  }

  private generateRefreshToken(userId: string): string {
    const secret = requiredEnv("JWT_REFRESH_SECRET");
    const expiresIn = "3d" as SignOptions["expiresIn"];
    return jwt.sign({ typ: "refresh" }, secret, {
      subject: userId,
      expiresIn,
      audience: process.env.JWT_AUDIENCE,
      issuer: process.env.JWT_ISSUER,
    });
  }

  private calculateRetentionDate(): Date {
    const days = Number(process.env.DATA_RETENTION_DAYS ?? 365);
    if (!Number.isFinite(days) || days <= 0) return nowPlusMs(365 * 86_400_000);
    return nowPlusMs(days * 86_400_000);
  }

  private async checkRateLimit(ipAddress: string): Promise<void> {
    if (!ipAddress) return;

    const enabled = (process.env.RATE_LIMIT_ENABLED ?? "true").toLowerCase() !== "false";
    if (!enabled) return;

    const windowSeconds = Number(process.env.RATE_LIMIT_AUTH_WINDOW_SECONDS ?? 60);
    const max = Number(process.env.RATE_LIMIT_AUTH_MAX_REQUESTS ?? 20);
    if (!Number.isFinite(windowSeconds) || !Number.isFinite(max)) return;

    const key = `rl:token:${ipAddress}`;
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, windowSeconds);
    }
    if (count > max) {
      throw new ServiceError(429, "Too many requests", "RATE_LIMITED", { windowSeconds, max });
    }
  }

  private validateInput(name: string, email: string): void {
    const n = name.trim();
    if (n.length < 2 || n.length > 120) throw new ServiceError(400, "Invalid name", "NAME_INVALID");

    const e = normalizeEmail(email);
    if (e.length < 5 || e.length > 254 || !isValidEmail(e)) {
      throw new ServiceError(400, "Invalid email", "EMAIL_INVALID");
    }
  }

  private hashEmail(email: string): string {
    const secret = requiredEnv("TOKEN_SIGNING_SECRET");
    return createHmac("sha256", secret).update(email).digest("hex");
  }

  private buildMagicLinkUrl(sessionToken: string): string {
    const frontend = (process.env.FRONTEND_URL ?? "").trim();
    const appUrl = (process.env.APP_URL ?? "").trim();
    const base = frontend || appUrl || "http://localhost:8300";
    const url = new URL("/magic", base);
    url.searchParams.set("token", sessionToken);
    return url.toString();
  }

  private async sendMagicLinkEmail(opts: { toEmail: string; toName: string; magicLinkUrl: string }): Promise<void> {
    const host = requiredEnv("SMTP_HOST");
    const port = Number(process.env.SMTP_PORT ?? 587);
    const secure = (process.env.SMTP_SECURE ?? "false").toLowerCase() === "true";

    const from = requiredAnyEnv("SMTP_FROM", "NOTIFY_FROM");
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    const transport = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user && pass ? { user, pass } : undefined,
    });

    const subject = process.env.MAGIC_LINK_EMAIL_SUBJECT ?? "Your sign-in link";
    const appName = process.env.APP_NAME ?? "ARSO Standards";
    const text = `Hello ${opts.toName},\n\nUse this link to sign in:\n${opts.magicLinkUrl}\n\nIf you did not request this, you can ignore this email.\n`;
    const html = `
      <p>Hello ${escapeHtml(opts.toName)},</p>
      <p>Use this link to sign in:</p>
      <p><a href="${opts.magicLinkUrl}">${opts.magicLinkUrl}</a></p>
      <p>If you did not request this, you can ignore this email.</p>
      <hr />
      <p>${escapeHtml(appName)}</p>
    `;

    try {
      await transport.sendMail({
        from,
        to: opts.toEmail,
        subject,
        text,
        html,
      });
    } catch (e) {
      // Audit should reflect email failure, but token creation should still be explicit.
      throw new ServiceError(502, "Failed to send email", "SMTP_SEND_FAILED", { cause: String(e) });
    }
  }
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

