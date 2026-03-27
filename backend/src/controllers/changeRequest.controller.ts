import type { Request, Response, Router } from "express";
import express from "express";

import { requireRole } from "../middleware/adminAuth.middleware.js";
import { ChangeRequestService } from "../services/changeRequest.service.js";
import type { PrismaClient } from "@prisma/client";

type ControllerDeps = {
  prisma: PrismaClient;
  changeRequestService: ChangeRequestService;
};

class ChangeRequestControllerError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ChangeRequestControllerError";
  }
}

function asString(v: unknown): string {
  return String(v ?? "").trim();
}

function getCurrentAdmin(req: Request): { id: string; role: string } {
  const admin = (req as any).admin as { id?: string; role?: string } | undefined;
  if (!admin?.id || !admin?.role) throw new ChangeRequestControllerError(401, "Admin not authenticated", "ADMIN_AUTH_REQUIRED");
  return { id: admin.id, role: admin.role };
}

async function ensureManagerHasTHCPermission(prisma: PrismaClient, managerId: string, mappingId: string): Promise<{ hsCode: string }> {
  const mapping = await prisma.standardHSMapping.findUnique({
    where: { id: mappingId },
    select: {
      id: true,
      hsCode: true,
      standard: { select: { thcId: true } },
    },
  });
  if (!mapping) throw new ChangeRequestControllerError(404, "Mapping not found", "MAPPING_NOT_FOUND");

  const assignment = await prisma.tHCManager.findFirst({
    where: { adminUserId: managerId, thcId: mapping.standard.thcId },
    select: { id: true },
  });
  if (!assignment) {
    throw new ChangeRequestControllerError(403, "Manager not assigned to mapping THC", "MANAGER_THC_FORBIDDEN", {
      mappingId,
      thcId: mapping.standard.thcId,
    });
  }

  return { hsCode: mapping.hsCode };
}

