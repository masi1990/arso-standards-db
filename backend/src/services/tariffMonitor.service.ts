import nodemailer from "nodemailer";
import { AuditAction, type PrismaClient, type TariffChangeLog } from "@prisma/client";
import fs from "node:fs/promises";
import path from "node:path";

type ServiceDeps = {
  prisma: PrismaClient;
};

type TariffSourceLine = {
  hsCode: string;
  heading?: string | null;
  description?: string | null;
  baseRate?: string | number | null;
  unit?: string | null;
  isActive?: boolean | null;
  effectiveFrom?: string | Date | null;
  effectiveTo?: string | Date | null;
  yearlyRates?: unknown;
};

type TariffChangeSummary = {
  createdChangeLogs: Array<{
    id: string;
    hsCode: string;
    changeType: string;
  }>;
  totalTariffLinesUpserted: number;
  affectedStandardCount: number;
};

type AffectedStandard = {
  mappingId: string;
  standardId: string;
  standard: {
    arsNumber: string;
    titleEn: string;
    year: number;
    thcId: string;
    tcId: string | null;
  };
  currentVerification: {
    isVerified: boolean;
    verificationStatus: "IN_REVIEW" | "VERIFIED";
    verifiedAt: Date | null;
    verifiedById: string | null;
  };
};

type ReminderTask = {
  taskId: string;
  managerId: string;
  thcId: string;
  changeLogId: string;
  affectedMappingIds: string[];
  dueAt: Date;
};

class TariffMonitorServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "TariffMonitorServiceError";
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new TariffMonitorServiceError(500, `Missing required environment variable: ${name}`, "CONFIG_MISSING", { name });
  return v;
}

function normalizeDate(d: unknown): Date | null {
  if (d == null) return null;
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? null : d;
  const s = String(d).trim();
  if (!s) return null;
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function normalizeHsCode(hsCode: string): string {
  const v = String(hsCode ?? "").trim();
  if (!v) throw new TariffMonitorServiceError(400, "Missing hsCode", "HSCODE_MISSING");
  return v;
}

function stableStringify(value: unknown): string {
  const seen = new WeakSet<object>();

  const walk = (v: unknown): unknown => {
    if (v == null) return v;
    const t = typeof v;
    if (t === "string" || t === "number" || t === "boolean") return v;
    if (t === "bigint") return String(v);
    if (t === "symbol") return String(v);
    if (v instanceof Date) return v.toISOString();
    if (v instanceof Error) return { name: v.name, message: v.message };
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (t === "object") {
      const obj = v as Record<string, unknown>;
      if (seen.has(obj as any)) return "[Circular]";
      seen.add(obj as any);
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(obj).sort()) out[k] = walk(obj[k]);
      return out;
    }
    return String(v);
  };

  return JSON.stringify(walk(value));
}

function normalizeYearlyRates(value: unknown): Array<{ year: number; rate: unknown }> {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value
      .map((x, idx) => ({ year: idx, rate: x }))
      .filter((r) => Number.isFinite(r.year))
      .sort((a, b) => a.year - b.year);
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .map(([k, v]) => ({ year: Number(k), rate: v }))
    .filter((x) => Number.isFinite(x.year))
    .sort((a, b) => a.year - b.year);

  return entries;
}

function changedRate(source: unknown, current: unknown): boolean {
  const a = normalizeYearlyRates(source);
  const b = normalizeYearlyRates(current);
  return stableStringify(a) !== stableStringify(b);
}

