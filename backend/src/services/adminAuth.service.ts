import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import jwt, { type SignOptions } from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { type AdminRole, type PrismaClient } from "@prisma/client";
import { decrypt } from "../lib/encryption.js";

type RedisLike = unknown;

export type CookieOptions = {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  path: string;
};

export type AdminUserPublic = {
  id: string;
  email: string;
  role: AdminRole;
  firstName?: string | null;
  lastName?: string | null;
  contactPhone?: string | null;
  twoFactorEnabled: boolean;
};

export type AdminLoginRequires2FA = {
  requires2FA: true;
  admin: AdminUserPublic;
};

export type AdminLoginSuccess = {
  requires2FA: false;
  admin: AdminUserPublic;
  sessionToken: string;
  cookieOptions: CookieOptions;
};

export type AdminLoginResult = AdminLoginRequires2FA | AdminLoginSuccess;

export type AdminVerify2FAResult = {
  sessionToken: string;
  cookieOptions: CookieOptions;
  admin: AdminUserPublic;
};

export type AdminUserWithTHCs = AdminUserPublic & {
  thcs: Array<{
    id: string;
    code: string;
    name: string;
    color: string | null;
  }>;
};

class ServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AdminAuthServiceError";
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new ServiceError(500, `Missing required environment variable: ${name}`, "CONFIG_MISSING");
  return v;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function getCookieOptions(): CookieOptions {
  const secure = (process.env.NODE_ENV ?? "development") === "production";
  return { httpOnly: true, secure, sameSite: "lax", path: "/" };
}

function parse6DigitCode(code: string): string {
  const c = code.trim();
  if (!/^\d{6}$/.test(c)) throw new ServiceError(401, "Invalid email or password", "LOGIN_FAILED");
  return c;
}

function base32Decode(input: string): Buffer {
  // RFC 4648 base32 alphabet. We accept common variants (spaces, hyphens).
  const normalized = input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/=+/g, "");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (const ch of normalized) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) throw new ServiceError(500, "Invalid TOTP secret format", "TOTP_SECRET_INVALID");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function intTo8ByteCounter(counter: number): Buffer {
  const buf = Buffer.alloc(8);
  // 64-bit big-endian counter.
  const hi = Math.floor(counter / 0x1_0000_0000);
  const lo = counter >>> 0;
  buf.writeUInt32BE(hi, 0);
  buf.writeUInt32BE(lo, 4);
  return buf;
}

function generateTotpCode(secretBase32: string, at: Date, stepSeconds = 30, digits = 6): string {
  const secret = base32Decode(secretBase32);
  const counter = Math.floor(at.getTime() / 1000 / stepSeconds);

  const counterBuf = intTo8ByteCounter(counter);
  const hmac = createHmac("sha1", secret).update(counterBuf).digest();

  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binCode = ((hmac[offset]! & 0x7f) << 24) | ((hmac[offset + 1]! & 0xff) << 16) | ((hmac[offset + 2]! & 0xff) << 8) | (hmac[offset + 3]! & 0xff);

  const otp = binCode % 10 ** digits;
  return String(otp).padStart(digits, "0");
}

function verifyTotpCode(secretBase32: string, code: string, opts?: { stepSeconds?: number; digits?: number; windowSteps?: number }): boolean {
  const stepSeconds = opts?.stepSeconds ?? 30;
  const digits = opts?.digits ?? 6;
  const windowSteps = opts?.windowSteps ?? 1;

  const c = parse6DigitCode(code);
  const now = new Date();
  const candidates: string[] = [];
  for (let w = -windowSteps; w <= windowSteps; w++) {
    const t = new Date(now.getTime() + w * stepSeconds * 1000);
    candidates.push(generateTotpCode(secretBase32, t, stepSeconds, digits));
  }

  // Constant-time compare across candidate values.
  for (const cand of candidates) {
    const a = Buffer.from(cand);
    const b = Buffer.from(c);
    if (a.length !== b.length) continue;
    if (timingSafeEqual(a, b)) return true;
  }
  return false;
}

type AdminAuthServiceDeps = {
  prisma: PrismaClient;
  redis?: RedisLike;
};

export class AdminAuthService {
  private prisma: PrismaClient;
  private readonly bcryptSaltRounds = 12;

