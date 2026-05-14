import type { Request, Response } from "express";
import type { Prisma, PrismaClient, StandardCategory, StandardStatus } from "@prisma/client";

import type { MemoryKv } from "../lib/memoryKv.js";

type ControllerDeps = {
  prisma: PrismaClient;
  kv: MemoryKv;
};

type DashboardQuery = {
  thc?: string | string[];
  tcId?: string | string[];
  category?: string | string[];
  status?: string | string[];
  search?: string;
  hsHeading?: string | string[];
  /** When `1` / `true`, skip reading the KV response cache (still writes after compute). */
  _refresh?: string;
};

type PopularSearch = { term: string; count: number };

class ControllerError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ControllerError";
  }
}

function asStringArray(v: unknown): string[] {
  if (v == null) return [];
  if (Array.isArray(v)) return v.map(String).flatMap((s) => s.split(",")).map((s) => s.trim()).filter(Boolean);
  return String(v)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function asOptionalString(v: unknown): string | undefined {
  if (v == null) return undefined;
  const s = String(v).trim();
  return s.length ? s : undefined;
}

function isStandardCategory(v: string): v is StandardCategory {
  return (
    v === "Products_Goods" ||
    v === "Services" ||
    v === "Tests_Analysis_Sampling" ||
    v === "Codes_Glossaries_Units"
  );
}

function isStandardStatus(v: string): v is StandardStatus {
  return v === "APPROVED_PUBLISHED" || v === "UNDER_DEVELOPMENT";
}

function parseRefreshBypass(v: unknown): boolean {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes";
}

function getClientIp(req: Request): string | undefined {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length > 0) return xf.split(",")[0]?.trim();
  return req.socket.remoteAddress ?? undefined;
}

function stableJson(obj: unknown): string {
  // Simple deterministic stringify for cache keys.
  const seen = new WeakSet<object>();
  const sorter = (_k: string, v: any) => {
    if (v && typeof v === "object") {
      if (seen.has(v)) return undefined;
      seen.add(v);
      if (Array.isArray(v)) return v;
      return Object.keys(v)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          acc[key] = v[key];
          return acc;
        }, {});
    }
    return v;
  };
  return JSON.stringify(obj, sorter);
}

function toYearlyRatesArray(yearlyRates: unknown): Array<{ year: number; rate: unknown }> {
  if (!yearlyRates || typeof yearlyRates !== "object") return [];
  if (Array.isArray(yearlyRates)) {
    // Already structured; best-effort return.
    return yearlyRates.map((x, idx) => ({ year: idx, rate: x }));
  }
  const entries = Object.entries(yearlyRates as Record<string, unknown>)
    .map(([k, v]) => ({ year: Number(k), rate: v }))
    .filter((x) => Number.isFinite(x.year))
    .sort((a, b) => a.year - b.year);
  return entries;
}