function arraysEqualStable(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

function buildTariffSourceArray(payload: unknown): TariffSourceLine[] {
  if (Array.isArray(payload)) return payload as TariffSourceLine[];
  if (payload && typeof payload === "object") {
    const p = payload as Record<string, unknown>;
    const candidate = (p.tariffs ?? p.data ?? p.lines) as unknown;
    if (Array.isArray(candidate)) return candidate as TariffSourceLine[];
  }
  throw new TariffMonitorServiceError(500, "Invalid tariff source JSON shape", "TARIFF_SOURCE_INVALID_SHAPE");
}

async function fetchTariffSourceData(): Promise<TariffSourceLine[]> {
  const url = (process.env.TARIFF_SOURCE_URL ?? "").trim();
  const filePath = (process.env.TARIFF_SOURCE_JSON_PATH ?? "").trim();

  if (url) {
    const res = await fetch(url);
    if (!res.ok) {
      throw new TariffMonitorServiceError(502, `Failed to fetch tariff source: ${res.status}`, "TARIFF_SOURCE_FETCH_FAILED", {
        url,
        status: res.status,
      });
    }
    const json = (await res.json()) as unknown;
    return buildTariffSourceArray(json);
  }

  if (filePath) {
    const resolved = path.isAbsolute(filePath) ? filePath : path.resolve(process.cwd(), filePath);
    const content = await fs.readFile(resolved, "utf8");
    const json = JSON.parse(content) as unknown;
    return buildTariffSourceArray(json);
  }

  throw new TariffMonitorServiceError(
    500,
    "Missing tariff source configuration (set TARIFF_SOURCE_URL or TARIFF_SOURCE_JSON_PATH)",
    "TARIFF_SOURCE_NOT_CONFIGURED",
  );
}

function getSmtpConfig() {
  const host = requiredEnv("SMTP_HOST");
  const port = Number(process.env.SMTP_PORT ?? 587);
  if (!Number.isFinite(port) || port <= 0) throw new TariffMonitorServiceError(500, "Invalid SMTP_PORT", "SMTP_CONFIG_INVALID");
  const secure = (process.env.SMTP_SECURE ?? "false").toLowerCase() === "true";
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = (process.env.NOTIFY_FROM ?? process.env.SMTP_FROM ?? "").trim();
  if (!from) throw new TariffMonitorServiceError(500, "Missing NOTIFY_FROM/SMTP_FROM", "SMTP_FROM_MISSING");
  return { host, port, secure, user, pass, from };
}

async function sendEmail(to: string, subject: string, bodyText: string, bodyHtml: string) {
  const { host, port, secure, user, pass, from } = getSmtpConfig();

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user && pass ? { user, pass } : undefined,
  });

  const info = await transporter.sendMail({
    from,
    to,
    subject,
    text: bodyText,
    html: bodyHtml,
    headers: { "X-ARSO-Email-Type": "tariff_monitor_digest" },
  });

  return { messageId: (info as any).messageId ?? "" };
}

function buildDigestHtml(opts: { title: string; changesHtml: string; standardsHtml: string; ctaHref?: string }) {
  const cta = opts.ctaHref
    ? `<p style="margin:14px 0 0;"><a href="${opts.ctaHref}" style="display:inline-block;background:#0EA5E9;color:#fff;padding:10px 14px;border-radius:8px;text-decoration:none;font-weight:700;">Review and verify mappings</a></p>`
    : `<p style="margin:14px 0 0;">Please review and verify mappings for the affected standards in the admin dashboard.</p>`;

  return `
  <div style="font-family: Arial, sans-serif; line-height:1.4; color:#0f172a;">
    <h2 style="margin:0 0 10px;">${opts.title}</h2>
    <div style="margin: 12px 0;">
      <strong>Tariff changes</strong>
      <div>${opts.changesHtml}</div>
    </div>
    <div style="margin: 12px 0;">
      <strong>Affected standards</strong>
      <div>${opts.standardsHtml}</div>
    </div>
    ${cta}
    <div style="margin-top:16px;color:#475569;font-size:13px;">This email was generated automatically. Please do not reply.</div>
  </div>
  `;
}

export class TariffMonitorService {
  constructor(private readonly deps: ServiceDeps) {}

