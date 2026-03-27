import { AuditAction, type PrismaClient, type VerificationStatus } from "@prisma/client";

type ServiceDeps = {
  prisma: PrismaClient;
};

type ChangeRequestData = {
  proposedHsCode: string;
  reason: string;
  justification: string;
  attachments?: unknown;
};

type PendingVerificationFilters = {
  thcId?: string;
  tcId?: string;
};

type PendingVerificationItem = {
  mappingId: string;
  standardId: string;
  standard: {
    arsNumber: string;
    titleEn: string;
    year: number;
    thcId: string;
    tcId: string | null;
  };
  currentMapping: {
    hsCode: string;
    isPrimary: boolean;
    validFrom: Date;
    validTo: Date | null;
    isVerified: boolean;
    verificationStatus: VerificationStatus;
  };
  verification: {
    id: string | null;
    status: VerificationStatus | null;
    verifierId: string | null;
    createdAt: Date | null;
    verifiedAt: Date | null;
    comments: string | null;
  };
  daysPending: number;
};

type PendingVerificationsByTC = {
  tcId: string | null;
  items: PendingVerificationItem[];
};

type PendingVerificationsByTHC = {
  thcId: string;
  tcGroups: PendingVerificationsByTC[];
};

type BatchVerifySummary = {
  total: number;
  successCount: number;
  failureCount: number;
  succeededMappingIds: string[];
  failed: Array<{ mappingId: string; reason: string }>;
};

class MappingVerificationServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "MappingVerificationServiceError";
  }
}

function normalizeId(id: string): string {
  return String(id ?? "").trim();
}

function assertRequired(value: string, message: string, code: string): string {
  const normalized = normalizeId(value);
  if (!normalized) throw new MappingVerificationServiceError(400, message, code);
  return normalized;
}

function daysBetween(from: Date, to: Date): number {
  const ms = to.getTime() - from.getTime();
  if (ms <= 0) return 0;
  return Math.floor(ms / 86_400_000);
}

export class MappingVerificationService {
  constructor(private readonly deps: ServiceDeps) {}

  private async ensureActiveAdmin(adminId: string) {
    const admin = await this.deps.prisma.adminUser.findUnique({
      where: { id: adminId },
      select: { id: true, isActive: true, role: true },
    });
    if (!admin) throw new MappingVerificationServiceError(404, "Admin user not found", "ADMIN_NOT_FOUND");
    if (!admin.isActive) throw new MappingVerificationServiceError(401, "Admin inactive", "ADMIN_INACTIVE");
    return admin;
  }

  private async ensureVerifierAssignedToMappingTHC(mappingId: string, verifierId: string) {
    const mapping = await this.deps.prisma.standardHSMapping.findUnique({
      where: { id: mappingId },
      select: {
        id: true,
        hsCode: true,
        standardId: true,
        standard: {
          select: {
            id: true,
            arsNumber: true,
            thcId: true,
            tcId: true,
          },
        },
      },
    });

    if (!mapping) throw new MappingVerificationServiceError(404, "Mapping not found", "MAPPING_NOT_FOUND");

    const assignment = await this.deps.prisma.tHCManager.findFirst({
      where: {
        adminUserId: verifierId,
        thcId: mapping.standard.thcId,
      },
      select: { id: true },
    });

    if (!assignment) {
      throw new MappingVerificationServiceError(403, "Verifier is not assigned to mapping THC", "VERIFIER_NOT_ASSIGNED_TO_THC", {
        mappingId,
        thcId: mapping.standard.thcId,
      });
    }

    return mapping;
  }