  constructor(deps: AdminAuthServiceDeps) {
    this.prisma = deps.prisma;
  }

  async login(email: string, password: string, ipAddress: string, userAgent: string): Promise<AdminLoginResult> {
    const e = normalizeEmail(email);
    if (!e || !password) throw new ServiceError(400, "Email and password are required", "LOGIN_INVALID_INPUT");

    const admin = await this.prisma.adminUser.findFirst({
      where: { email: e, isActive: true },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        firstName: true,
        lastName: true,
        contactPhone: true,
        isActive: true,
        twoFactorEnabled: true,
        twoFactorSecretEncrypted: true,
        twoFactorRecoveryCodes: true,
      },
    });

    if (!admin) throw new ServiceError(401, "Invalid email or password", "LOGIN_FAILED");

    const ok = await bcrypt.compare(password, admin.passwordHash);
    if (!ok) throw new ServiceError(401, "Invalid email or password", "LOGIN_FAILED");

    // Treat a correct password as a login activity for auditing.
    await this.prisma.adminUser.update({
      where: { id: admin.id },
      data: {
        lastLoginAt: new Date(),
        lastLoginIP: ipAddress || null,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        action: "ADMIN_LOGIN",
        adminId: admin.id,
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
        details: {
          email: admin.email,
          twoFactorEnabled: admin.twoFactorEnabled,
        },
      },
    });

    const publicAdmin: AdminUserPublic = this.toPublicAdmin(admin);

    if (admin.twoFactorEnabled) {
      return { requires2FA: true, admin: publicAdmin };
    }