  /**
   * Job body: intended to be run daily at 02:00 (cron schedule outside this service).
   */
  async checkForTariffChanges(): Promise<TariffChangeSummary> {
    const now = new Date();

    const [currentLines, sourceLines] = await Promise.all([this.deps.prisma.tariffLine.findMany(), fetchTariffSourceData()]);

    const currentByHs = new Map<string, (typeof currentLines)[number]>();
    for (const tl of currentLines) currentByHs.set(tl.hsCode, tl);

    const sourceByHs = new Map<string, TariffSourceLine>();
    for (const sl of sourceLines) sourceByHs.set(normalizeHsCode(sl.hsCode), sl);

    const createdChangeLogs: TariffChangeSummary["createdChangeLogs"] = [];
    const changesByHs = new Map<
      string,
      Array<{
        changeType: string;
        oldData: unknown;
        newData: unknown;
        effectiveFrom: Date;
        effectiveTo: Date | null;
      }>
    >();

    const upsertByHs = new Map<string, TariffSourceLine>();
    let totalTariffLinesUpserted = 0;

    const sourceHsCodes = [...sourceByHs.keys()];
    for (const hsCode of sourceHsCodes) {
      const sl = sourceByHs.get(hsCode)!;
      const current = currentByHs.get(hsCode) ?? null;

      const sourceDescription = sl.description ?? null;
      const currentDescription = current?.description ?? null;

      const sourceRates = sl.yearlyRates ?? null;
      const currentRates = current?.yearlyRates ?? null;

      const sourceIsActive = typeof sl.isActive === "boolean" ? sl.isActive : true;
      const currentIsActive = current?.isActive ?? false;

      const effectiveFrom = normalizeDate(sl.effectiveFrom) ?? now;
      const effectiveTo = normalizeDate(sl.effectiveTo);
      const isDeprecated = (!sourceIsActive && effectiveTo) || (!sourceIsActive && effectiveTo == null) || (effectiveTo != null && effectiveTo.getTime() < now.getTime());

      if (!current) {
        upsertByHs.set(hsCode, sl);
        totalTariffLinesUpserted++;

        changesByHs.set(hsCode, [
          ...(changesByHs.get(hsCode) ?? []),
          {
            changeType: "NEW_HS" as const,
            oldData: null,
            newData: { ...sl, hsCode },
            effectiveFrom,
            effectiveTo: effectiveTo ?? null,
          },
        ]);
        continue;
      }

      const perHsChanges: Array<{
        changeType: string;
        oldData: unknown;
        newData: unknown;
        effectiveFrom: Date;
        effectiveTo: Date | null;
      }> = [];

      const isRateChanged = changedRate(sourceRates, currentRates);
      if (isRateChanged) {
        perHsChanges.push({
          changeType: "RATE_CHANGE",
          oldData: { yearlyRates: currentRates },
          newData: { yearlyRates: sourceRates },
          effectiveFrom,
          effectiveTo: null,
        });
      }

      const isDescChanged = !arraysEqualStable(sourceDescription, currentDescription);
      if (isDescChanged) {
        perHsChanges.push({
          changeType: "DESCRIPTION_UPDATE",
          oldData: { description: currentDescription },
          newData: { description: sourceDescription },
          effectiveFrom,
          effectiveTo: null,
        });
      }

      if (isDeprecated && currentIsActive) {
        perHsChanges.push({
          changeType: "DEPRECATED",
          oldData: { isActive: currentIsActive },
          newData: { isActive: sourceIsActive, effectiveTo: effectiveTo ?? null },
          effectiveFrom,
          effectiveTo: effectiveTo ?? now,
        });
      }

      if (perHsChanges.length > 0) {
        upsertByHs.set(hsCode, sl);
        totalTariffLinesUpserted++;
        changesByHs.set(hsCode, [...(changesByHs.get(hsCode) ?? []), ...perHsChanges]);
      }
    }

    if (changesByHs.size === 0) {
      return { createdChangeLogs: [], totalTariffLinesUpserted: 0, affectedStandardCount: 0 };
    }

    // Write tariff lines + change logs in a single transaction.
    const created = await this.deps.prisma.$transaction(async (tx) => {
      const changeLogRows: TariffChangeLog[] = [];

      for (const [hsCode, sl] of upsertByHs.entries()) {
        const prev = currentByHs.get(hsCode);
        const isNew = !prev;

        const nextIsActive = typeof sl.isActive === "boolean" ? sl.isActive : prev?.isActive ?? true;
        const nextHeading = sl.heading ?? prev?.heading ?? null;
        const nextDescription = sl.description ?? prev?.description ?? null;
        const nextBaseRate = sl.baseRate ?? (prev?.baseRate as any) ?? null;
        const nextUnit = sl.unit ?? prev?.unit ?? null;
        const nextEffectiveFrom = normalizeDate(sl.effectiveFrom) ?? prev?.effectiveFrom ?? now;
        const nextYearlyRates = sl.yearlyRates ?? prev?.yearlyRates ?? null;

        if (isNew) {
          await tx.tariffLine.create({
            data: {
              hsCode,
              heading: nextHeading,
              description: nextDescription,
              baseRate: nextBaseRate as any,
              unit: nextUnit,
              effectiveFrom: nextEffectiveFrom,
              yearlyRates: nextYearlyRates as any,
              isActive: nextIsActive,
            },
          });
        } else {
          await tx.tariffLine.update({
            where: { hsCode },
            data: {
              heading: nextHeading,
              description: nextDescription,
              baseRate: nextBaseRate as any,
              unit: nextUnit,
              effectiveFrom: nextEffectiveFrom,
              yearlyRates: nextYearlyRates as any,
              isActive: nextIsActive,
            },
          });
        }

        const changes = changesByHs.get(hsCode) ?? [];
        for (const c of changes) {
          const row = await tx.tariffChangeLog.create({
            data: {
              hsCode,
              changeType: c.changeType,
              oldData: c.oldData as any,
              newData: c.newData as any,
              effectiveFrom: c.effectiveFrom,
              effectiveTo: c.effectiveTo,
            },
          });
          changeLogRows.push(row);
        }
      }

      return changeLogRows;
    });

    for (const row of created) {
      createdChangeLogs.push({ id: row.id, hsCode: row.hsCode, changeType: row.changeType });
    }

    // Update mappings back into review + send notifications.
    let affectedStandardCount = 0;
    for (const row of created) {
      const tasks = await this.createVerificationTasksForTariffChange(row.id);
      affectedStandardCount += tasks.reduce((acc, t) => acc + t.affectedMappingIds.length, 0);
      await this.notifyManagersOfTariffChanges(row.id).catch(() => {});
    }

    return { createdChangeLogs, totalTariffLinesUpserted, affectedStandardCount };
  }

