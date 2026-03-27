import { AuditAction, type PrismaClient, type VerificationStatus } from "@prisma/client";

type ServiceDeps = {
  prisma: PrismaClient;
};

type PendingChangeRequestFilters = {
  thcId?: string;
  tcId?: string;
  standardId?: string;
};

class ChangeRequestServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ChangeRequestServiceError";
  }
}

function normalizeId(value: string): string {
  return String(value ?? "").trim();
}

function assertRequired(value: string, message: string, code: string): string {
  const normalized = normalizeId(value);
  if (!normalized) throw new ChangeRequestServiceError(400, message, code);
  return normalized;
}

function normalizeComment(value: string): string | null {
  const v = String(value ?? "").trim();
  return v.length > 0 ? v : null;
}

export class ChangeRequestService {
  constructor(private readonly deps: ServiceDeps) {}

  private async requireActiveAdmin(adminId: string) {
    const admin = await this.deps.prisma.adminUser.findUnique({
      where: { id: adminId },
      select: { id: true, role: true, isActive: true, email: true, firstName: true, lastName: true },
    });
    if (!admin) throw new ChangeRequestServiceError(404, "Admin user not found", "ADMIN_NOT_FOUND");
    if (!admin.isActive) throw new ChangeRequestServiceError(401, "Admin inactive", "ADMIN_INACTIVE");
    return admin;
  }

  private async requireReviewerPermission(reviewerId: string) {
    const reviewer = await this.requireActiveAdmin(reviewerId);
    if (reviewer.role !== "SUPER_ADMIN" && reviewer.role !== "STANDARD_MANAGER") {
      throw new ChangeRequestServiceError(403, "Reviewer is not authorized", "REVIEWER_PERMISSION_DENIED", {
        reviewerRole: reviewer.role,
      });
    }
    return reviewer;
  }

