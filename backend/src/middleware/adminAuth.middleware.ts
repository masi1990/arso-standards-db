import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { type AdminRole, type PrismaClient } from "@prisma/client";

type AdminFromJWT = {
  id: string;
  role: AdminRole;
  sessionId: string; // JWT sid claim
  token: string; // raw JWT token (useful for logout/audit)
};

class AdminAuthError extends Error {
  constructor(public readonly status: number, message: string, public readonly code: string, public readonly details?: unknown) {
    super(message);
    this.name = "AdminAuthError";
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new AdminAuthError(500, `Missing required environment variable: ${name}`, "CONFIG_MISSING");
  return v;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  return cookieHeader
    .split(";")
    .map((p) => p.trim())
    .filter(Boolean)
    .reduce<Record<string, string>>((acc, part) => {
      const eqIdx = part.indexOf("=");
      if (eqIdx < 0) return acc;
      const k = part.slice(0, eqIdx).trim();
      const v = part.slice(eqIdx + 1).trim();
      acc[k] = decodeURIComponent(v);
      return acc;
    }, {});
}

export function extractAdminFromCookie(req: Request): { token: string } | null {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies.admin_session;
  if (!token) return null;
  return { token };
}

export function verifyAdminJWT(token: string): AdminFromJWT {
  const secret = requiredEnv("JWT_ACCESS_SECRET");

  let payload: unknown;
  try {
    payload = jwt.verify(token, secret, {
      audience: process.env.JWT_AUDIENCE,
      issuer: process.env.JWT_ISSUER,
    });
  } catch {
    throw new AdminAuthError(401, "Invalid or expired admin session", "ADMIN_AUTH_INVALID");
  }

  if (typeof payload !== "object" || payload === null) throw new AdminAuthError(401, "Invalid admin session", "ADMIN_AUTH_INVALID");

  const p = payload as any;
  const userId = p.userId ?? p.sub;
  const role = p.role;
  const sid = p.sid;
  const typ = p.typ;

  if (typ !== "admin" || !userId || !role || !sid) throw new AdminAuthError(401, "Invalid admin session", "ADMIN_AUTH_INVALID");

  return {
    id: String(userId),
    role: role as AdminRole,
    sessionId: String(sid),
    token,
  };
}

export function createRequireAdmin(prisma: PrismaClient) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const cookie = extractAdminFromCookie(req);
    if (!cookie) {
      return next(new AdminAuthError(401, "Missing admin session cookie", "ADMIN_AUTH_REQUIRED"));
    }

    let admin: AdminFromJWT;
    try {
      admin = verifyAdminJWT(cookie.token);
    } catch (e) {
      return next(e);
    }

    // Enforce server-side invalidation (e.g., `isActive=false` on deleteUser).
    void prisma.adminUser
      .findUnique({
        where: { id: admin.id },
        select: { isActive: true, role: true },
      })
      .then((dbAdmin) => {
        if (!dbAdmin || !dbAdmin.isActive) {
          return next(new AdminAuthError(401, "Admin session inactive", "ADMIN_AUTH_REQUIRED"));
        }

        (req as any).admin = { ...admin, role: dbAdmin.role };
        return next();
      })
      .catch((err) => next(err));
  };
}

export function requireRole(roles: AdminRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const admin = (req as any).admin as AdminFromJWT | undefined;
    if (!admin) return next(new AdminAuthError(401, "Admin not authenticated", "ADMIN_AUTH_REQUIRED"));
    if (!roles.includes(admin.role)) return next(new AdminAuthError(403, "Insufficient role", "ADMIN_ROLE_FORBIDDEN"));
    return next();
  };
}

