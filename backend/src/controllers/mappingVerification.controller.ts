import type { Request, Response, Router } from "express";
import express from "express";
import type { PrismaClient } from "@prisma/client";

import { requireRole } from "../middleware/adminAuth.middleware.js";
import { MappingVerificationService } from "../services/mappingVerification.service.js";

type ControllerDeps = {
  prisma: PrismaClient;
  mappingVerificationService: MappingVerificationService;
};

class MappingVerificationControllerError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "MappingVerificationControllerError";
  }
}

function asString(v: unknown): string {
  return String(v ?? "").trim();
}

function getCurrentManager(req: Request): { id: string; role: string } {
  const admin = (req as any).admin as { id?: string; role?: string } | undefined;
  if (!admin?.id || !admin?.role) {
    throw new MappingVerificationControllerError(401, "Admin not authenticated", "ADMIN_AUTH_REQUIRED");
  }
  return { id: admin.id, role: admin.role };
}

async function ensureManagerTHCAccess(prisma: PrismaClient, managerId: string, mappingId: string) {
  const mapping = await prisma.standardHSMapping.findUnique({
    where: { id: mappingId },
    select: { id: true, standard: { select: { thcId: true } } },
  });
  if (!mapping) throw new MappingVerificationControllerError(404, "Mapping not found", "MAPPING_NOT_FOUND");

  const assigned = await prisma.tHCManager.findFirst({
    where: {
      adminUserId: managerId,
      thcId: mapping.standard.thcId,
    },
    select: { id: true },
  });
  if (!assigned) {
    throw new MappingVerificationControllerError(403, "Manager has no permission for this mapping THC", "MANAGER_THC_FORBIDDEN", {
      mappingId,
      thcId: mapping.standard.thcId,
    });
  }
}