    const { sessionToken, cookieOptions } = await this.createAdminSessionJWT(admin.id, admin.role);
    return { requires2FA: false, admin: publicAdmin, sessionToken, cookieOptions };
  }

  async verify2FA(adminId: string, code: string): Promise<AdminVerify2FAResult> {
    if (!adminId) throw new ServiceError(400, "Missing adminId", "ADMIN_ID_MISSING");
    const c = parse6DigitCode(code);

    const admin = await this.prisma.adminUser.findFirst({
      where: { id: adminId, isActive: true, twoFactorEnabled: true },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        contactPhone: true,
        twoFactorEnabled: true,
        twoFactorSecretEncrypted: true,
      },
    });
    if (!admin) throw new ServiceError(401, "Invalid email or password", "LOGIN_FAILED");
    if (!admin.twoFactorSecretEncrypted) throw new ServiceError(401, "Invalid email or password", "LOGIN_FAILED");

    let secretPlain: string;
    try {
      secretPlain = await decrypt(admin.twoFactorSecretEncrypted);
    } catch {
      throw new ServiceError(500, "2FA secret decryption failed", "TOTP_SECRET_DECRYPT_FAILED");
    }

    const ok = verifyTotpCode(secretPlain, c, { stepSeconds: 30, digits: 6, windowSteps: 1 });
    if (!ok) throw new ServiceError(401, "Invalid email, password, or 2FA code.", "LOGIN_FAILED");

    const { sessionToken, cookieOptions } = await this.createAdminSessionJWT(admin.id, admin.role);

    await this.prisma.auditLog.create({
      data: {
        action: "ADMIN_LOGIN",
        adminId: admin.id,
        ipAddress: null,
        userAgent: null,
        details: {
          twoFactorVerified: true,
        },
      },
    });

    const publicAdmin: AdminUserPublic = this.toPublicAdmin(admin);
    return { sessionToken, cookieOptions, admin: publicAdmin };
  }

  async logout(sessionId: string): Promise<{ cookieClearOptions: { path: string }; clearCookieName: string }> {
    // `sessionId` is expected to be the raw JWT cookie value (admin_session).
    // We decode it for audit logging and still return cookie-clear directives.
    const cookieClearOptions = { path: "/" };
    const clearCookieName = "admin_session";

    if (sessionId) {
      const secret = process.env.JWT_ACCESS_SECRET;
      if (secret) {
        try {
          const payload = jwt.verify(sessionId, secret, {
            audience: process.env.JWT_AUDIENCE,
            issuer: process.env.JWT_ISSUER,
            ignoreExpiration: true,
          });
          if (typeof payload === "object" && payload !== null) {
            const adminId = String((payload as any).userId ?? (payload as any).sub ?? "");
            const sid = String((payload as any).sid ?? "");
            await this.prisma.auditLog.create({
              data: {
                action: "ADMIN_LOGOUT",
                adminId: adminId || null,
                details: { sessionSid: sid || sessionId },
              },
            });
          } else {
            await this.prisma.auditLog.create({
              data: {
                action: "ADMIN_LOGOUT",
                details: { sessionSid: sessionId },
              },
            });
          }
        } catch {
          // If verification fails, still clear cookie; audit logging should be best-effort.
          await this.prisma.auditLog.create({
            data: {
              action: "ADMIN_LOGOUT",
              details: { sessionSid: sessionId, verificationFailed: true },
            },
          });
        }
      }
    }

    return { cookieClearOptions, clearCookieName };
  }

  async getCurrentUser(adminId: string): Promise<AdminUserWithTHCs> {
    const admin = await this.prisma.adminUser.findUnique({
      where: { id: adminId },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        contactPhone: true,
        twoFactorEnabled: true,
        managedTHCs: {
          select: {
            thcId: true,
            thc: {
              select: {
                id: true,
                code: true,
                name: true,
                color: true,
              },
            },
          },
        },
      },
    });

    if (!admin || !admin.id) throw new ServiceError(401, "Admin not found", "ADMIN_NOT_FOUND");

    const thcs = admin.managedTHCs.map((m) => ({
      id: m.thc.id,
      code: m.thc.code,
      name: m.thc.name,
      color: m.thc.color,
    }));

    return {
      id: admin.id,
      email: admin.email,
      role: admin.role,
      firstName: admin.firstName,
      lastName: admin.lastName,
      contactPhone: admin.contactPhone,
      twoFactorEnabled: admin.twoFactorEnabled,
      thcs,
    };
  }

  async changePassword(adminId: string, oldPassword: string, newPassword: string): Promise<void> {
    if (!adminId) throw new ServiceError(400, "Missing adminId", "ADMIN_ID_MISSING");
    if (!oldPassword || !newPassword) throw new ServiceError(400, "Missing passwords", "PASSWORD_MISSING");

    const admin = await this.prisma.adminUser.findUnique({
      where: { id: adminId },
      select: { id: true, isActive: true, passwordHash: true },
    });
    if (!admin || !admin.isActive) throw new ServiceError(401, "Admin not found", "ADMIN_NOT_FOUND");

    const ok = await bcrypt.compare(oldPassword, admin.passwordHash);
    if (!ok) throw new ServiceError(401, "Invalid old password", "PASSWORD_INCORRECT");

    const newHash = await bcrypt.hash(newPassword, this.bcryptSaltRounds);
    await this.prisma.adminUser.update({
      where: { id: admin.id },
      data: { passwordHash: newHash },
    });
  }

  private toPublicAdmin(admin: {
    id: string;
    email: string;
    role: AdminRole;
    firstName?: string | null;
    lastName?: string | null;
    contactPhone?: string | null;
    twoFactorEnabled: boolean;
  }): AdminUserPublic {
    return {
      id: admin.id,
      email: admin.email,
      role: admin.role,
      firstName: admin.firstName ?? null,
      lastName: admin.lastName ?? null,
      contactPhone: admin.contactPhone ?? null,
      twoFactorEnabled: admin.twoFactorEnabled,
    };
  }

  private async createAdminSessionJWT(adminId: string, role: AdminRole): Promise<{ sessionToken: string; cookieOptions: CookieOptions }> {
    const secret = requiredEnv("JWT_ACCESS_SECRET");
    const expiresIn = (process.env.ADMIN_JWT_EXPIRES_IN ?? "2h") as SignOptions["expiresIn"];

    const sid = randomBytes(16).toString("hex");
    const token = jwt.sign(
      { typ: "admin", userId: adminId, role, sid },
      secret,
      {
        subject: adminId,
        expiresIn,
        audience: process.env.JWT_AUDIENCE,
        issuer: process.env.JWT_ISSUER,
      },
    );

    return { sessionToken: token, cookieOptions: getCookieOptions() };
  }
}