export function createDashboardController(deps: ControllerDeps) {
  const { prisma, kv } = deps;

  async function readPopularSearchesRaw(): Promise<Array<{ value: string; score: number }>> {
    try {
      return await kv.zRangeWithScores("search:popular", 0, 9, { REV: true });
    } catch {
      return [];
    }
  }

  async function getDashboardData(req: Request<Record<string, never>, unknown, unknown, DashboardQuery>, res: Response) {
    const startedAt = process.hrtime.bigint();

    try {
      const query = req.query ?? {};

      const thc = asStringArray(query.thc);
      const tcId = asStringArray(query.tcId);
      const categoryRaw = asStringArray(query.category);
      const categories = categoryRaw.length ? categoryRaw : [];
      const statusRaw = asStringArray(query.status);
      const statuses = statusRaw.length ? statusRaw : [];
      const search = asOptionalString(query.search);
      const hsHeading = asStringArray(query.hsHeading);
      const bypassResponseCache = parseRefreshBypass(query._refresh);

      if (categories.some((c) => !isStandardCategory(c))) {
        throw new ControllerError(400, "Invalid category filter", "CATEGORY_INVALID", { categories });
      }
      if (statuses.some((s) => !isStandardStatus(s))) {
        throw new ControllerError(400, "Invalid status filter", "STATUS_INVALID", { statuses });
      }

      // Cache key
      const cacheKey = `dash:v3:${stableJson({
        thc,
        tcId,
        categories,
        statuses,
        search,
        hsHeading,
      })}`;

      const cached = bypassResponseCache ? null : await kv.get(cacheKey).catch(() => null);
      if (cached) {
        res.setHeader("X-Cache", "HIT");
        return res.json(JSON.parse(cached));
      }

      const where = buildFilters({ thc, tcId, categories, statuses, search, hsHeading });

      // Parallel queries
      const thcsPromise = prisma.tHC.findMany({
        orderBy: { code: "asc" },
        include: {
          _count: {
            select: { standards: true },
          },
        },
      });

      const dashboardTake = (() => {
        const raw = process.env.DASHBOARD_PAGE_SIZE;
        if (raw == null || String(raw).trim() === "") return undefined;
        const n = Math.floor(Number(raw));
        if (!Number.isFinite(n) || n <= 0) return undefined;
        return n;
      })();

      const standardsPromise = prisma.standard.findMany({
        where,
        orderBy: [{ year: "desc" }, { arsNumber: "asc" }],
        ...(dashboardTake != null ? { take: dashboardTake } : {}),
        include: {
          thc: true,
          tc: true,
          hsMappings: {
            where: { validTo: null },
            orderBy: [{ isPrimary: "desc" }, { validFrom: "desc" }],
            include: {
              tariffLine: {
                include: {
                  headingRef: true,
                },
              },
            },
          },
        },
      });

      const technicalCommitteesPromise = prisma.technicalCommittee.findMany({
        orderBy: { code: "asc" },
        include: {
          thc: true,
          _count: {
            select: { standards: true },
          },
        },
      });

      const popularSearchesPromise = readPopularSearchesRaw();

      const [thcs, standards, technicalCommittees, popularRaw] = await Promise.all([
        thcsPromise,
        standardsPromise,
        technicalCommitteesPromise,
        popularSearchesPromise,
      ]);

      const headingDigitsSet = new Set<string>();
      for (const s of standards) {
        for (const m of s.hsMappings) {
          const digitsFromHeadingDigits = m.tariffLine?.headingDigits?.replace(/\D/g, "").slice(0, 4) ?? "";
          const digitsFromHeading = m.tariffLine?.heading?.replace(/\D/g, "").slice(0, 4) ?? "";
          const digitsFromHsCode = m.hsCode.replace(/\D/g, "").slice(0, 4);
          const digits = digitsFromHeadingDigits || digitsFromHeading || digitsFromHsCode;
          if (digits.length === 4) headingDigitsSet.add(digits);
        }
      }

      const headingDescriptions = headingDigitsSet.size
        ? await prisma.tariffHeading.findMany({
            where: { digits: { in: [...headingDigitsSet] } },
            select: { digits: true, displayCode: true, description: true },
          })
        : [];
      const headingByDigits = new Map(headingDescriptions.map((h) => [h.digits, h]));

      const popularSearches = formatPopularSearches(
        // convert to the requested raw string[] shape: [term, count, term2, count2...]
        popularRaw.flatMap((x) => [x.value, String(x.score)]),
      );

      const payload = {
        filters: { thc, tcId, categories, statuses, search: search ?? null, hsHeading },
        thcs: thcs.map((t) => ({
          id: t.id,
          code: t.code,
          name: t.name,
          color: t.color,
            description: t.description,
          tcCode: t.tcCode,
          tcName: t.tcName,
          standardCount: t._count.standards,
        })),
        tcs: technicalCommittees.map((tc) => ({
          id: tc.id,
          code: tc.code,
          name: tc.name,
          description: tc.description,
          thcCode: tc.thc.code,
          thcName: tc.thc.name,
          thcColor: tc.thc.color,
          standardCount: tc._count.standards,
        })),
        standards: standards.map((s) => ({
          id: s.id,
          arsNumber: s.arsNumber,
          titleEn: s.titleEn,
          titleFr: s.titleFr,
          titleAr: s.titleAr,
          titlePt: s.titlePt,
          category: s.category,
          status: s.status,
          year: s.year,
          version: s.version,
          supersededById: s.supersededById,
          thc: {
            id: s.thc.id,
            code: s.thc.code,
            name: s.thc.name,
            color: s.thc.color,
          },
          tc: s.tc
            ? {
                id: s.tc.id,
                code: s.tc.code,
                name: s.tc.name,
                description: s.tc.description,
              }
            : null,
          hsMappings: s.hsMappings
            .map((m) => ({
              id: m.id,
              hsCode: m.hsCode,
              isPrimary: m.isPrimary,
              validFrom: m.validFrom,
              validTo: m.validTo,
              tariffLine: m.tariffLine
                ? {
                    ...(() => {
                      const digitsFromHeadingDigits = m.tariffLine.headingDigits?.replace(/\D/g, "").slice(0, 4) ?? "";
                      const digitsFromHeading = m.tariffLine.heading?.replace(/\D/g, "").slice(0, 4) ?? "";
                      const digitsFromHsCode = m.hsCode.replace(/\D/g, "").slice(0, 4);
                      const headingDigits = digitsFromHeadingDigits || digitsFromHeading || digitsFromHsCode || null;
                      const headingRef = (headingDigits && headingByDigits.get(headingDigits)) || null;
                      return {
                        headingDigits,
                        headingDisplayCode: headingRef?.displayCode ?? m.tariffLine.headingRef?.displayCode ?? null,
                        headingDescription: headingRef?.description ?? m.tariffLine.headingRef?.description ?? null,
                      };
                    })(),
                    hsCode: m.tariffLine.hsCode,
                    heading: m.tariffLine.heading,
                    lineDescription: m.tariffLine.description,
                    description: m.tariffLine.description,
                    baseRate: m.tariffLine.baseRate,
                    unit: m.tariffLine.unit,
                    effectiveFrom: m.tariffLine.effectiveFrom,
                    isActive: m.tariffLine.isActive,
                  }
                : null,
            })),
        })),
        popularSearches,
      };

      // Cache for 5 minutes
      await kv.set(cacheKey, JSON.stringify(payload), { EX: 300 }).catch(() => null);
      res.setHeader("X-Cache", bypassResponseCache ? "BYPASS" : "MISS");

      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      // Best-effort audit logging: do not fail dashboard responses if audit write fails.
      void prisma.auditLog
        .create({
          data: {
            action: search ? "SEARCH" : "FILTER",
            ipAddress: getClientIp(req),
            userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
            details: {
              route: "dashboard.getDashboardData",
              filters: { thc, tcId, categories, search, hsHeading },
              durationMs,
              resultCount: standards.length,
              cacheKey,
            },
          },
        })
        .catch(() => null);

      return res.json(payload);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("Error in getDashboardData:", err);
      const e = err instanceof ControllerError ? err : new ControllerError(500, "Internal server error", "INTERNAL_ERROR", err);
      return res.status(e.status).json({ error: e.message, code: e.code, details: e.details });
    }
  }

  async function getStandardDetails(req: Request<{ id: string }>, res: Response) {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!id) throw new ControllerError(400, "Missing standard id", "STANDARD_ID_MISSING");

      const cacheKey = `standard:v1:${id}`;
      const cached = await kv.get(cacheKey);
      if (cached) {
        res.setHeader("X-Cache", "HIT");
        return res.json(JSON.parse(cached));
      }

      const standard = await prisma.standard.findUnique({
        where: { id },
        include: {
          thc: true,
          tc: true,
          hsMappings: {
            orderBy: [{ isPrimary: "desc" }, { validFrom: "desc" }],
            include: { tariffLine: true },
          },
          supersededBy: true,
          supersedes: true,
        },
      });

      if (!standard) throw new ControllerError(404, "Standard not found", "STANDARD_NOT_FOUND");

      const payload = {
        id: standard.id,
        arsNumber: standard.arsNumber,
        titleEn: standard.titleEn,
        titleFr: standard.titleFr,
        titleAr: standard.titleAr,
        titlePt: standard.titlePt,
        category: standard.category,
        year: standard.year,
        version: standard.version,
        thc: {
          id: standard.thc.id,
          code: standard.thc.code,
          name: standard.thc.name,
          color: standard.thc.color,
          description: standard.thc.description,
          tcCode: standard.thc.tcCode,
          tcName: standard.thc.tcName,
        },
        tc: standard.tc
          ? {
              id: standard.tc.id,
              code: standard.tc.code,
              name: standard.tc.name,
              description: standard.tc.description,
            }
          : null,
        mappings: standard.hsMappings.map((m) => ({
          id: m.id,
          hsCode: m.hsCode,
          isPrimary: m.isPrimary,
          validFrom: m.validFrom,
          validTo: m.validTo,
          tariffLine: m.tariffLine,
        })),
        versionHistory: {
          supersededBy: standard.supersededBy
            ? { id: standard.supersededBy.id, arsNumber: standard.supersededBy.arsNumber, year: standard.supersededBy.year }
            : null,
          supersedes: standard.supersedes.map((s) => ({ id: s.id, arsNumber: s.arsNumber, year: s.year })),
        },
      };

      await kv.set(cacheKey, JSON.stringify(payload), { EX: 300 });
      res.setHeader("X-Cache", "MISS");
      return res.json(payload);
    } catch (err) {
      const e = err instanceof ControllerError ? err : new ControllerError(500, "Internal server error", "INTERNAL_ERROR");
      return res.status(e.status).json({ error: e.message, code: e.code, details: e.details });
    }
  }

  function digitsOnly(s: string): string {
    return String(s ?? "").replace(/\D/g, "");
  }

  /**
   * Full tariff schedule (TariffLine) for authenticated public dashboard users — same data as admin catalog list, read-only.
   */
  async function getTariffCatalogLines(req: Request, res: Response) {
    try {
      let page = Math.floor(Number(req.query.page ?? 1));
      if (!Number.isFinite(page) || page < 1) page = 1;
      let limit = Math.floor(Number(req.query.limit ?? 50));
      if (!Number.isFinite(limit) || limit < 1) limit = 50;
      limit = Math.min(200, limit);

      const q = asOptionalString(req.query.q);
      const headingDigitsRaw = digitsOnly(String(req.query.headingDigits ?? "")).slice(0, 4);
      const headingDigits = headingDigitsRaw.length === 4 ? headingDigitsRaw : "";
      const includeInactive = String(req.query.includeInactive ?? "false").toLowerCase() === "true";

      const where: Prisma.TariffLineWhereInput = {};
      if (!includeInactive) where.isActive = true;
      if (headingDigits) where.headingDigits = headingDigits;

      if (q) {
        const qDigits = digitsOnly(q);
        where.OR = [
          { hsCode: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
          { headingRef: { description: { contains: q, mode: "insensitive" } } },
          ...(qDigits.length >= 4 ? [{ hsCode: { contains: qDigits } } as const] : []),
        ];
      }

      const [total, rows] = await Promise.all([
        prisma.tariffLine.count({ where }),
        prisma.tariffLine.findMany({
          where,
          orderBy: { hsCode: "asc" },
          skip: (page - 1) * limit,
          take: limit,
          include: {
            headingRef: { select: { digits: true, displayCode: true, description: true } },
            _count: {
              select: {
                standardMappings: { where: { validTo: null } },
              },
            },
          },
        }),
      ]);

      return res.json({
        total,
        page,
        limit,
        items: rows.map((r) => ({
          hsCode: r.hsCode,
          heading: r.heading,
          headingDigits: r.headingDigits,
          headingRef: r.headingRef,
          headingDescription: r.headingRef?.description ?? null,
          lineDescription: r.description,
          description: r.description,
          baseRate: r.baseRate != null ? r.baseRate.toString() : null,
          yearlyRates: r.yearlyRates,
          unit: r.unit,
          effectiveFrom: r.effectiveFrom,
          isActive: r.isActive,
          activeMappingCount: r._count.standardMappings,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        })),
      });
    } catch (err) {
      const e = err instanceof ControllerError ? err : new ControllerError(500, "Internal server error", "INTERNAL_ERROR");
      return res.status(e.status).json({ error: e.message, code: e.code, details: e.details });
    }
  }

  async function getTariffDetails(req: Request<{ hsCode: string }>, res: Response) {
    try {
      const hsCode = String(req.params.hsCode ?? "").trim();
      if (!hsCode) throw new ControllerError(400, "Missing hsCode", "HSCODE_MISSING");

      const tariff = await prisma.tariffLine.findUnique({
        where: { hsCode },
        include: {
          standardMappings: {
            where: { validTo: null },
            include: {
              standard: {
                include: { thc: true },
              },
            },
          },
        },
      });

      if (!tariff) throw new ControllerError(404, "Tariff line not found", "TARIFF_NOT_FOUND");

      const payload = {
        hsCode: tariff.hsCode,
        heading: tariff.heading,
        description: tariff.description,
        baseRate: tariff.baseRate,
        unit: tariff.unit,
        effectiveFrom: tariff.effectiveFrom,
        isActive: tariff.isActive,
        yearlyRates: toYearlyRatesArray(tariff.yearlyRates),
        mappedStandards: tariff.standardMappings.map((m) => ({
          mappingId: m.id,
          isPrimary: m.isPrimary,
          validFrom: m.validFrom,
          validTo: m.validTo,
          standard: {
            id: m.standard.id,
            arsNumber: m.standard.arsNumber,
            titleEn: m.standard.titleEn,
            category: m.standard.category,
            status: m.standard.status,
            year: m.standard.year,
            thc: {
              id: m.standard.thc.id,
              code: m.standard.thc.code,
              name: m.standard.thc.name,
            },
          },
        })),
      };

      return res.json(payload);
    } catch (err) {
      const e = err instanceof ControllerError ? err : new ControllerError(500, "Internal server error", "INTERNAL_ERROR");
      return res.status(e.status).json({ error: e.message, code: e.code, details: e.details });
    }
  }

  /** One search token: match if any of several text / classification / HS fields contains it. */
  function searchTokenWhere(token: string): Prisma.StandardWhereInput {
    const t = token.trim();
    const digits = t.replace(/\D/g, "");
    const or: Prisma.StandardWhereInput[] = [
      { titleEn: { contains: t, mode: "insensitive" } },
      { titleFr: { contains: t, mode: "insensitive" } },
      { titleAr: { contains: t, mode: "insensitive" } },
      { titlePt: { contains: t, mode: "insensitive" } },
      { arsNumber: { contains: t, mode: "insensitive" } },
      {
        thc: {
          OR: [
            { code: { contains: t, mode: "insensitive" } },
            { name: { contains: t, mode: "insensitive" } },
          ],
        },
      },
      {
        tc: {
          is: {
            OR: [
              { code: { contains: t, mode: "insensitive" } },
              { name: { contains: t, mode: "insensitive" } },
            ],
          },
        },
      },
    ];
    if (digits.length > 0) {
      or.push({
        hsMappings: {
          some: {
            validTo: null,
            OR: [
              { hsCode: { contains: digits, mode: "insensitive" } },
              { tariffLine: { hsCode: { contains: digits, mode: "insensitive" } } },
            ],
          },
        },
      });
    }
    return { OR: or };
  }

  /**
   * Build Prisma filters for dashboard query params.
   */
  function buildFilters(input: {
    thc: string[];
    tcId: string[];
    categories: string[];
    statuses: string[];
    search?: string;
    hsHeading: string[];
  }): Prisma.StandardWhereInput {
    const and: Prisma.StandardWhereInput[] = [];

    // THC filtering: accept THC ids or codes.
    if (input.thc.length) {
      and.push({
        OR: [
          { thcId: { in: input.thc } },
          { thc: { code: { in: input.thc } } },
        ],
      });
    }

    // Technical committee filtering: accept TC ids or codes.
    if (input.tcId.length) {
      and.push({
        OR: [
          { tcId: { in: input.tcId } },
          { tc: { code: { in: input.tcId } } },
        ],
      });
    }

    // Category filtering.
    if (input.categories.length) {
      const cats = input.categories.filter(isStandardCategory);
      and.push({ category: { in: cats } });
    }

    // Status filtering.
    if (input.statuses.length) {
      const statuses = input.statuses.filter(isStandardStatus);
      and.push({ status: { in: statuses } });
    }

    // Search: whitespace-separated tokens (AND). Each token matches if it appears in any of several fields.
    // Strip leading/trailing punctuation so terms like "—Part" are treated as "Part",
    // and ignore punctuation-only tokens such as "—".
    if (input.search && input.search.length) {
      const raw = input.search.trim();
      const tokens = raw
        .split(/\s+/)
        .map((t) => t.trim())
        .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
        .filter(Boolean);
      if (tokens.length === 0) {
        // ignore
      } else {
        for (const tok of tokens) {
          const tooShort = tok.length < 2 && !/^\d+$/.test(tok);
          if (tooShort) {
            throw new ControllerError(400, "Search term too short", "SEARCH_TOO_SHORT");
          }
        }
        and.push({ AND: tokens.map((token) => searchTokenWhere(token)) });
      }
    }

    // HS heading filter via mappings -> tariffLine.heading
    if (input.hsHeading.length) {
      const headings = input.hsHeading.map((h) => h.replace(/\D/g, "").slice(0, 4)).filter((h) => h.length === 4);
      if (!headings.length) {
        throw new ControllerError(400, "Invalid hsHeading filter", "HSHEADING_INVALID");
      }
      and.push({
        hsMappings: {
          some: {
            tariffLine: {
              heading: { in: headings },
            },
            validTo: null,
          },
        },
      });
    }

    return and.length ? { AND: and } : {};
  }

  async function getTechnicalStructure(_req: Request, res: Response) {
    try {
      const thcs = await prisma.tHC.findMany({
        orderBy: { code: "asc" },
        include: {
          technicalCommittees: {
            orderBy: { code: "asc" },
            include: {
              _count: {
                select: { standards: true },
              },
              standards: {
                select: { id: true, isVerified: true },
              },
            },
          },
        },
      });

      const payload = {
        items: thcs.map((thc) => ({
          id: thc.id,
          code: thc.code,
          name: thc.name,
          color: thc.color,
          description: thc.description,
          technicalCommittees: thc.technicalCommittees.map((tc) => {
            const total = tc._count.standards;
            const verified = tc.standards.filter((s) => s.isVerified).length;
            const pending = Math.max(0, total - verified);
            const verifiedPct = total > 0 ? Math.round((verified / total) * 100) : 0;
            return {
              id: tc.id,
              code: tc.code,
              name: tc.name,
              description: tc.description,
              standardCount: total,
              pendingVerificationCount: pending,
              verifiedPercentage: verifiedPct,
            };
          }),
        })),
      };
      return res.json(payload);
    } catch (err) {
      const e = err instanceof ControllerError ? err : new ControllerError(500, "Internal server error", "INTERNAL_ERROR");
      return res.status(e.status).json({ error: e.message, code: e.code, details: e.details });
    }
  }

  /**
   * Convert a raw list of alternating [term, count, term2, count2...] into objects.
   */
  function formatPopularSearches(raw: string[]): PopularSearch[] {
    const out: PopularSearch[] = [];
    for (let i = 0; i < raw.length; i += 2) {
      const term = String(raw[i] ?? "").trim();
      const count = Number(raw[i + 1] ?? 0);
      if (!term) continue;
      out.push({ term, count: Number.isFinite(count) ? count : 0 });
    }
    return out.sort((a, b) => b.count - a.count);
  }

  return {
    getDashboardData,
    getStandardDetails,
    getTariffCatalogLines,
    getTariffDetails,
    getTechnicalStructure,
    // expose helpers for testing/usage if needed
    buildFilters,
    formatPopularSearches,
  };
}