  async startVerification(mappingId: string, verifierId: string) {
    const normalizedMappingId = assertRequired(mappingId, "mappingId is required", "MAPPING_ID_MISSING");
    const normalizedVerifierId = assertRequired(verifierId, "verifierId is required", "VERIFIER_ID_MISSING");
    await this.ensureActiveAdmin(normalizedVerifierId);

    const mapping = await this.ensureVerifierAssignedToMappingTHC(normalizedMappingId, normalizedVerifierId);

    const activeVerification = await this.deps.prisma.standardMappingVerification.findFirst({
      where: {
        mappingId: normalizedMappingId,
        status: "IN_REVIEW",
      },
      select: { id: true },
    });
    if (activeVerification) {
      throw new MappingVerificationServiceError(409, "An active verification already exists", "ACTIVE_VERIFICATION_EXISTS", {
        mappingId: normalizedMappingId,
        verificationId: activeVerification.id,
      });
    }

    return this.deps.prisma.$transaction(async (tx) => {
      const verification = await tx.standardMappingVerification.upsert({
        where: { mappingId: normalizedMappingId },
        create: {
          mappingId: normalizedMappingId,
          verifierId: normalizedVerifierId,
          status: "IN_REVIEW",
        },
        update: {
          verifierId: normalizedVerifierId,
          status: "IN_REVIEW",
          comments: null,
          verifiedAt: null,
        },
      });

      await tx.standardHSMapping.update({
        where: { id: normalizedMappingId },
        data: {
          verificationStatus: "IN_REVIEW",
        },
      });

      await tx.auditLog.create({
        data: {
          action: "MAPPING_UPDATE" as AuditAction,
          adminId: normalizedVerifierId,
          details: {
            kind: "MAPPING_VERIFICATION_STARTED",
            mappingId: normalizedMappingId,
            verificationId: verification.id,
            standardId: mapping.standardId,
            thcId: mapping.standard.thcId,
            tcId: mapping.standard.tcId,
          },
        },
      });

      return verification;
    });
  }

  async verifyMapping(verificationId: string, comments: string, verifierId: string) {
    const normalizedVerificationId = assertRequired(verificationId, "verificationId is required", "VERIFICATION_ID_MISSING");
    const normalizedVerifierId = assertRequired(verifierId, "verifierId is required", "VERIFIER_ID_MISSING");
    await this.ensureActiveAdmin(normalizedVerifierId);

    const verification = await this.deps.prisma.standardMappingVerification.findUnique({
      where: { id: normalizedVerificationId },
      include: {
        mapping: {
          select: {
            id: true,
            standardId: true,
            hsCode: true,
            standard: {
              select: {
                thcId: true,
                tcId: true,
                arsNumber: true,
              },
            },
          },
        },
      },
    });

    if (!verification) throw new MappingVerificationServiceError(404, "Verification record not found", "VERIFICATION_NOT_FOUND");

    const assignment = await this.deps.prisma.tHCManager.findFirst({
      where: {
        adminUserId: normalizedVerifierId,
        thcId: verification.mapping.standard.thcId,
      },
      select: { id: true },
    });
    if (!assignment) {
      throw new MappingVerificationServiceError(403, "Verifier does not have permission for this THC", "VERIFIER_PERMISSION_DENIED", {
        thcId: verification.mapping.standard.thcId,
      });
    }

    const now = new Date();

    return this.deps.prisma.$transaction(async (tx) => {
      const updatedVerification = await tx.standardMappingVerification.update({
        where: { id: normalizedVerificationId },
        data: {
          status: "VERIFIED",
          comments: comments?.trim() || null,
          verifiedAt: now,
        },
      });

      const updatedMapping = await tx.standardHSMapping.update({
        where: { id: verification.mapping.id },
        data: {
          isVerified: true,
          verifiedAt: now,
          verifiedById: normalizedVerifierId,
          verificationStatus: "VERIFIED",
        },
      });

      await tx.auditLog.create({
        data: {
          action: "MAPPING_UPDATE" as AuditAction,
          adminId: normalizedVerifierId,
          details: {
            kind: "MAPPING_VERIFIED",
            verificationId: normalizedVerificationId,
            mappingId: verification.mapping.id,
            standardId: verification.mapping.standardId,
            hsCode: verification.mapping.hsCode,
            thcId: verification.mapping.standard.thcId,
            tcId: verification.mapping.standard.tcId,
            comments: comments?.trim() || null,
            verifiedAt: now.toISOString(),
          },
        },
      });

      return { verification: updatedVerification, mapping: updatedMapping };
    });
  }