export function createManagerChangeRequestController(deps: ControllerDeps): Router {
  const router = express.Router();
  router.use(requireRole(["TC_MANAGER"]));

  router.post(
    "/",
    async (
      req: Request<
        {},
        {},
        { mappingId?: string; proposedHsCode?: string; reason?: string; justification?: string; attachments?: unknown }
      >,
      res: Response,
      next,
    ) => {
      try {
        const admin = getCurrentAdmin(req);
        const mappingId = asString(req.body?.mappingId);
        const proposedHsCode = asString(req.body?.proposedHsCode);
        const reason = asString(req.body?.reason);
        const justification = asString(req.body?.justification);
        const attachments = req.body?.attachments;

        if (!mappingId) throw new ChangeRequestControllerError(400, "mappingId is required", "MAPPING_ID_MISSING");
        if (!proposedHsCode) throw new ChangeRequestControllerError(400, "proposedHsCode is required", "PROPOSED_HS_CODE_MISSING");
        if (!reason) throw new ChangeRequestControllerError(400, "reason is required", "CHANGE_REASON_MISSING");
        if (!justification) throw new ChangeRequestControllerError(400, "justification is required", "CHANGE_JUSTIFICATION_MISSING");

        const mapping = await ensureManagerHasTHCPermission(deps.prisma, admin.id, mappingId);

        const proposed = await deps.prisma.tariffLine.findUnique({
          where: { hsCode: proposedHsCode },
          select: { hsCode: true, isActive: true },
        });
        if (!proposed) throw new ChangeRequestControllerError(404, "Proposed HS code not found", "PROPOSED_HS_CODE_NOT_FOUND");
        if (!proposed.isActive) throw new ChangeRequestControllerError(400, "Proposed HS code is not active", "PROPOSED_HS_CODE_INACTIVE");

        const created = await deps.prisma.mappingChangeRequest.create({
          data: {
            mappingId,
            requestedById: admin.id,
            currentHsCode: mapping.hsCode,
            proposedHsCode,
            reason,
            justification,
            supportingDocs: (attachments ?? null) as any,
            status: "PENDING",
          },
          select: { id: true },
        });

        await deps.prisma.auditLog.create({
          data: {
            action: "MAPPING_UPDATE",
            adminId: admin.id,
            details: {
              kind: "MAPPING_CHANGE_REQUEST_CREATED_DIRECT",
              changeRequestId: created.id,
              mappingId,
              proposedHsCode,
              reason,
            },
          },
        });

        return res.status(201).json({ changeRequestId: created.id });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get(
    "/history",
    async (req: Request<{}, {}, {}, { status?: string }>, res: Response, next) => {
      try {
        const admin = getCurrentAdmin(req);
        const statusFilter = req.query.status ? asString(req.query.status).toUpperCase() : undefined;

        const requests = await deps.changeRequestService.getUserChangeRequests(admin.id);
        const filtered = statusFilter ? requests.filter((r) => r.status === statusFilter) : requests;
        return res.json(filtered);
      } catch (e) {
        return next(e);
      }
    },
  );

  return router;
}

export function createAdminChangeRequestController(deps: ControllerDeps): Router {
  const router = express.Router();
  router.use(requireRole(["SUPER_ADMIN", "STANDARD_MANAGER"]));

  router.get(
    "/pending",
    async (req: Request<{}, {}, {}, { thcId?: string; tcId?: string; standardId?: string }>, res: Response, next) => {
      try {
        const filters = {
          thcId: req.query.thcId ? asString(req.query.thcId) : undefined,
          tcId: req.query.tcId ? asString(req.query.tcId) : undefined,
          standardId: req.query.standardId ? asString(req.query.standardId) : undefined,
        };
        const rows = await deps.changeRequestService.getPendingChangeRequests(filters);
        return res.json(rows);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.put(
    "/:id/approve",
    async (req: Request<{ id: string }, {}, { comments?: string }>, res: Response, next) => {
      try {
        const admin = getCurrentAdmin(req);
        const id = asString(req.params.id);
        if (!id) throw new ChangeRequestControllerError(400, "Missing change request id", "CHANGE_REQUEST_ID_MISSING");

        const comments = asString(req.body?.comments ?? "");
        const result = await deps.changeRequestService.approveChangeRequest(id, admin.id, comments);
        return res.json(result);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.put(
    "/:id/reject",
    async (req: Request<{ id: string }, {}, { reason?: string }>, res: Response, next) => {
      try {
        const admin = getCurrentAdmin(req);
        const id = asString(req.params.id);
        if (!id) throw new ChangeRequestControllerError(400, "Missing change request id", "CHANGE_REQUEST_ID_MISSING");
        const reason = asString(req.body?.reason);
        if (!reason) throw new ChangeRequestControllerError(400, "reason is required", "REJECTION_REASON_MISSING");

        const result = await deps.changeRequestService.rejectChangeRequest(id, admin.id, reason);
        return res.json(result);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get("/:id", async (req: Request<{ id: string }>, res: Response, next) => {
    try {
      const id = asString(req.params.id);
      if (!id) throw new ChangeRequestControllerError(400, "Missing change request id", "CHANGE_REQUEST_ID_MISSING");

      const row = await deps.prisma.mappingChangeRequest.findUnique({
        where: { id },
        include: {
          mapping: {
            include: {
              standard: {
                select: {
                  id: true,
                  arsNumber: true,
                  titleEn: true,
                  year: true,
                  thcId: true,
                  tcId: true,
                },
              },
            },
          },
          requestedBy: {
            select: { id: true, email: true, firstName: true, lastName: true, role: true },
          },
          reviewedBy: {
            select: { id: true, email: true, firstName: true, lastName: true, role: true },
          },
        },
      });
      if (!row) throw new ChangeRequestControllerError(404, "Change request not found", "CHANGE_REQUEST_NOT_FOUND");

      return res.json(row);
    } catch (e) {
      return next(e);
    }
  });

  return router;
}