export function createMappingVerificationController(deps: ControllerDeps): Router {
  const router = express.Router();

  // All manager verification endpoints require TC_MANAGER.
  router.use(requireRole(["TC_MANAGER"]));

  router.get(
    "/pending",
    async (req: Request<{}, {}, {}, { thcId?: string; tcId?: string }>, res: Response, next) => {
      try {
        const manager = getCurrentManager(req);
        const filters = {
          thcId: req.query.thcId ? asString(req.query.thcId) : undefined,
          tcId: req.query.tcId ? asString(req.query.tcId) : undefined,
        };

        const grouped = await deps.mappingVerificationService.getPendingVerifications(manager.id, filters);
        return res.json(grouped);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.post("/:mappingId/start", async (req: Request<{ mappingId: string }>, res: Response, next) => {
    try {
      const manager = getCurrentManager(req);
      const mappingId = asString(req.params.mappingId);
      if (!mappingId) throw new MappingVerificationControllerError(400, "Missing mappingId", "MAPPING_ID_MISSING");

      const verification = await deps.mappingVerificationService.startVerification(mappingId, manager.id);
      return res.status(201).json({ verificationId: verification.id });
    } catch (e) {
      return next(e);
    }
  });

  router.post(
    "/:verificationId/verify",
    async (req: Request<{ verificationId: string }, {}, { comments?: string }>, res: Response, next) => {
      try {
        const manager = getCurrentManager(req);
        const verificationId = asString(req.params.verificationId);
        if (!verificationId) throw new MappingVerificationControllerError(400, "Missing verificationId", "VERIFICATION_ID_MISSING");

        const verification = await deps.prisma.standardMappingVerification.findUnique({
          where: { id: verificationId },
          select: { id: true, verifierId: true },
        });
        if (!verification) throw new MappingVerificationControllerError(404, "Verification not found", "VERIFICATION_NOT_FOUND");
        if (verification.verifierId !== manager.id) {
          throw new MappingVerificationControllerError(403, "Only the manager who started verification can verify", "VERIFICATION_OWNER_FORBIDDEN");
        }

        const comments = asString(req.body?.comments ?? "");
        const result = await deps.mappingVerificationService.verifyMapping(verificationId, comments, manager.id);
        return res.json({
          ok: true,
          verificationId: result.verification.id,
          mappingId: result.mapping.id,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.post(
    "/:verificationId/change",
    async (
      req: Request<
        { verificationId: string },
        {},
        { proposedHsCode?: string; reason?: string; justification?: string; attachments?: unknown }
      >,
      res: Response,
      next,
    ) => {
      try {
        const manager = getCurrentManager(req);
        const verificationId = asString(req.params.verificationId);
        if (!verificationId) throw new MappingVerificationControllerError(400, "Missing verificationId", "VERIFICATION_ID_MISSING");

        const payload = {
          proposedHsCode: asString(req.body?.proposedHsCode ?? ""),
          reason: asString(req.body?.reason ?? ""),
          justification: asString(req.body?.justification ?? ""),
          attachments: req.body?.attachments,
        };
        const result = await deps.mappingVerificationService.requestMappingChange(verificationId, payload, manager.id);
        return res.status(201).json(result);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.post(
    "/batch",
    async (req: Request<{}, {}, { mappingIds?: string[]; comments?: string }>, res: Response, next) => {
      try {
        const manager = getCurrentManager(req);
        const mappingIds = Array.isArray(req.body?.mappingIds) ? req.body.mappingIds.map((x) => asString(x)).filter(Boolean) : [];
        const comments = asString(req.body?.comments ?? "");

        const summary = await deps.mappingVerificationService.batchVerify(mappingIds, manager.id, comments);
        return res.json({
          successCount: summary.successCount,
          failedCount: summary.failureCount,
          details: summary.failed,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get("/:mappingId/history", async (req: Request<{ mappingId: string }>, res: Response, next) => {
    try {
      const manager = getCurrentManager(req);
      const mappingId = asString(req.params.mappingId);
      if (!mappingId) throw new MappingVerificationControllerError(400, "Missing mappingId", "MAPPING_ID_MISSING");

      await ensureManagerTHCAccess(deps.prisma, manager.id, mappingId);
      const history = await deps.mappingVerificationService.getVerificationHistory(mappingId);
      return res.json(history);
    } catch (e) {
      return next(e);
    }
  });

  router.get("/statistics", async (req: Request, res: Response, next) => {
    try {
      const manager = getCurrentManager(req);
      const managerAssignments = await deps.prisma.tHCManager.findMany({
        where: { adminUserId: manager.id },
        select: { thcId: true },
      });
      const thcIds = managerAssignments.map((x) => x.thcId);
      if (thcIds.length === 0) {
        return res.json({ byTHC: [], byTC: [], completionRate: 0, avgTime: null });
      }

      const verifications = await deps.prisma.standardMappingVerification.findMany({
        where: {
          verifierId: manager.id,
          mapping: {
            standard: { thcId: { in: thcIds } },
          },
        },
        select: {
          status: true,
          createdAt: true,
          verifiedAt: true,
          mapping: {
            select: {
              standard: {
                select: { thcId: true, tcId: true },
              },
            },
          },
        },
      });

      const byTHCMap = new Map<string, { total: number; verified: number; inReview: number }>();
      const byTCMap = new Map<string, { tcId: string | null; total: number; verified: number; inReview: number }>();
      let total = 0;
      let verified = 0;
      let totalDurationMs = 0;
      let durationCount = 0;

      for (const v of verifications) {
        total += 1;
        if (v.status === "VERIFIED") verified += 1;
        if (v.status === "VERIFIED" && v.verifiedAt) {
          totalDurationMs += v.verifiedAt.getTime() - v.createdAt.getTime();
          durationCount += 1;
        }

        const thcId = v.mapping.standard.thcId;
        const tcId = v.mapping.standard.tcId;

        const thcBucket = byTHCMap.get(thcId) ?? { total: 0, verified: 0, inReview: 0 };
        thcBucket.total += 1;
        if (v.status === "VERIFIED") thcBucket.verified += 1;
        if (v.status === "IN_REVIEW") thcBucket.inReview += 1;
        byTHCMap.set(thcId, thcBucket);

        const tcKey = tcId ?? "__none__";
        const tcBucket = byTCMap.get(tcKey) ?? { tcId, total: 0, verified: 0, inReview: 0 };
        tcBucket.total += 1;
        if (v.status === "VERIFIED") tcBucket.verified += 1;
        if (v.status === "IN_REVIEW") tcBucket.inReview += 1;
        byTCMap.set(tcKey, tcBucket);
      }

      const byTHC = [...byTHCMap.entries()].map(([thcId, d]) => ({
        thcId,
        total: d.total,
        verified: d.verified,
        inReview: d.inReview,
        completionRate: d.total > 0 ? Math.round((d.verified / d.total) * 10000) / 100 : 0,
      }));
      const byTC = [...byTCMap.values()].map((d) => ({
        tcId: d.tcId,
        total: d.total,
        verified: d.verified,
        inReview: d.inReview,
        completionRate: d.total > 0 ? Math.round((d.verified / d.total) * 10000) / 100 : 0,
      }));

      return res.json({
        byTHC,
        byTC,
        completionRate: total > 0 ? Math.round((verified / total) * 10000) / 100 : 0,
        avgTime: durationCount > 0 ? Math.round(totalDurationMs / durationCount) : null,
      });
    } catch (e) {
      return next(e);
    }
  });

  return router;
}