  async approveChangeRequest(changeRequestId: string, reviewerId: string, comments: string) {
    const normalizedChangeRequestId = assertRequired(changeRequestId, "changeRequestId is required", "CHANGE_REQUEST_ID_MISSING");
    const normalizedReviewerId = assertRequired(reviewerId, "reviewerId is required", "REVIEWER_ID_MISSING");
    const reviewComments = normalizeComment(comments);

    await this.requireReviewerPermission(normalizedReviewerId);

    const changeRequest = await this.deps.prisma.mappingChangeRequest.findUnique({
      where: { id: normalizedChangeRequestId },
      include: {
        mapping: {
          include: {
            standard: {
              select: {
                id: true,
                arsNumber: true,
                titleEn: true,
                thcId: true,
                tcId: true,
              },
            },
          },
        },
      },
    });

    if (!changeRequest) throw new ChangeRequestServiceError(404, "Change request not found", "CHANGE_REQUEST_NOT_FOUND");
    if (changeRequest.status !== "PENDING") {
      throw new ChangeRequestServiceError(409, "Only pending change requests can be approved", "CHANGE_REQUEST_STATUS_INVALID", {
        status: changeRequest.status,
      });
    }

    const proposedTariffLine = await this.deps.prisma.tariffLine.findUnique({
      where: { hsCode: changeRequest.proposedHsCode },
      select: { hsCode: true, isActive: true },
    });
    if (!proposedTariffLine) {
      throw new ChangeRequestServiceError(404, "Proposed HS code not found", "PROPOSED_HS_CODE_NOT_FOUND", {
        hsCode: changeRequest.proposedHsCode,
      });
    }
    if (!proposedTariffLine.isActive) {
      throw new ChangeRequestServiceError(400, "Proposed HS code is not active", "PROPOSED_HS_CODE_INACTIVE", {
        hsCode: changeRequest.proposedHsCode,
      });
    }

    const now = new Date();

    return this.deps.prisma.$transaction(async (tx) => {
      let resultingMappingId = changeRequest.mappingId;

      if (changeRequest.mapping.hsCode !== changeRequest.proposedHsCode) {
        await tx.standardHSMapping.update({
          where: { id: changeRequest.mappingId },
          data: { validTo: now },
        });

        const newMapping = await tx.standardHSMapping.create({
          data: {
            standardId: changeRequest.mapping.standardId,
            hsCode: changeRequest.proposedHsCode,
            isPrimary: changeRequest.mapping.isPrimary,
            validFrom: now,
            isVerified: false,
            verifiedAt: null,
            verifiedById: null,
            verificationStatus: "IN_REVIEW",
          },
          select: { id: true },
        });
        resultingMappingId = newMapping.id;
      } else {
        await tx.standardHSMapping.update({
          where: { id: changeRequest.mappingId },
          data: {
            verificationStatus: "IN_REVIEW",
            isVerified: false,
            verifiedAt: null,
            verifiedById: null,
          },
        });
      }

      const updatedChangeRequest = await tx.mappingChangeRequest.update({
        where: { id: normalizedChangeRequestId },
        data: {
          status: "APPROVED",
          reviewedById: normalizedReviewerId,
          reviewComments,
        },
      });

      await tx.auditLog.create({
        data: {
          action: "MAPPING_UPDATE" as AuditAction,
          adminId: normalizedReviewerId,
          details: {
            kind: "MAPPING_CHANGE_REQUEST_APPROVED",
            changeRequestId: normalizedChangeRequestId,
            originalMappingId: changeRequest.mappingId,
            resultingMappingId,
            standardId: changeRequest.mapping.standardId,
            thcId: changeRequest.mapping.standard.thcId,
            tcId: changeRequest.mapping.standard.tcId,
            fromHsCode: changeRequest.currentHsCode,
            toHsCode: changeRequest.proposedHsCode,
            comments: reviewComments,
            reviewedAt: now.toISOString(),
          },
        },
      });

      // Notification-style audit event for requestor.
      await tx.auditLog.create({
        data: {
          action: "MAPPING_UPDATE" as AuditAction,
          adminId: changeRequest.requestedById,
          details: {
            kind: "MAPPING_CHANGE_REQUEST_APPROVED_NOTIFICATION",
            changeRequestId: normalizedChangeRequestId,
            reviewedById: normalizedReviewerId,
            resultingMappingId,
            comments: reviewComments,
          },
        },
      });

      return {
        changeRequest: updatedChangeRequest,
        resultingMappingId,
      };
    });
  }

  async rejectChangeRequest(changeRequestId: string, reviewerId: string, reason: string) {
    const normalizedChangeRequestId = assertRequired(changeRequestId, "changeRequestId is required", "CHANGE_REQUEST_ID_MISSING");
    const normalizedReviewerId = assertRequired(reviewerId, "reviewerId is required", "REVIEWER_ID_MISSING");
    const rejectionReason = assertRequired(reason, "reason is required", "REJECTION_REASON_MISSING");

    await this.requireReviewerPermission(normalizedReviewerId);

    const existing = await this.deps.prisma.mappingChangeRequest.findUnique({
      where: { id: normalizedChangeRequestId },
      select: {
        id: true,
        mappingId: true,
        status: true,
        requestedById: true,
      },
    });
    if (!existing) throw new ChangeRequestServiceError(404, "Change request not found", "CHANGE_REQUEST_NOT_FOUND");
    if (existing.status !== "PENDING") {
      throw new ChangeRequestServiceError(409, "Only pending change requests can be rejected", "CHANGE_REQUEST_STATUS_INVALID", {
        status: existing.status,
      });
    }

    const now = new Date();
    return this.deps.prisma.$transaction(async (tx) => {
      const updated = await tx.mappingChangeRequest.update({
        where: { id: normalizedChangeRequestId },
        data: {
          status: "REJECTED",
          reviewedById: normalizedReviewerId,
          reviewComments: rejectionReason,
        },
      });

      await tx.auditLog.create({
        data: {
          action: "MAPPING_UPDATE" as AuditAction,
          adminId: normalizedReviewerId,
          details: {
            kind: "MAPPING_CHANGE_REQUEST_REJECTED",
            changeRequestId: normalizedChangeRequestId,
            mappingId: existing.mappingId,
            reason: rejectionReason,
            reviewedAt: now.toISOString(),
          },
        },
      });

      await tx.auditLog.create({
        data: {
          action: "MAPPING_UPDATE" as AuditAction,
          adminId: existing.requestedById,
          details: {
            kind: "MAPPING_CHANGE_REQUEST_REJECTED_NOTIFICATION",
            changeRequestId: normalizedChangeRequestId,
            reviewedById: normalizedReviewerId,
            reason: rejectionReason,
          },
        },
      });

      return updated;
    });
  }

