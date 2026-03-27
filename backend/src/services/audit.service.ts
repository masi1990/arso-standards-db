import { AuditAction, type Prisma, type PrismaClient } from "@prisma/client";

export type AuditLogParams = {
  action: AuditAction;
  userId?: string;
  adminId?: string;
  sessionId?: string;
  details: unknown;
  ipAddress: string;
  userAgent?: string;
  responseTime?: number;
  result?: string;
  errorMessage?: string;
};

export type AuditChangeParams = {
  action: AuditAction;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  userId?: string;
  ipAddress: string;
};

export type AuditTrailFilters = {
  userId?: string;
  action?: AuditAction;
  startDate?: Date;
  endDate?: Date;
  limit?: number;
};

export type ExportFormat = "csv" | "json";
export type ExportDateRange = { start: Date; end: Date };

export type ExportResult = {
  filename: string;
  contentType: string;
  body: string;
};

type ServiceDeps = {
  prisma: PrismaClient;
};

function clampInt(n: number, min: number, max: number) {
  const x = Math.floor(n);
  if (!Number.isFinite(x)) return min;
  return Math.min(max, Math.max(min, x));
}

function safeJsonValue(value: unknown, opts?: { maxDepth?: number; maxString?: number; maxKeys?: number }): unknown {
  const maxDepth = opts?.maxDepth ?? 6;
  const maxString = opts?.maxString ?? 10_000;
  const maxKeys = opts?.maxKeys ?? 200;

  const seen = new WeakSet<object>();

  const walk = (v: unknown, depth: number): unknown => {
    if (depth > maxDepth) return "[Truncated: maxDepth]";
    if (v == null) return v;
    const t = typeof v;
    if (t === "string") return (v as string).length > maxString ? `${(v as string).slice(0, maxString)}…[truncated]` : v;
    if (t === "number" || t === "boolean") return v;
    if (t === "bigint") return String(v);
    if (t === "symbol") return String(v);
    if (t === "function") return "[Function]";
    if (v instanceof Date) return v.toISOString();
    if (v instanceof Error) {
      return {
        name: v.name,
        message: v.message,
        stack: (v.stack ?? "").slice(0, maxString),
      };
    }
    if (Array.isArray(v)) return v.slice(0, maxKeys).map((x) => walk(x, depth + 1));
    if (t === "object") {
      const obj = v as Record<string, unknown>;
      if (seen.has(obj as any)) return "[Circular]";
      seen.add(obj as any);
      const keys = Object.keys(obj).slice(0, maxKeys);
      const out: Record<string, unknown> = {};
      for (const k of keys) out[k] = walk(obj[k], depth + 1);
      if (Object.keys(obj).length > keys.length) out.__truncatedKeys = Object.keys(obj).length - keys.length;
      return out;
    }
    return String(v);
  };

  return walk(value, 0);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== "object") return false;
  if (Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function shallowDiff(before: unknown, after: unknown, maxKeys = 50) {
  if (!isPlainObject(before) || !isPlainObject(after)) return null;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: Array<{ key: string; before: unknown; after: unknown }> = [];
  for (const key of keys) {
    if (changed.length >= maxKeys) break;
    const b = before[key];
    const a = after[key];
    if (JSON.stringify(b) !== JSON.stringify(a)) {
      changed.push({ key, before: safeJsonValue(b, { maxDepth: 2 }), after: safeJsonValue(a, { maxDepth: 2 }) });
    }
  }
  return { changedCount: changed.length, changed };
}

function toCsvRow(fields: string[]): string {
  // RFC4180-ish escaping
  return (
    fields
      .map((f) => {
        const s = f ?? "";
        if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
      })
      .join(",") + "\r\n"
  );
}

function dateTag(d: Date) {
  const iso = d.toISOString();
  return iso.slice(0, 10);
}

export function createAuditService(deps: ServiceDeps) {
  const { prisma } = deps;

  async function log(params: AuditLogParams): Promise<void> {
    // Best-effort: audit logging must never break the caller.
    try {
      const details = safeJsonValue({
        ...((isPlainObject(params.details) ? params.details : { payload: params.details }) as any),
        responseTime: params.responseTime,
        result: params.result,
        errorMessage: params.errorMessage,
      });

      await prisma.auditLog.create({
        data: {
          action: params.action,
          userId: params.userId ?? null,
          adminId: params.adminId ?? null,
          sessionTokenId: params.sessionId ?? null,
          details: details as Prisma.InputJsonValue,
          ipAddress: params.ipAddress ?? null,
          userAgent: params.userAgent ?? null,
        },
        select: { id: true },
      });
    } catch (e) {
      if (process.env.NODE_ENV !== "production") {
        // eslint-disable-next-line no-console
        console.warn("[audit] log failed:", e);
      }
    }
  }

  async function logChange(params: AuditChangeParams): Promise<void> {
    const diff = shallowDiff(params.before, params.after);
    return log({
      action: params.action,
      userId: params.userId,
      details: safeJsonValue({
        kind: "change",
        entityType: params.entityType,
        entityId: params.entityId,
        before: safeJsonValue(params.before),
        after: safeJsonValue(params.after),
        diff,
      }),
      ipAddress: params.ipAddress,
      result: diff ? `changed:${diff.changedCount}` : "changed",
    });
  }

  async function getAuditTrail(filters: AuditTrailFilters) {
    const limit = clampInt(filters.limit ?? 200, 1, 1000);

    const where: Prisma.AuditLogWhereInput = {
      ...(filters.userId ? { userId: filters.userId } : {}),
      ...(filters.action ? { action: filters.action } : {}),
      ...(filters.startDate || filters.endDate
        ? {
            timestamp: {
              ...(filters.startDate ? { gte: filters.startDate } : {}),
              ...(filters.endDate ? { lte: filters.endDate } : {}),
            },
          }
        : {}),
    };

    try {
      // Performance: only select columns we actually need; rely on indexes (action,timestamp) and (userId,timestamp).
      const rows = await prisma.auditLog.findMany({
        where,
        orderBy: { timestamp: "desc" },
        take: limit,
        select: {
          id: true,
          action: true,
          userId: true,
          adminId: true,
          sessionTokenId: true,
          ipAddress: true,
          userAgent: true,
          timestamp: true,
          details: true,
        },
      });
      return rows;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to query audit logs";
      const err = new Error(msg);
      (err as any).cause = e;
      throw err;
    }
  }

  async function exportAuditLogs(format: ExportFormat, dateRange: ExportDateRange): Promise<ExportResult> {
    const start = dateRange.start;
    const end = dateRange.end;
    if (!(start instanceof Date) || Number.isNaN(start.getTime())) throw new Error("Invalid export start date");
    if (!(end instanceof Date) || Number.isNaN(end.getTime())) throw new Error("Invalid export end date");
    if (end < start) throw new Error("Invalid export dateRange (end < start)");

    const baseWhere: Prisma.AuditLogWhereInput = {
      timestamp: { gte: start, lte: end },
    };

    const filename = `audit-logs_${dateTag(start)}_to_${dateTag(end)}.${format}`;
    const contentType = format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8";

    const pageSize = 5_000;
    let cursorId: string | null = null;
    const chunks: string[] = [];

    try {
      if (format === "json") chunks.push("[\n");
      else {
        chunks.push(
          toCsvRow([
            "id",
            "timestamp",
            "action",
            "userId",
            "adminId",
            "sessionTokenId",
            "ipAddress",
            "userAgent",
            "details",
          ]),
        );
      }

      let first = true;
      while (true) {
        const page: Array<{
          id: string;
          timestamp: Date;
          action: AuditAction;
          userId: string | null;
          adminId: string | null;
          sessionTokenId: string | null;
          ipAddress: string | null;
          userAgent: string | null;
          details: Prisma.JsonValue | null;
        }> = await prisma.auditLog.findMany({
          where: baseWhere,
          orderBy: [{ timestamp: "asc" }, { id: "asc" }],
          take: pageSize,
          ...(cursorId
            ? {
                cursor: { id: cursorId },
                skip: 1,
              }
            : {}),
          select: {
            id: true,
            timestamp: true,
            action: true,
            userId: true,
            adminId: true,
            sessionTokenId: true,
            ipAddress: true,
            userAgent: true,
            details: true,
          },
        });

        if (page.length === 0) break;

        for (const r of page) {
          if (format === "json") {
            const payload = {
              ...r,
              timestamp: r.timestamp.toISOString(),
            };
            const line = JSON.stringify(payload);
            if (!first) chunks.push(",\n");
            chunks.push(line);
            first = false;
          } else {
            const details = r.details != null ? JSON.stringify(r.details) : "";
            chunks.push(
              toCsvRow([
                r.id,
                r.timestamp.toISOString(),
                r.action,
                r.userId ?? "",
                r.adminId ?? "",
                r.sessionTokenId ?? "",
                r.ipAddress ?? "",
                r.userAgent ?? "",
                details,
              ]),
            );
          }
        }

        cursorId = page[page.length - 1]!.id;
        if (page.length < pageSize) break;
      }

      if (format === "json") chunks.push("\n]\n");

      return { filename, contentType, body: chunks.join("") };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to export audit logs";
      const err = new Error(msg);
      (err as any).cause = e;
      throw err;
    }
  }

  async function cleanupOldLogs(retentionDays: number) {
    const days = clampInt(retentionDays, 1, 3650);
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    try {
      const res = await prisma.auditLog.deleteMany({
        where: { timestamp: { lt: cutoff } },
      });
      return { deletedCount: res.count, cutoff };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to cleanup audit logs";
      const err = new Error(msg);
      (err as any).cause = e;
      throw err;
    }
  }

  return {
    log,
    logChange,
    getAuditTrail,
    exportAuditLogs,
    cleanupOldLogs,
  };
}

