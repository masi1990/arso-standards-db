import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import type { PrismaClient } from "@prisma/client";
import type { AdminRole } from "@prisma/client";

import type { THC, AdminUser } from "@prisma/client";

import type { AuditAction } from "@prisma/client";
import { AuditAction as AuditActionEnum } from "@prisma/client";

type ServiceDeps = {
  prisma: PrismaClient;
};

class AdminUserServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AdminUserServiceError";
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new AdminUserServiceError(500, `Missing required environment variable: ${name}`, "CONFIG_MISSING");
  return v;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function assertPasswordStrength(password: string): void {
  if (password.length < 8) {
    throw new AdminUserServiceError(400, "Password must be at least 8 characters.", "PASSWORD_WEAK");
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw new AdminUserServiceError(400, "Password must include upper/lowercase letters and a number.", "PASSWORD_WEAK");
  }
}

function getBaseUrl(): string {
  const base = (process.env.FRONTEND_URL ?? process.env.APP_URL ?? "").trim();
  if (!base) throw new AdminUserServiceError(500, "Missing FRONTEND_URL/APP_URL for admin links", "URL_MISSING");
  return base;
}

function buildResetLink(email: string): string {
  const base = getBaseUrl();
  const url = new URL("/admin/forgot-password", base);
  url.searchParams.set("email", email);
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

function generateTemporaryPassword(): string {
  // Ensure a mix: lowercase, uppercase, digit, symbol.
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const upper = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const digits = "23456789";
  const symbols = "!@#$%^&*()-_=+[]{};:,.?";

  const take = (s: string) => s[Math.floor(Math.random() * s.length)]!;
  const required = [take(lower), take(upper), take(digits), take(symbols)];

  const all = lower + upper + digits + symbols;
  const totalLen = 12;
  const rest = Array.from({ length: totalLen - required.length }, () => take(all));

  const chars = [...required, ...rest];
  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i]!, chars[j]!] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

function passwordStrengthHint(): string {
  return "Must be at least 8 characters and include upper/lowercase letters and a number.";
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
    headers: { "X-ARSO-Email-Type": "admin_user" },
  });
}

export type AdminUserPublic = {
  id: string;
  email: string;
  role: AdminRole;
  firstName?: string | null;
  lastName?: string | null;
  contactPhone?: string | null;
  lastLoginAt?: Date | null;
  isActive: boolean;
  twoFactorEnabled: boolean;
};

export type AdminUserWithTHCs = AdminUserPublic & {
  thcs: Array<{
    thc: Pick<THC, "id" | "code" | "name" | "color">;
    assignedAt: Date;
  }>;
};

export type ListUsersResult = {
  items: AdminUserPublic[];
  total: number;
  page: number;
  limit: number;
};

export class AdminUserService {
  private readonly bcryptSaltRounds = 12;

  constructor(private readonly deps: ServiceDeps) {}

  async createUser(
    data: { email: string; password: string; firstName?: string | null; lastName?: string | null; contactPhone?: string | null; role: AdminRole },
    createdBy: string,
  ): Promise<AdminUserPublic> {
    const email = normalizeEmail(data.email);
    if (!email || !isValidEmail(email)) {
      throw new AdminUserServiceError(400, "Invalid email", "EMAIL_INVALID");
    }
    if (!data.password) throw new AdminUserServiceError(400, "Password is required", "PASSWORD_MISSING");

    assertPasswordStrength(data.password);

    const existing = await this.deps.prisma.adminUser.findUnique({ where: { email } });
    if (existing?.id) throw new AdminUserServiceError(409, "Email already in use", "EMAIL_TAKEN");

    const passwordHash = await bcrypt.hash(data.password, this.bcryptSaltRounds);

    const admin = await this.deps.prisma.adminUser.create({
      data: {
        email,
        passwordHash,
        firstName: data.firstName ?? null,
        lastName: data.lastName ?? null,
        contactPhone: data.contactPhone ?? null,
        role: data.role,
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        contactPhone: true,
        isActive: true,
        twoFactorEnabled: true,
      },
    });

    await this.deps.prisma.auditLog.create({
      data: {
        action: "ADMIN_USER_CREATE" as AuditAction,
        adminId: createdBy,
        details: { createdUserId: admin.id, email: admin.email, role: admin.role },
      },
    });

    // Best-effort welcome email.
    const resetLink = buildResetLink(admin.email);
    try {
      const subject = process.env.ADMIN_WELCOME_EMAIL_SUBJECT ?? "Welcome - complete your admin setup";
      const html = `
        <div style="font-family: Arial, sans-serif; line-height:1.4; color:#0f172a;">
          <h2 style="margin:0 0 8px;">Admin account created</h2>
          <p style="margin:0 0 12px;">Use the password below to sign in. You can open the reset-password page to continue setup.</p>
          <div style="padding:12px 14px; background:#0b1220; color:#e5e7eb; border-radius:10px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; display:inline-block;">
            <strong>${escapeHtml(data.password)}</strong>
          </div>
          <p style="margin:14px 0 0; color:#475569; font-size:13px;">
            ${escapeHtml(passwordStrengthHint())}
          </p>
          <p style="margin:16px 0 0;">
            <a href="${escapeHtml(resetLink)}" style="display:inline-block;background:#0EA5E9;color:#fff;padding:10px 14px;border-radius:8px;text-decoration:none;font-weight:700;">
              Complete setup
            </a>
          </p>
          <p style="margin:0; color:#475569; font-size:13px;">
            If you didn’t request this, please contact support.
          </p>
        </div>`;
      const text = `Admin account created.\n\nPassword: ${data.password}\n\nComplete setup (reset password): ${resetLink}\n`;
      void sendEmail(admin.email, subject, html, text).catch(() => {
        // Ignore email delivery failures here.
      });
    } catch {
      // Audit is already stored; ignore email delivery failures here.
    }

    return admin;
  }