  async implementChangeRequest(changeRequestId: string, implementerId: string) {
    const normalizedChangeRequestId = assertRequired(changeRequestId, "changeRequestId is required", "CHANGE_REQUEST_ID_MISSING");
    const normalizedImplementerId = assertRequired(implementerId, "implementerId is required", "IMPLEMENTER_ID_MISSING");

    await this.requireReviewerPermission(normalizedImplementerId);

    const existing = await this.deps.prisma.mappingChangeRequest.findUnique({
      where: { id: normalizedChangeRequestId },
      select: { id: true, status: true, reviewedById: true },
    });
    if (!existing) throw new ChangeRequestServiceError(404, "Change request not found", "CHANGE_REQUEST_NOT_FOUND");
    if (existing.status !== "APPROVED") {
      throw new ChangeRequestServiceError(409, "Only approved change requests can be implemented", "CHANGE_REQUEST_STATUS_INVALID", {
        status: existing.status,
      });
    }

    const now = new Date();
    return this.deps.prisma.$transaction(async (tx) => {
      const updated = await tx.mappingChangeRequest.update({
        where: { id: normalizedChangeRequestId },
        data: {
          status: "IMPLEMENTED",
          implementedAt: now,
          reviewedById: existing.reviewedById ?? normalizedImplementerId,
        },
      });

      await tx.auditLog.create({
        data: {
          action: "MAPPING_UPDATE" as AuditAction,
          adminId: normalizedImplementerId,
          details: {
            kind: "MAPPING_CHANGE_REQUEST_IMPLEMENTED",
            changeRequestId: normalizedChangeRequestId,
            implementedAt: now.toISOString(),
          },
        },
      });

      return updated;
    });
  }

  async getPendingChangeRequests(filters: PendingChangeRequestFilters = {}) {
    const where = {
      status: "PENDING",
      mapping: {
        standard: {
          ...(filters.thcId ? { thcId: filters.thcId } : {}),
          ...(filters.tcId ? { tcId: filters.tcId } : {}),
          ...(filters.standardId ? { id: filters.standardId } : {}),
        },
      },
    };

    return this.deps.prisma.mappingChangeRequest.findMany({
      where,
      include: {
        requestedBy: {
          select: { id: true, email: true, firstName: true, lastName: true, role: true },
        },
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
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async getUserChangeRequests(adminUserId: string) {
    const normalizedAdminUserId = assertRequired(adminUserId, "adminUserId is required", "ADMIN_USER_ID_MISSING");
    await this.requireActiveAdmin(normalizedAdminUserId);

    return this.deps.prisma.mappingChangeRequest.findMany({
      where: { requestedById: normalizedAdminUserId },
      include: {
        mapping: {
          include: {
            standard: {
              select: {
                id: true,
                arsNumber: true,
                titleEn: true,
                thcId: true,
                tcId: true,
              },
            },
          },
        },
        reviewedBy: {
          select: { id: true, email: true, firstName: true, lastName: true, role: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }
}