  async getAffectedStandards(hsCode: string): Promise<AffectedStandard[]> {
    const normalizedHsCode = normalizeHsCode(hsCode);
    const mappings = await this.deps.prisma.standardHSMapping.findMany({
      where: { hsCode: normalizedHsCode, validTo: null },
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
      orderBy: { createdAt: "asc" },
    });

    return mappings.map((m) => ({
      mappingId: m.id,
      standardId: m.standardId,
      standard: {
        arsNumber: m.standard.arsNumber,
        titleEn: m.standard.titleEn,
        year: m.standard.year,
        thcId: m.standard.thcId,
        tcId: m.standard.tcId,
      },
      currentVerification: {
        isVerified: m.isVerified,
        verificationStatus: m.verificationStatus,
        verifiedAt: m.verifiedAt,
        verifiedById: m.verifiedById ?? null,
      },
    }));
  }

  async notifyManagersOfTariffChanges(changeLogId: string): Promise<void> {
    const normalizedId = normalizeId(changeLogId);
    const log = await this.deps.prisma.tariffChangeLog.findUnique({
      where: { id: normalizedId },
      select: { id: true, hsCode: true, changeType: true, effectiveFrom: true, effectiveTo: true, notifiedManagers: true },
    });
    if (!log) throw new TariffMonitorServiceError(404, "TariffChangeLog not found", "CHANGE_LOG_NOT_FOUND");
    if (log.notifiedManagers) return;

    const affected = await this.getAffectedStandards(log.hsCode);

    // Group affected standards by THC for email digests.
    const byTHC = new Map<string, AffectedStandard[]>();
    for (const a of affected) {
      const bucket = byTHC.get(a.standard.thcId) ?? [];
      bucket.push(a);
      byTHC.set(a.standard.thcId, bucket);
    }

    const changeHtml = `<ul style="margin:8px 0 0; padding-left:18px;">
      <li>Type: <strong>${log.changeType}</strong></li>
      <li>HS code: <strong>${log.hsCode}</strong></li>
      <li>Effective from: <strong>${log.effectiveFrom.toISOString()}</strong></li>
      <li>Effective to: <strong>${log.effectiveTo ? log.effectiveTo.toISOString() : "—"}</strong></li>
    </ul>`;

    // If nothing is mapped to this HS code, we still mark as notified to avoid repeating.
    for (const [thcId, standards] of byTHC.entries()) {
      const managers = await this.deps.prisma.tHCManager.findMany({
        where: { thcId },
        select: {
          adminUserId: true,
          isLead: true,
          adminUser: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      });

      const managerEmails = managers.map((m) => m.adminUser.email).filter(Boolean);
      if (managerEmails.length === 0) continue;

      const standardsHtml = `<ul style="margin:8px 0 0; padding-left:18px;">
        ${standards
          .map(
            (s) =>
              `<li><strong>${s.standard.arsNumber}</strong> (${s.standard.year}) — ${s.standard.titleEn}</li>`,
          )
          .join("")}
      </ul>`;

      const subject = `Tariff update: HS ${log.hsCode} (${log.changeType})`;
      const title = `Tariff change requires mapping review (HS ${log.hsCode})`;
      const bodyHtml = buildDigestHtml({ title, changesHtml: changeHtml, standardsHtml });
      const bodyText = `Tariff update (HS ${log.hsCode}). Type=${log.changeType}. Affected standards: ${standards
        .map((s) => `${s.standard.arsNumber} (${s.standard.year})`)
        .join(", ")}. Please review and verify mappings in the admin dashboard.`;

      // Send individually to keep audit clarity.
      for (const email of managerEmails) {
        await sendEmail(email, subject, bodyText, bodyHtml).catch(() => {});
      }
    }

    await this.deps.prisma.auditLog.create({
      data: {
        action: "MAPPING_UPDATE" as AuditAction,
        adminId: null,
        details: {
          kind: "TARIFF_CHANGE_NOTIFICATION",
          changeLogId: log.id,
          hsCode: log.hsCode,
          notifiedManagers: true,
          affectedStandardCount: affected.length,
        },
      },
    });

    await this.deps.prisma.tariffChangeLog.update({
      where: { id: normalizedId },
      data: { notifiedManagers: true },
    });
  }

  async createVerificationTasksForTariffChange(changeLogId: string): Promise<ReminderTask[]> {
    const normalizedId = normalizeId(changeLogId);
    const log = await this.deps.prisma.tariffChangeLog.findUnique({
      where: { id: normalizedId },
      select: { id: true, hsCode: true },
    });
    if (!log) throw new TariffMonitorServiceError(404, "TariffChangeLog not found", "CHANGE_LOG_NOT_FOUND");

    const affected = await this.getAffectedStandards(log.hsCode);
    if (affected.length === 0) return [];

    const affectedMappingIds = affected.map((a) => a.mappingId);
    const now = new Date();
    const dueAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    // Reset mappings back into review.
    await this.deps.prisma.standardHSMapping.updateMany({
      where: { id: { in: affectedMappingIds } },
      data: {
        verificationStatus: "IN_REVIEW",
        isVerified: false,
        verifiedAt: null,
        verifiedById: null,
      },
    });

    const affectedTHCs = [...new Set(affected.map((a) => a.standard.thcId))];
    const managersByTHC = new Map<string, Array<{ managerId: string; email: string | null }>>();
    for (const thcId of affectedTHCs) {
      const managers = await this.deps.prisma.tHCManager.findMany({
        where: { thcId },
        select: { adminUserId: true, adminUser: { select: { email: true } } },
      });
      managersByTHC.set(
        thcId,
        managers.map((m) => ({ managerId: m.adminUserId, email: m.adminUser.email })),
      );
    }

    const tasks: ReminderTask[] = [];
    for (const thcId of affectedTHCs) {
      const managers = managersByTHC.get(thcId) ?? [];
      const mappingsForTHC = affected.filter((a) => a.standard.thcId === thcId).map((a) => a.mappingId);
      for (const m of managers) {
        const taskId = `${log.id}:${m.managerId}:${thcId}:${mappingsForTHC.length}`;
        tasks.push({ taskId, managerId: m.managerId, thcId, changeLogId: log.id, affectedMappingIds: mappingsForTHC, dueAt });
        await this.deps.prisma.auditLog.create({
          data: {
            action: "MAPPING_UPDATE" as AuditAction,
            adminId: m.managerId,
            details: {
              kind: "TARIFF_CHANGE_VERIFICATION_TASK",
              changeLogId: log.id,
              thcId,
              managerId: m.managerId,
              affectedMappingIds: mappingsForTHC,
              dueAt: dueAt.toISOString(),
            },
          },
        });
      }
    }

    await this.deps.prisma.auditLog.create({
      data: {
        action: "MAPPING_UPDATE" as AuditAction,
        adminId: null,
        details: {
          kind: "TARIFF_CHANGE_VERIFICATION_RESET",
          changeLogId: log.id,
          hsCode: log.hsCode,
          affectedStandardCount: affected.length,
          mappingCount: affectedMappingIds.length,
          dueAt: dueAt.toISOString(),
        },
      },
    });

    return tasks;
  }
}

function normalizeId(id: string): string {
  return String(id ?? "").trim();
}

/**
 * Simple in-process scheduler: runs `service.checkForTariffChanges()` daily at 02:00 local server time.
 * Call it once during app startup (single-instance deployments recommended).
 */
export function startDailyTariffMonitorCron(service: TariffMonitorService): () => void {
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;

  const scheduleNext = () => {
    if (stopped) return;

    const now = new Date();
    const next = new Date(now);
    next.setHours(2, 0, 0, 0);
    if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
    const delay = next.getTime() - now.getTime();

    timer = setTimeout(async () => {
      try {
        await service.checkForTariffChanges();
      } catch {
        // Best-effort: do not crash the process due to monitoring errors.
      } finally {
        scheduleNext();
      }
    }, delay);
  };

  scheduleNext();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

