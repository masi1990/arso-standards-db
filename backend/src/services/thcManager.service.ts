import type { PrismaClient, THC, AdminUser, VerificationStatus } from "@prisma/client";
import { AuditAction } from "@prisma/client";

type ServiceDeps = {
  prisma: PrismaClient;
};

class THCManagerServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "THCManagerServiceError";
  }
}

function normalizeId(id: string): string {
  return String(id).trim();
}

function assertId(id: string, code: string) {
  if (!id) throw new THCManagerServiceError(400, "Missing id", code);
}

export type THCManagerAssignment = {
  id: string;
  adminUserId: string;
  thcId: string;
  assignedAt: Date;
  assignedBy: string | null;
  isLead: boolean;
};

export type THCManagerVerificationStats = {
  totalVerifications: number;
  verifiedVerifications: number;
  inReviewVerifications: number;
  lastVerifiedAt: Date | null;
};

export type THCManagerManagerDetails = {
  id: string;
  name: string;
  email: string;
  contact: string | null;
  isLead: boolean;
  assignedAt: Date;
};

export type THCManagersResult = {
  thcId: string;
  managers: Array<
    THCManagerManagerDetails & {
      verificationStats: THCManagerVerificationStats;
    }
  >;
};

export type ManagerTHCsResult = {
  adminUserId: string;
  thcs: Array<
    Pick<THC, "id" | "code" | "name" | "color"> & {
      isLead: boolean;
      assignedAt: Date;
      verificationStats: THCManagerVerificationStats;
    }
  >;
};

function buildAdminDisplayName(admin: Pick<AdminUser, "firstName" | "lastName">): string {
  const a = (admin.firstName ?? "").trim();
  const b = (admin.lastName ?? "").trim();
  const name = `${a}${a && b ? " " : ""}${b}`.trim();
  return name || "Admin";
}

function toVerificationStats(input: {
  totalVerifications: number;
  verifiedVerifications: number;
  inReviewVerifications: number;
  lastVerifiedAt: Date | null;
}): THCManagerVerificationStats {
  return {
    totalVerifications: input.totalVerifications,
    verifiedVerifications: input.verifiedVerifications,
    inReviewVerifications: input.inReviewVerifications,
    lastVerifiedAt: input.lastVerifiedAt,
  };
}

export class THCManagerService {
  constructor(private readonly deps: ServiceDeps) {}

  private async requireAdminTCManager(
    adminUserId: string,
  ): Promise<Pick<AdminUser, "id" | "role" | "isActive" | "email" | "firstName" | "lastName" | "contactPhone">> {
    assertId(adminUserId, "ADMIN_ID_MISSING");
    const admin = await this.deps.prisma.adminUser.findUnique({
      where: { id: adminUserId },
      select: { id: true, role: true, isActive: true, email: true, firstName: true, lastName: true, contactPhone: true },
    });
    if (!admin) throw new THCManagerServiceError(404, "Admin user not found", "ADMIN_NOT_FOUND");
    if (!admin.isActive) throw new THCManagerServiceError(401, "Admin inactive", "ADMIN_INACTIVE");
    // Acting user can be either a dedicated TC manager or a SUPER_ADMIN.
    // The target manager (assignedBy/adminUserId in other methods) still must be TC_MANAGER.
    if (admin.role !== "TC_MANAGER" && admin.role !== "SUPER_ADMIN")
      throw new THCManagerServiceError(403, "Not authorized", "ADMIN_ROLE_FORBIDDEN");
    return admin;
  }

  private async requireTHC(thcId: string): Promise<Pick<THC, "id" | "code" | "name" | "color">> {
    assertId(thcId, "THC_ID_MISSING");
    const thc = await this.deps.prisma.tHC.findUnique({
      where: { id: thcId },
      select: { id: true, code: true, name: true, color: true },
    });
    if (!thc) throw new THCManagerServiceError(404, "THC not found", "THC_NOT_FOUND");
    return thc;
  }

  private async getLeadCountForTHC(thcId: string): Promise<number> {
    return this.deps.prisma.tHCManager.count({ where: { thcId, isLead: true } });
  }

