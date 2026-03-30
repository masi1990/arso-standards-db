import type { Request, Response } from "express";
import type { Prisma, PrismaClient, StandardCategory } from "@prisma/client";
import { type createClient } from "redis";

type ControllerDeps = {
  prisma: PrismaClient;
  redis: ReturnType<typeof createClient>;
};

type DashboardQuery = {
  thc?: string | string[];
  tcId?: string | string[];
  category?: string | string[];
  search?: string;
  hsHeading?: string | string[];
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
  const { prisma, redis } = deps;

  async function readPopularSearchesRaw(): Promise<Array<{ value: string; score: number }>> {
    try {
      // redis@5 exposes zRangeWithScores, but older clients/environments may not.
      const withScores = (redis as unknown as { zRangeWithScores?: (...args: any[]) => Promise<Array<{ value: string; score: number }>> })
        .zRangeWithScores;
      if (typeof withScores === "function") {
        return await withScores.call(redis, "search:popular", 0, 9, { REV: true });
      }
      return [];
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
      const search = asOptionalString(query.search);
      const hsHeading = asStringArray(query.hsHeading);

      if (categories.some((c) => !isStandardCategory(c))) {
        throw new ControllerError(400, "Invalid category filter", "CATEGORY_INVALID", { categories });
      }

      // Cache key
      const cacheKey = `dash:v2:${stableJson({
        thc,
        tcId,
        categories,
        search,
        hsHeading,
      })}`;

      const cached = await redis.get(cacheKey).catch(() => null);
      if (cached) {
        res.setHeader("X-Cache", "HIT");
        return res.json(JSON.parse(cached));
      }

      const where = buildFilters({ thc, tcId, categories, search, hsHeading });

      // Parallel queries
      const thcsPromise = prisma.tHC.findMany({
        orderBy: { code: "asc" },
        include: {
          _count: {
            select: { standards: true },
          },
        },
      });

      const standardsPromise = prisma.standard.findMany({
        where,
        orderBy: [{ year: "desc" }, { arsNumber: "asc" }],
        take: Number(process.env.DASHBOARD_PAGE_SIZE ?? 200),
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
        filters: { thc, categories, search: search ?? null, hsHeading },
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
      await redis.set(cacheKey, JSON.stringify(payload), { EX: 300 }).catch(() => null);
      res.setHeader("X-Cache", "MISS");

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
      const cached = await redis.get(cacheKey);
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

      await redis.set(cacheKey, JSON.stringify(payload), { EX: 300 });
      res.setHeader("X-Cache", "MISS");
      return res.json(payload);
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

  /**
   * Build Prisma filters for dashboard query params.
   */
  function buildFilters(input: {
    thc: string[];
    tcId: string[];
    categories: string[];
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

    // Full-text-ish search on titleEn and arsNumber.
    if (input.search && input.search.length) {
      const q = input.search.trim();
      if (q.length < 2) {
        throw new ControllerError(400, "Search term too short", "SEARCH_TOO_SHORT");
      }
      and.push({
        OR: [
          { titleEn: { contains: q, mode: "insensitive" } },
          { arsNumber: { contains: q, mode: "insensitive" } },
        ],
      });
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
   * Convert a raw Redis list of alternating [term, count, term2, count2...] into objects.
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
    getTariffDetails,
    getTechnicalStructure,
    // expose helpers for testing/usage if needed
    buildFilters,
    formatPopularSearches,
  };
}

