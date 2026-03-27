import type { NextFunction, Request, Response, Router } from "express";
import express from "express";
import type { AdminRole, PrismaClient } from "@prisma/client";

import { AdminUserService } from "../services/adminUser.service.js";
import type { AdminUserWithTHCs } from "../services/adminUser.service.js";
import { requireRole } from "../middleware/adminAuth.middleware.js";

type ControllerDeps = {
  prisma: PrismaClient;
  adminUserService: AdminUserService;
};

type AdminFromReq = {
  id: string;
  role: AdminRole;
};

class AdminUserControllerError extends Error {
  constructor(public readonly status: number, message: string, public readonly code: string, public readonly details?: unknown) {
    super(message);
    this.name = "AdminUserControllerError";
  }
}

function getAdminFromReq(req: Request): AdminFromReq {
  const admin = (req as any).admin as AdminFromReq | undefined;
  if (!admin?.id || !admin?.role) {
    throw new AdminUserControllerError(401, "Admin not authenticated", "ADMIN_AUTH_REQUIRED");
  }
  return admin;
}

function parseBoolean(input: unknown): boolean | undefined {
  if (input == null) return undefined;
  const s = String(input).trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "0" || s === "no") return false;
  return undefined;
}

function isAdminRole(v: string): v is AdminRole {
  return v === "SUPER_ADMIN" || v === "STANDARD_MANAGER" || v === "TC_MANAGER";
}

function getCurrentOrThrow(req: Request): AdminFromReq {
  return getAdminFromReq(req);
}

function requireSelfOrSuperAdmin(req: Request, _res: Response, next: NextFunction) {
  try {
    const admin = getCurrentOrThrow(req);
    if (admin.role === "SUPER_ADMIN") return next();
    const paramId = String(req.params.id ?? "").trim();
    if (!paramId) throw new AdminUserControllerError(400, "Missing id", "ADMIN_ID_MISSING");
    if (paramId !== admin.id) return next(new AdminUserControllerError(403, "Forbidden", "ADMIN_SELF_FORBIDDEN"));
    return next();
  } catch (e) {
    return next(e);
  }
}

async function computeVerificationStats(prisma: PrismaClient, adminId: string) {
  const [verifiedCount, inReviewCount, lastVerifiedAgg] = await Promise.all([
    prisma.standardMappingVerification.count({ where: { verifierId: adminId, status: "VERIFIED" } }),
    prisma.standardMappingVerification.count({ where: { verifierId: adminId, status: "IN_REVIEW" } }),
    prisma.standardMappingVerification.aggregate({
      where: { verifierId: adminId, status: "VERIFIED" },
      _max: { verifiedAt: true },
    }),
  ]);

  const lastCompleted = await prisma.standardMappingVerification.findMany({
    where: { verifierId: adminId, status: "VERIFIED", verifiedAt: { not: null } },
    select: { createdAt: true, verifiedAt: true },
    orderBy: { verifiedAt: "desc" },
    take: 500,
  });

  let avgVerificationTimeMs: number | null = null;
  if (lastCompleted.length > 0) {
    const sum = lastCompleted.reduce((acc, r) => acc + (r.verifiedAt!.getTime() - r.createdAt.getTime()), 0);
    avgVerificationTimeMs = sum / lastCompleted.length;
  }

  return {
    verificationsCompleted: verifiedCount,
    verificationsInReview: inReviewCount,
    avgVerificationTimeMs,
    lastVerifiedAt: lastVerifiedAgg._max.verifiedAt ?? null,
  };
}