  private async getVerificationStats(thcId: string, verifierId: string): Promise<THCManagerVerificationStats> {
    const where = {
      verifierId,
      mapping: {
        standard: {
          thcId,
        },
      },
    };

    const [totalVerifications, verifiedVerifications, inReviewVerifications, lastVerifiedAgg] = await Promise.all([
      this.deps.prisma.standardMappingVerification.count({ where }),
      this.deps.prisma.standardMappingVerification.count({
        where: { ...where, status: "VERIFIED" as VerificationStatus },
      }),
      this.deps.prisma.standardMappingVerification.count({
        where: { ...where, status: "IN_REVIEW" as VerificationStatus },
      }),
      this.deps.prisma.standardMappingVerification.aggregate({
        where: { ...where, status: "VERIFIED" as VerificationStatus },
        _max: { verifiedAt: true },
      }),
    ]);

    return toVerificationStats({
      totalVerifications,
      verifiedVerifications,
      inReviewVerifications,
      lastVerifiedAt: lastVerifiedAgg._max.verifiedAt ?? null,
    });
  }

  async assignManagerToTHC(adminUserId: string, thcId: string, assignedBy: string, isLead: boolean = false): Promise<THCManagerAssignment> {
    await this.requireAdminTCManager(assignedBy);
    const manager = await this.deps.prisma.adminUser.findUnique({
      where: { id: adminUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!manager) throw new THCManagerServiceError(404, "Admin user not found", "ADMIN_NOT_FOUND");
    if (!manager.isActive) throw new THCManagerServiceError(401, "Admin inactive", "ADMIN_INACTIVE");
    if (manager.role !== "TC_MANAGER") throw new THCManagerServiceError(403, "Manager must be TC_MANAGER", "ADMIN_ROLE_FORBIDDEN");

    await this.requireTHC(thcId);

    const existing = await this.deps.prisma.tHCManager.findFirst({
      where: { adminUserId, thcId },
      select: { id: true },
    });
    if (existing) throw new THCManagerServiceError(409, "Manager already assigned to THC", "ASSIGNMENT_EXISTS");

    return this.deps.prisma.$transaction(async (tx) => {
      if (isLead) {
        await tx.tHCManager.updateMany({ where: { thcId }, data: { isLead: false } });
      }

      const created = await tx.tHCManager.create({
        data: { adminUserId, thcId, assignedBy, isLead },
        select: { id: true, adminUserId: true, thcId: true, assignedAt: true, assignedBy: true, isLead: true },
      });

      await tx.auditLog.create({
        data: {
          action: "ADMIN_USER_UPDATE" as AuditAction,
          adminId: assignedBy,
          details: { kind: "THC_MANAGER_ASSIGN", assignedBy, adminUserId, thcId, isLead, assignmentId: created.id },
        },
      });

      return created;
    });
  }

  async removeManagerFromTHC(adminUserId: string, thcId: string, removedBy: string): Promise<void> {
    await this.requireAdminTCManager(removedBy);
    await this.requireAdminTCManager(adminUserId);

    const assignment = await this.deps.prisma.tHCManager.findFirst({
      where: { adminUserId, thcId },
      select: { id: true, isLead: true },
    });
    if (!assignment) throw new THCManagerServiceError(404, "Assignment not found", "ASSIGNMENT_NOT_FOUND");

    await this.deps.prisma.$transaction(async (tx) => {
      await tx.tHCManager.delete({ where: { id: assignment.id } });

      if (assignment.isLead) {
        // Ensure at least one lead remains if there are other managers.
        const remainingCount = await tx.tHCManager.count({ where: { thcId } });
        if (remainingCount > 0) {
          const newLead = await tx.tHCManager.findFirst({
            where: { thcId },
            orderBy: { assignedAt: "asc" },
            select: { id: true },
          });
          if (newLead) {
            await tx.tHCManager.updateMany({ where: { thcId }, data: { isLead: false } });
            await tx.tHCManager.update({ where: { id: newLead.id }, data: { isLead: true } });
          }
        }
      }

      await tx.auditLog.create({
        data: {
          action: "ADMIN_USER_UPDATE" as AuditAction,
          adminId: removedBy,
          details: { kind: "THC_MANAGER_REMOVE", removedBy, adminUserId, thcId, wasLead: assignment.isLead },
        },
      });
    });
  }

  async getTHCManagers(thcId: string): Promise<THCManagersResult> {
    await this.requireTHC(thcId);

    const managers = await this.deps.prisma.tHCManager.findMany({
      where: { thcId },
      orderBy: [{ isLead: "desc" }, { assignedAt: "asc" }],
      select: {
        id: true,
        adminUserId: true,
        assignedAt: true,
        isLead: true,
        adminUser: {
          select: { id: true, email: true, firstName: true, lastName: true, contactPhone: true },
        },
      },
    });

    const statsByAdminId = new Map<string, THCManagerVerificationStats>();
    await Promise.all(
      managers.map(async (m) => {
        const stats = await this.getVerificationStats(thcId, m.adminUserId);
        statsByAdminId.set(m.adminUserId, stats);
      }),
    );

    return {
      thcId,
      managers: managers.map((m) => {
        const admin = m.adminUser;
        const name = buildAdminDisplayName({ firstName: admin.firstName, lastName: admin.lastName });
        return {
          id: admin.id,
          name,
          email: admin.email,
          contact: admin.contactPhone,
          isLead: m.isLead,
          assignedAt: m.assignedAt,
          verificationStats: statsByAdminId.get(m.adminUserId) ?? {
            totalVerifications: 0,
            verifiedVerifications: 0,
            inReviewVerifications: 0,
            lastVerifiedAt: null,
          },
        };
      }),
    };
  }

  async getManagerTHCs(adminUserId: string): Promise<ManagerTHCsResult> {
    assertId(adminUserId, "ADMIN_ID_MISSING");

    const assignments = await this.deps.prisma.tHCManager.findMany({
      where: { adminUserId },
      orderBy: [{ isLead: "desc" }, { assignedAt: "asc" }],
      select: {
        id: true,
        thcId: true,
        assignedAt: true,
        isLead: true,
        thc: { select: { id: true, code: true, name: true, color: true } },
      },
    });

    const statsByTHCId = new Map<string, THCManagerVerificationStats>();
    await Promise.all(
      assignments.map(async (a) => {
        const stats = await this.getVerificationStats(a.thcId, adminUserId);
        statsByTHCId.set(a.thcId, stats);
      }),
    );

    return {
      adminUserId,
      thcs: assignments.map((a) => ({
        ...a.thc,
        isLead: a.isLead,
        assignedAt: a.assignedAt,
        verificationStats: statsByTHCId.get(a.thcId) ?? {
          totalVerifications: 0,
          verifiedVerifications: 0,
          inReviewVerifications: 0,
          lastVerifiedAt: null,
        },
      })),
    };
  }

  async updateLeadStatus(adminUserId: string, thcId: string, isLead: boolean, updatedBy: string): Promise<void> {
    await this.requireAdminTCManager(updatedBy);
    await this.requireAdminTCManager(adminUserId);

    const assignment = await this.deps.prisma.tHCManager.findFirst({
      where: { adminUserId, thcId },
      select: { id: true, isLead: true },
    });
    if (!assignment) throw new THCManagerServiceError(404, "Assignment not found", "ASSIGNMENT_NOT_FOUND");

    await this.deps.prisma.$transaction(async (tx) => {
      if (isLead) {
        await tx.tHCManager.updateMany({ where: { thcId }, data: { isLead: false } });
        await tx.tHCManager.update({ where: { id: assignment.id }, data: { isLead: true } });
      } else {
        if (assignment.isLead) {
          const leads = await tx.tHCManager.count({ where: { thcId, isLead: true } });
          if (leads <= 1) {
            throw new THCManagerServiceError(400, "At least one lead is required per THC", "LEAD_REQUIRED");
          }
        }
        await tx.tHCManager.update({ where: { id: assignment.id }, data: { isLead: false } });
      }

      await tx.auditLog.create({
        data: {
          action: "ADMIN_USER_UPDATE" as AuditAction,
          adminId: updatedBy,
          details: { kind: "THC_LEAD_UPDATE", updatedBy, adminUserId, thcId, isLead },
        },
      });
    });
  }

  async getUnassignedManagers(): Promise<Array<{ id: string; email: string; name: string; contact: string | null }>> {
    const admins = await this.deps.prisma.adminUser.findMany({
      where: {
        role: "TC_MANAGER",
        isActive: true,
        managedTHCs: { none: {} },
      },
      select: { id: true, email: true, firstName: true, lastName: true, contactPhone: true },
    });

    return admins.map((a) => ({
      id: a.id,
      email: a.email,
      name: buildAdminDisplayName(a),
      contact: a.contactPhone,
    }));
  }
}