  async listUsers(
    filters: { role?: AdminRole; isActive?: boolean; search?: string },
    pagination: { page: number; limit: number },
  ): Promise<ListUsersResult> {
    const page = Math.max(1, Math.floor(pagination.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(pagination.limit ?? 25)));
    const skip = (page - 1) * limit;

    const search = (filters.search ?? "").trim();
    const where = {
      ...(filters.role ? { role: filters.role } : {}),
      ...(typeof filters.isActive === "boolean" ? { isActive: filters.isActive } : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: "insensitive" as const } },
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
              { contactPhone: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.deps.prisma.adminUser.count({ where: where as any }),
      this.deps.prisma.adminUser.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true,
          email: true,
          role: true,
          firstName: true,
          lastName: true,
          contactPhone: true,
          lastLoginAt: true,
          isActive: true,
          twoFactorEnabled: true,
        },
      }),
    ]);

    return { items, total, page, limit };
  }

  async getUserById(id: string): Promise<AdminUserWithTHCs> {
    const admin = await this.deps.prisma.adminUser.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        contactPhone: true,
        isActive: true,
        twoFactorEnabled: true,
        managedTHCs: {
          select: {
            assignedAt: true,
            thc: {
              select: { id: true, code: true, name: true, color: true },
            },
          },
        },
      },
    });

    if (!admin) throw new AdminUserServiceError(404, "Admin user not found", "ADMIN_NOT_FOUND");

    return {
      id: admin.id,
      email: admin.email,
      role: admin.role,
      firstName: admin.firstName,
      lastName: admin.lastName,
      contactPhone: admin.contactPhone,
      isActive: admin.isActive,
      twoFactorEnabled: admin.twoFactorEnabled,
      thcs: admin.managedTHCs.map((m) => ({
        thc: m.thc,
        assignedAt: m.assignedAt,
      })),
    };
  }

  async updateUser(
    id: string,
    data: Partial<AdminUser>,
    updatedBy: string,
  ): Promise<AdminUserPublic> {
    const existing = await this.deps.prisma.adminUser.findUnique({ where: { id } });
    if (!existing) throw new AdminUserServiceError(404, "Admin user not found", "ADMIN_NOT_FOUND");

    const nextRole = (data.role as AdminRole | undefined) ?? existing.role;
    const roleChanging = data.role != null && nextRole !== existing.role;

    // Prevent demoting the last active SUPER_ADMIN.
    if (roleChanging && existing.role === "SUPER_ADMIN" && nextRole !== "SUPER_ADMIN" && existing.isActive) {
      const remaining = await this.deps.prisma.adminUser.count({
        where: { isActive: true, role: "SUPER_ADMIN", id: { not: id } },
      });
      if (remaining === 0) throw new AdminUserServiceError(400, "Cannot demote the last SUPER_ADMIN", "SUPERADMIN_LAST_DEMOTE");
    }

    const isDisabling = typeof data.isActive === "boolean" && data.isActive === false;
    if (isDisabling && existing.role === "SUPER_ADMIN" && existing.isActive) {
      const remaining = await this.deps.prisma.adminUser.count({
        where: { isActive: true, role: "SUPER_ADMIN", id: { not: id } },
      });
      if (remaining === 0) throw new AdminUserServiceError(400, "Cannot disable the last SUPER_ADMIN", "SUPERADMIN_LAST_DISABLE");
    }

    const updateData: any = {};

    if (typeof data.email === "string") {
      const email = normalizeEmail(data.email);
      if (!email || !isValidEmail(email)) throw new AdminUserServiceError(400, "Invalid email", "EMAIL_INVALID");
      if (email !== existing.email) {
        const emailTaken = await this.deps.prisma.adminUser.findUnique({ where: { email } });
        if (emailTaken && emailTaken.id !== id) throw new AdminUserServiceError(409, "Email already in use", "EMAIL_TAKEN");
        updateData.email = email;
      }
    }

    if (data.firstName !== undefined) updateData.firstName = data.firstName;
    if (data.lastName !== undefined) updateData.lastName = data.lastName;
    if (data.contactPhone !== undefined) updateData.contactPhone = data.contactPhone;
    if (data.role !== undefined) updateData.role = data.role;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.twoFactorEnabled !== undefined) updateData.twoFactorEnabled = data.twoFactorEnabled;

    // Apply update first.
    const updated = await this.deps.prisma.adminUser.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        contactPhone: true,
        isActive: true,
        twoFactorEnabled: true,
      },
    });

    // Role-driven THC assignments maintenance.
    if (roleChanging) {
      // If admin is no longer responsible for THC management, clear assignments.
      if (nextRole !== "TC_MANAGER") {
        await this.deps.prisma.tHCManager.deleteMany({ where: { adminUserId: id } });
        await (this.deps.prisma as any).tCManager.deleteMany({ where: { adminUserId: id } });
      }
    }

    await this.deps.prisma.auditLog.create({
      data: {
        action: "ADMIN_USER_UPDATE" as AuditAction,
        adminId: updatedBy,
        details: {
          updatedUserId: id,
          changed: Object.keys(updateData),
          fromRole: existing.role,
          toRole: updated.role,
        },
      },
    });

    return updated;
  }

  async deleteUser(id: string, deletedBy: string): Promise<void> {
    if (id === deletedBy) throw new AdminUserServiceError(403, "You cannot delete yourself", "ADMIN_SELF_DELETE");

    const existing = await this.deps.prisma.adminUser.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true },
    });
    if (!existing) throw new AdminUserServiceError(404, "Admin user not found", "ADMIN_NOT_FOUND");

    // Cannot delete the last SUPER_ADMIN.
    if (existing.role === "SUPER_ADMIN" && existing.isActive) {
      const remaining = await this.deps.prisma.adminUser.count({
        where: { isActive: true, role: "SUPER_ADMIN", id: { not: id } },
      });
      if (remaining === 0) throw new AdminUserServiceError(400, "Cannot delete the last SUPER_ADMIN", "SUPERADMIN_LAST_DELETE");
    }

    // Soft delete.
    await this.deps.prisma.adminUser.update({
      where: { id },
      data: {
        isActive: false,
        lastLoginAt: null,
        lastLoginIP: null,
      },
    });

    // Revoke sessions via auth middleware's isActive check.
    await this.deps.prisma.tHCManager.deleteMany({ where: { adminUserId: id } });
    await (this.deps.prisma as any).tCManager.deleteMany({ where: { adminUserId: id } });

    await this.deps.prisma.auditLog.create({
      data: {
        action: "ADMIN_USER_DISABLE" as AuditAction,
        adminId: deletedBy,
        details: { disabledUserId: id, role: existing.role },
      },
    });
  }

  async resetPassword(id: string, resetBy: string): Promise<void> {
    const existing = await this.deps.prisma.adminUser.findUnique({
      where: { id },
      select: { id: true, email: true, isActive: true },
    });
    if (!existing) throw new AdminUserServiceError(404, "Admin user not found", "ADMIN_NOT_FOUND");

    // Generate and set temporary password.
    const tempPassword = generateTemporaryPassword();
    assertPasswordStrength(tempPassword);
    const passwordHash = await bcrypt.hash(tempPassword, this.bcryptSaltRounds);

    await this.deps.prisma.adminUser.update({
      where: { id },
      data: { passwordHash },
    });

    await this.deps.prisma.auditLog.create({
      data: {
        action: "ADMIN_USER_UPDATE" as AuditAction,
        adminId: resetBy,
        details: { resetUserId: id, kind: "PASSWORD_RESET" },
      },
    });

    // Best-effort reset email with temporary password.
    try {
      const subject = process.env.ADMIN_PASSWORD_RESET_SUBJECT ?? "Admin password reset";
      const resetLink = buildResetLink(existing.email);
      const html = `
        <div style="font-family: Arial, sans-serif; line-height:1.4; color:#0f172a;">
          <h2 style="margin:0 0 8px;">Your admin password was reset</h2>
          <p style="margin:0 0 12px;">Use the temporary password below to sign in, then update it immediately.</p>
          <div style="padding:12px 14px; background:#0b1220; color:#e5e7eb; border-radius:10px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; display:inline-block;">
            <strong>${escapeHtml(tempPassword)}</strong>
          </div>
          <p style="margin:14px 0 0; color:#475569; font-size:13px;">
            ${escapeHtml(passwordStrengthHint())}
          </p>
          <p style="margin:16px 0 0;">
            <a href="${escapeHtml(resetLink)}" style="display:inline-block;background:#0EA5E9;color:#fff;padding:10px 14px;border-radius:8px;text-decoration:none;font-weight:700;">
              Continue to reset
            </a>
          </p>
        </div>`;
      const text = `Your admin password was reset.\n\nTemporary password: ${tempPassword}\nReset link: ${resetLink}\n`;
      void sendEmail(existing.email, subject, html, text).catch(() => {
        // Ignore email delivery failures here.
      });
    } catch {
      // Ignore email delivery errors here.
    }
  }
}