export function createAdminUserController(deps: ControllerDeps): Router {
  const router = express.Router();

  router.post(
    "/",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{}, {}, { email?: string; password?: string; firstName?: string; lastName?: string; contactPhone?: string; role?: AdminRole }>, res, next) => {
      try {
        const adminBody = req.body ?? {};
        const email = String(adminBody.email ?? "").trim().toLowerCase();
        const password = String(adminBody.password ?? "");
        const firstName = adminBody.firstName ?? null;
        const lastName = adminBody.lastName ?? null;
        const contactPhone = adminBody.contactPhone ?? null;
        const role = adminBody.role;

        if (!email) throw new AdminUserControllerError(400, "Email is required", "EMAIL_MISSING");
        if (!password) throw new AdminUserControllerError(400, "Password is required", "PASSWORD_MISSING");
        if (!role || !isAdminRole(String(role))) throw new AdminUserControllerError(400, "Invalid role", "ROLE_INVALID");

        const created = await deps.adminUserService.createUser(
          { email, password, firstName, lastName, contactPhone, role: role as AdminRole },
          getCurrentOrThrow(req).id,
        );

        return res.status(201).json({
          id: created.id,
          email: created.email,
          firstName: created.firstName ?? null,
          lastName: created.lastName ?? null,
          role: created.role,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get(
    "/",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{}, {}, {}, { role?: string; isActive?: string; search?: string; page?: string; limit?: string }>, res, next) => {
      try {
        const q = req.query ?? {};
        const role = q.role && isAdminRole(String(q.role)) ? (q.role as AdminRole) : undefined;
        const isActive = parseBoolean(q.isActive);
        const search = typeof q.search === "string" ? q.search : undefined;
        const page = q.page != null ? Number(q.page) : 1;
        const limit = q.limit != null ? Number(q.limit) : 25;

        const result = await deps.adminUserService.listUsers(
          { role, isActive, search },
          { page: Number.isFinite(page) ? page : 1, limit: Number.isFinite(limit) ? limit : 25 },
        );

        return res.json({
          users: result.items.map((u) => ({
            id: u.id,
            email: u.email,
            firstName: u.firstName ?? null,
            lastName: u.lastName ?? null,
            role: u.role,
            contactPhone: u.contactPhone ?? null,
            isActive: u.isActive,
            lastLoginAt: u.lastLoginAt ?? null,
          })),
          total: result.total,
          page: result.page,
          limit: result.limit,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get("/:id", requireSelfOrSuperAdmin, async (req: Request<{ id: string }>, res, next) => {
    try {
      const { id } = req.params;
      const normalizedId = String(id ?? "").trim();
      if (!normalizedId) throw new AdminUserControllerError(400, "Missing id", "ADMIN_ID_MISSING");

      const user = await deps.adminUserService.getUserById(normalizedId);
      const verificationStats = await computeVerificationStats(deps.prisma, normalizedId);

      return res.json({
        ...user,
        verificationStats,
      });
    } catch (e) {
      return next(e);
    }
  });

  router.put(
    "/:id",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{ id: string }, {}, { firstName?: string; lastName?: string; contactPhone?: string; role?: AdminRole; isActive?: boolean }>, res, next) => {
      try {
        const { id } = req.params;
        const normalizedId = String(id ?? "").trim();
        if (!normalizedId) throw new AdminUserControllerError(400, "Missing id", "ADMIN_ID_MISSING");

        const update = req.body ?? {};
        const data: {
          firstName?: string | null;
          lastName?: string | null;
          contactPhone?: string | null;
          role?: AdminRole;
          isActive?: boolean;
        } = {};

        if (typeof update.firstName === "string") data.firstName = update.firstName;
        if (typeof update.lastName === "string") data.lastName = update.lastName;
        if (update.contactPhone === undefined) {
          // omit
        } else if (typeof update.contactPhone === "string") {
          data.contactPhone = update.contactPhone;
        }
        if (update.role != null) {
          if (!isAdminRole(String(update.role))) throw new AdminUserControllerError(400, "Invalid role", "ROLE_INVALID");
          data.role = update.role;
        }
        if (typeof update.isActive === "boolean") data.isActive = update.isActive;

        const updated = await deps.adminUserService.updateUser(normalizedId, data as any, getCurrentOrThrow(req).id);

        return res.json({ id: updated.id, email: updated.email, firstName: updated.firstName ?? null, lastName: updated.lastName ?? null, role: updated.role });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.delete("/:id", requireRole(["SUPER_ADMIN"]), async (req: Request<{ id: string }>, res, next) => {
    try {
      const { id } = req.params;
      const normalizedId = String(id ?? "").trim();
      if (!normalizedId) throw new AdminUserControllerError(400, "Missing id", "ADMIN_ID_MISSING");

      await deps.adminUserService.deleteUser(normalizedId, getCurrentOrThrow(req).id);
      return res.json({ ok: true });
    } catch (e) {
      return next(e);
    }
  });

  router.post(
    "/:id/reset-password",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{ id: string }>, res, next) => {
      try {
        const { id } = req.params;
        const normalizedId = String(id ?? "").trim();
        if (!normalizedId) throw new AdminUserControllerError(400, "Missing id", "ADMIN_ID_MISSING");

        await deps.adminUserService.resetPassword(normalizedId, getCurrentOrThrow(req).id);
        return res.json({ ok: true });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get("/:id/statistics", requireSelfOrSuperAdmin, async (req: Request<{ id: string }>, res, next) => {
    try {
      const { id } = req.params;
      const normalizedId = String(id ?? "").trim();
      if (!normalizedId) throw new AdminUserControllerError(400, "Missing id", "ADMIN_ID_MISSING");

      const [verificationStats, changeReqHandled, timeline] = await Promise.all([
        computeVerificationStats(deps.prisma, normalizedId),
        deps.prisma.mappingChangeRequest.count({ where: { reviewedById: normalizedId } }),
        deps.prisma.auditLog.findMany({
          where: { adminId: normalizedId },
          orderBy: { timestamp: "desc" },
          take: 30,
          select: { id: true, action: true, timestamp: true, details: true },
        }),
      ]);

      return res.json({
        verificationsCompleted: verificationStats.verificationsCompleted,
        avgVerificationTime: verificationStats.avgVerificationTimeMs,
        changeRequestsHandled: changeReqHandled,
        activityTimeline: timeline.map((t) => ({
          id: t.id,
          action: t.action,
          timestamp: t.timestamp,
          details: t.details,
        })),
      });
    } catch (e) {
      return next(e);
    }
  });

  return router;
}