  async requestMappingChange(verificationId: string, changeRequestData: ChangeRequestData, requestorId: string) {
    const normalizedVerificationId = assertRequired(verificationId, "verificationId is required", "VERIFICATION_ID_MISSING");
    const normalizedRequestorId = assertRequired(requestorId, "requestorId is required", "REQUESTOR_ID_MISSING");
    const proposedHsCode = assertRequired(changeRequestData?.proposedHsCode ?? "", "proposedHsCode is required", "PROPOSED_HS_CODE_MISSING");
    const reason = assertRequired(changeRequestData?.reason ?? "", "reason is required", "CHANGE_REASON_MISSING");
    const justification = assertRequired(changeRequestData?.justification ?? "", "justification is required", "CHANGE_JUSTIFICATION_MISSING");

    await this.ensureActiveAdmin(normalizedRequestorId);

    const verification = await this.deps.prisma.standardMappingVerification.findUnique({
      where: { id: normalizedVerificationId },
      include: {
        mapping: {
          include: {
            standard: { select: { thcId: true, tcId: true } },
          },
        },
      },
    });

    if (!verification) throw new MappingVerificationServiceError(404, "Verification record not found", "VERIFICATION_NOT_FOUND");

    const hsCode = await this.deps.prisma.tariffLine.findUnique({
      where: { hsCode: proposedHsCode },
      select: { hsCode: true, isActive: true },
    });
    if (!hsCode) throw new MappingVerificationServiceError(404, "Proposed HS code not found", "PROPOSED_HS_CODE_NOT_FOUND");
    if (!hsCode.isActive) {
      throw new MappingVerificationServiceError(400, "Proposed HS code is not active", "PROPOSED_HS_CODE_INACTIVE", {
        hsCode: proposedHsCode,
      });
    }

    const leadsAndSuperAdmins = await this.deps.prisma.adminUser.findMany({
      where: {
        isActive: true,
        OR: [
          { role: "SUPER_ADMIN" },
          {
            managedTHCs: {
              some: {
                thcId: verification.mapping.standard.thcId,
                isLead: true,
              },
            },
          },
        ],
      },
      select: { id: true, email: true, role: true },
    });

    const result = await this.deps.prisma.$transaction(async (tx) => {
      const changeRequest = await tx.mappingChangeRequest.create({
        data: {
          mappingId: verification.mappingId,
          requestedById: normalizedRequestorId,
          currentHsCode: verification.mapping.hsCode,
          proposedHsCode,
          reason,
          justification,
          supportingDocs: (changeRequestData.attachments ?? null) as any,
          status: "PENDING",
        },
        select: { id: true },
      });

      await tx.standardMappingVerification.update({
        where: { id: normalizedVerificationId },
        data: { status: "IN_REVIEW" },
      });

      await tx.auditLog.create({
        data: {
          action: "MAPPING_UPDATE" as AuditAction,
          adminId: normalizedRequestorId,
          details: {
            kind: "MAPPING_CHANGE_REQUEST_CREATED",
            verificationId: normalizedVerificationId,
            mappingId: verification.mappingId,
            changeRequestId: changeRequest.id,
            currentHsCode: verification.mapping.hsCode,
            proposedHsCode,
            reason,
            notifiedAdminIds: leadsAndSuperAdmins.map((x) => x.id),
            notifiedCount: leadsAndSuperAdmins.length,
          },
        },
      });

      if (leadsAndSuperAdmins.length > 0) {
        await tx.auditLog.createMany({
          data: leadsAndSuperAdmins.map((recipient) => ({
            action: "MAPPING_UPDATE" as AuditAction,
            adminId: recipient.id,
            details: {
              kind: "MAPPING_CHANGE_REQUEST_NOTIFICATION",
              changeRequestId: changeRequest.id,
              verificationId: normalizedVerificationId,
              mappingId: verification.mappingId,
              recipientRole: recipient.role,
              initiatedBy: normalizedRequestorId,
            },
          })),
        });
      }

      return changeRequest.id;
    });

    return { changeRequestId: result };
  }

  async getPendingVerifications(managerId: string, filters: PendingVerificationFilters = {}): Promise<PendingVerificationsByTHC[]> {
    const normalizedManagerId = assertRequired(managerId, "managerId is required", "MANAGER_ID_MISSING");
    await this.ensureActiveAdmin(normalizedManagerId);

    const assignments = await this.deps.prisma.tHCManager.findMany({
      where: { adminUserId: normalizedManagerId },
      select: { thcId: true },
    });
    const managerTHCs = assignments.map((a) => a.thcId);

    if (managerTHCs.length === 0) return [];

    const allowedTHCs = filters.thcId ? managerTHCs.filter((id) => id === filters.thcId) : managerTHCs;
    if (allowedTHCs.length === 0) return [];

    const mappings = await this.deps.prisma.standardHSMapping.findMany({
      where: {
        standard: {
          thcId: { in: allowedTHCs },
          ...(filters.tcId ? { tcId: filters.tcId } : {}),
        },
        OR: [{ verificationStatus: "IN_REVIEW" }, { isVerified: false }],
      },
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
        verifications: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            status: true,
            verifierId: true,
            createdAt: true,
            verifiedAt: true,
            comments: true,
          },
        },
      },
      orderBy: [{ createdAt: "asc" }],
    });

    const now = new Date();
    const items: PendingVerificationItem[] = mappings.map((m) => {
      const latestVerification = m.verifications[0] ?? null;
      const pendingFrom = latestVerification?.createdAt ?? m.createdAt;
      return {
        mappingId: m.id,
        standardId: m.standard.id,
        standard: {
          arsNumber: m.standard.arsNumber,
          titleEn: m.standard.titleEn,
          year: m.standard.year,
          thcId: m.standard.thcId,
          tcId: m.standard.tcId,
        },
        currentMapping: {
          hsCode: m.hsCode,
          isPrimary: m.isPrimary,
          validFrom: m.validFrom,
          validTo: m.validTo,
          isVerified: m.isVerified,
          verificationStatus: m.verificationStatus,
        },
        verification: {
          id: latestVerification?.id ?? null,
          status: latestVerification?.status ?? null,
          verifierId: latestVerification?.verifierId ?? null,
          createdAt: latestVerification?.createdAt ?? null,
          verifiedAt: latestVerification?.verifiedAt ?? null,
          comments: latestVerification?.comments ?? null,
        },
        daysPending: daysBetween(pendingFrom, now),
      };
    });

    items.sort((a, b) => {
      if (b.daysPending !== a.daysPending) return b.daysPending - a.daysPending;
      const aCreatedAt = a.verification.createdAt ?? a.currentMapping.validFrom;
      const bCreatedAt = b.verification.createdAt ?? b.currentMapping.validFrom;
      return aCreatedAt.getTime() - bCreatedAt.getTime();
    });

    const thcMap = new Map<string, Map<string | null, PendingVerificationItem[]>>();
    for (const item of items) {
      if (!thcMap.has(item.standard.thcId)) thcMap.set(item.standard.thcId, new Map<string | null, PendingVerificationItem[]>());
      const tcMap = thcMap.get(item.standard.thcId)!;
      const tcKey = item.standard.tcId ?? null;
      const bucket = tcMap.get(tcKey) ?? [];
      bucket.push(item);
      tcMap.set(tcKey, bucket);
    }

    const grouped: PendingVerificationsByTHC[] = [];
    for (const [thcId, tcMap] of thcMap) {
      const tcGroups: PendingVerificationsByTC[] = [];
      for (const [tcId, tcItems] of tcMap) {
        tcGroups.push({ tcId, items: tcItems });
      }
      tcGroups.sort((a, b) => (a.tcId ?? "").localeCompare(b.tcId ?? ""));
      grouped.push({ thcId, tcGroups });
    }
    grouped.sort((a, b) => a.thcId.localeCompare(b.thcId));

    return grouped;
  }

  async batchVerify(mappingIds: string[], verifierId: string, comments: string): Promise<BatchVerifySummary> {
    const normalizedVerifierId = assertRequired(verifierId, "verifierId is required", "VERIFIER_ID_MISSING");
    await this.ensureActiveAdmin(normalizedVerifierId);

    const uniqueIds = [...new Set((mappingIds ?? []).map((id) => normalizeId(id)).filter(Boolean))];
    if (uniqueIds.length === 0) {
      throw new MappingVerificationServiceError(400, "At least one mappingId is required", "MAPPING_IDS_MISSING");
    }

    const failures: Array<{ mappingId: string; reason: string }> = [];
    const allowedMappings: Array<{ mappingId: string; standardId: string; thcId: string; tcId: string | null }> = [];

    for (const mappingId of uniqueIds) {
      try {
        const mapping = await this.ensureVerifierAssignedToMappingTHC(mappingId, normalizedVerifierId);
        allowedMappings.push({
          mappingId,
          standardId: mapping.standardId,
          thcId: mapping.standard.thcId,
          tcId: mapping.standard.tcId,
        });
      } catch (error) {
        const reason =
          error instanceof MappingVerificationServiceError
            ? `${error.code}: ${error.message}`
            : "UNKNOWN_ERROR: Failed validation";
        failures.push({ mappingId, reason });
      }
    }

    if (allowedMappings.length === 0) {
      return {
        total: uniqueIds.length,
        successCount: 0,
        failureCount: failures.length,
        succeededMappingIds: [],
        failed: failures,
      };
    }

    const now = new Date();
    const succeededMappingIds = allowedMappings.map((x) => x.mappingId);
    const commonComments = comments?.trim() || null;

    await this.deps.prisma.$transaction(async (tx) => {
      for (const row of allowedMappings) {
        await tx.standardMappingVerification.upsert({
          where: { mappingId: row.mappingId },
          create: {
            mappingId: row.mappingId,
            verifierId: normalizedVerifierId,
            status: "VERIFIED",
            comments: commonComments,
            verifiedAt: now,
          },
          update: {
            verifierId: normalizedVerifierId,
            status: "VERIFIED",
            comments: commonComments,
            verifiedAt: now,
          },
        });

        await tx.standardHSMapping.update({
          where: { id: row.mappingId },
          data: {
            isVerified: true,
            verifiedAt: now,
            verifiedById: normalizedVerifierId,
            verificationStatus: "VERIFIED",
          },
        });
      }

      await tx.auditLog.create({
        data: {
          action: "MAPPING_UPDATE" as AuditAction,
          adminId: normalizedVerifierId,
          details: {
            kind: "MAPPING_BATCH_VERIFIED",
            verifiedAt: now.toISOString(),
            totalRequested: uniqueIds.length,
            successCount: allowedMappings.length,
            failureCount: failures.length,
            succeededMappingIds,
            failed: failures,
          },
        },
      });
    });

    return {
      total: uniqueIds.length,
      successCount: allowedMappings.length,
      failureCount: failures.length,
      succeededMappingIds,
      failed: failures,
    };
  }

  async getVerificationHistory(mappingId: string) {
    const normalizedMappingId = assertRequired(mappingId, "mappingId is required", "MAPPING_ID_MISSING");

    const mappingExists = await this.deps.prisma.standardHSMapping.findUnique({
      where: { id: normalizedMappingId },
      select: { id: true },
    });
    if (!mappingExists) throw new MappingVerificationServiceError(404, "Mapping not found", "MAPPING_NOT_FOUND");

    return this.deps.prisma.standardMappingVerification.findMany({
      where: { mappingId: normalizedMappingId },
      include: {
        verifier: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
          },
        },
        verificationComments: {
          orderBy: { createdAt: "desc" },
          include: {
            commenter: {
              select: { id: true, email: true, firstName: true, lastName: true, role: true },
            },
          },
        },
        mapping: {
          select: {
            id: true,
            hsCode: true,
            changeRequests: {
              orderBy: { createdAt: "desc" },
              select: {
                id: true,
                requestedById: true,
                currentHsCode: true,
                proposedHsCode: true,
                reason: true,
                justification: true,
                supportingDocs: true,
                status: true,
                reviewComments: true,
                implementedAt: true,
                createdAt: true,
                updatedAt: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }
}

