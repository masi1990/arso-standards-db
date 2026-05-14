import type { Request, Response } from "express";
import type { PrismaClient, StandardCategory, StandardStatus, VerificationStatus } from "@prisma/client";

import type { MemoryKv } from "../lib/memoryKv.js";

type ControllerDeps = {
  prisma: PrismaClient;
  kv: MemoryKv;
};

type PopularSearch = { term: string; count: number };

type DenominatorMode = "all" | "published";
type YearCategoryRow = { year: number; category: StandardCategory; _count: { _all: number } };
type YearStatusCategoryRow = {
  year: number;
  status: StandardStatus;
  category: StandardCategory;
  _count: { _all: number };
};

export type HsCoverageRow = {
  total: number;
  mapped: number;
  unmapped: number;
  mappedRate: number;
};

export type HsGapStandardRow = {
  id: string;
  arsNumber: string;
  titleEn: string;
  status: StandardStatus;
  createdAt: string;
};

export type UncoveredTariffLineRow = {
  hsCode: string;
  description: string | null;
};

export type PublicHsMappingAnalyticsResponse = {
  generatedAt: string;
  metrics: {
    approved: HsCoverageRow;
    development: HsCoverageRow;
    combined: HsCoverageRow;
    totalTariffLines: number;
    totalTariffHeadings: number;
    distinctCoveredTariffLines: {
      approved: number;
      development: number;
      combined: number;
    };
    distinctCoveredTariffHeadings: {
      approved: number;
      development: number;
      combined: number;
    };
    coverageRate: {
      approved: number;
      development: number;
      combined: number;
    };
    pipelineRatio: number | null;
    mappingSuccessGap: number;
    densityIndex: number;
    uncoveredTariffLinesCount: number;
    standardsCompletenessPercent: number;
  };
  gaps: {
    approvedMissingHs: HsGapStandardRow[];
    developmentMissingHs: HsGapStandardRow[];
    uncoveredTariffLinesTop20: UncoveredTariffLineRow[];
  };
};

function parseDenominator(raw: string | undefined): DenominatorMode {
  const v = (raw ?? "published").trim().toLowerCase();
  return v === "all" ? "all" : "published";
}

function parseBoolEnv(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw === "") return defaultValue;
  const v = raw.trim().toLowerCase();
  if (v === "true" || v === "1" || v === "yes" || v === "on") return true;
  if (v === "false" || v === "0" || v === "no" || v === "off") return false;
  return defaultValue;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function ratioPercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return round1((part * 100) / total);
}

function formatPopularSearchesFromZset(raw: Array<{ value: string; score: number }>): PopularSearch[] {
  const out: PopularSearch[] = [];
  for (const row of raw) {
    const term = String(row.value ?? "").trim();
    if (!term) continue;
    const count = Number(row.score);
    out.push({ term, count: Number.isFinite(count) ? count : 0 });
  }
  return out.sort((a, b) => b.count - a.count);
}

function allCategoriesZero(): Record<StandardCategory, number> {
  return {
    Products_Goods: 0,
    Services: 0,
    Tests_Analysis_Sampling: 0,
    Codes_Glossaries_Units: 0,
  };
}

function allStatusesZero(): Record<StandardStatus, number> {
  return {
    APPROVED_PUBLISHED: 0,
    UNDER_DEVELOPMENT: 0,
  };
}

function verificationSplitEmpty(): Record<VerificationStatus, number> {
  return { IN_REVIEW: 0, VERIFIED: 0 };
}

function sumCategories(by: Record<StandardCategory, number>): number {
  return (
    by.Products_Goods +
    by.Services +
    by.Tests_Analysis_Sampling +
    by.Codes_Glossaries_Units
  );
}

function pivotThcCategoryMatrix(
  rows: Array<{ thcId: string; category: StandardCategory; _count: { _all: number } }>,
  thcList: Array<{ id: string; code: string; name: string }>,
): Array<{
  id: string;
  code: string;
  name: string;
  byCategory: Record<StandardCategory, number>;
  total: number;
}> {
  const map = new Map<string, Record<StandardCategory, number>>();
  for (const t of thcList) {
    map.set(t.id, allCategoriesZero());
  }
  for (const row of rows) {
    const rec = map.get(row.thcId);
    if (rec) rec[row.category] = row._count._all;
  }
  return thcList.map((t) => {
    const byCategory = map.get(t.id)!;
    return { id: t.id, code: t.code, name: t.name, byCategory, total: sumCategories(byCategory) };
  });
}

function pivotTcCategoryMatrix(
  rows: Array<{ tcId: string | null; category: StandardCategory; _count: { _all: number } }>,
  tcList: Array<{ id: string; code: string; name: string; thc: { code: string; name: string } }>,
): Array<{
  id: string;
  code: string;
  name: string;
  thcCode: string;
  thcName: string;
  byCategory: Record<StandardCategory, number>;
  total: number;
}> {
  const map = new Map<string, Record<StandardCategory, number>>();
  for (const tc of tcList) {
    map.set(tc.id, allCategoriesZero());
  }
  for (const row of rows) {
    if (row.tcId == null) continue;
    const rec = map.get(row.tcId);
    if (rec) rec[row.category] = row._count._all;
  }
  return tcList.map((tc) => {
    const byCategory = map.get(tc.id)!;
    return {
      id: tc.id,
      code: tc.code,
      name: tc.name,
      thcCode: tc.thc.code,
      thcName: tc.thc.name,
      byCategory,
      total: sumCategories(byCategory),
    };
  });
}

export function createPublicAnalyticsController(deps: ControllerDeps) {
  const { prisma, kv } = deps;

  async function readPopularSearchesRaw(): Promise<Array<{ value: string; score: number }>> {
    try {
      return await kv.zRangeWithScores("search:popular", 0, 9, { REV: true });
    } catch {
      return [];
    }
  }

  async function buildPayload(options: {
    denominator: DenominatorMode;
    includePopularSearches: boolean;
    includeMappingVerification: boolean;
  }) {
    const activeMappingWhere = { validTo: null } as const;

    const [
      totalStandards,
      publishedStandards,
      categoryGroups,
      statusGroups,
      yearGroups,
      yearCategoryGroups,
      yearStatusCategoryGroups,
      supersededCount,
      currentLineCount,
      thcCount,
      tcCount,
      thcs,
      tcTop,
      tariffLinesTotal,
      tariffLinesActive,
      tariffLinesInactive,
      tariffHeadingCount,
      tariffChangeLogCount,
      activeMappingsCount,
      distinctHsGroups,
      primaryAmongActiveCount,
      standardsWithAnyActiveMapping,
      publishedWithAnyActiveMapping,
      standardVerifiedGroups,
      mappingVerificationGroups,
      popularRaw,
      productGoodsTotal,
      productGoodsPublished,
      productGoodsPublishedWithMap,
      productGoodsActiveMappingRows,
      productGoodsDistinctHsGroups,
      standardsLinkedByCategoryGroups,
      thcApprovedCategoryGroups,
      thcUnderDevCategoryGroups,
      tcApprovedCategoryGroups,
      tcUnderDevCategoryGroups,
      allTechnicalCommittees,
      productGoodsUnderDevelopment,
      productGoodsUnderDevelopmentWithMap,
      productGoodsTotalByTc,
      productGoodsWithMapByTc,
      productCategoryByStatusAndTcTotal,
      productCategoryByStatusAndTcWithMap,
      hsRowsApprovedProductGoods,
      hsRowsUnderDevProductGoods,
      approvedProductGoodsByYear,
      approvedProductGoodsWithMapByYear,
      underDevNoMap0to6m,
      underDevNoMap6to12m,
      underDevNoMap12mPlus,
    ] = await (async () => {
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
      const twelveMonthsAgo = new Date();
      twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);
      const underDevUnmappedBase = {
        category: "Products_Goods" as const,
        status: "UNDER_DEVELOPMENT" as const,
        NOT: { hsMappings: { some: { validTo: null } } },
      };
      return Promise.all([
      prisma.standard.count(),
      prisma.standard.count({ where: { status: "APPROVED_PUBLISHED" } }),
      prisma.standard.groupBy({ by: ["category"], _count: { _all: true } }),
      prisma.standard.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.standard.groupBy({ by: ["year"], _count: { _all: true } }),
      prisma.standard.groupBy({ by: ["year", "category"], _count: { _all: true } }),
      prisma.standard.groupBy({ by: ["year", "status", "category"], _count: { _all: true } }),
      prisma.standard.count({ where: { supersededById: { not: null } } }),
      prisma.standard.count({ where: { supersededById: null } }),
      prisma.tHC.count(),
      prisma.technicalCommittee.count(),
      prisma.tHC.findMany({
        orderBy: { code: "asc" },
        select: {
          id: true,
          code: true,
          name: true,
          color: true,
          description: true,
          tcCode: true,
          tcName: true,
          _count: { select: { standards: true } },
        },
      }),
      prisma.technicalCommittee.findMany({
        orderBy: { standards: { _count: "desc" } },
        take: 20,
        select: {
          id: true,
          code: true,
          name: true,
          thc: { select: { code: true, name: true, color: true } },
          _count: { select: { standards: true } },
        },
      }),
      prisma.tariffLine.count(),
      prisma.tariffLine.count({ where: { isActive: true } }),
      prisma.tariffLine.count({ where: { isActive: false } }),
      prisma.tariffHeading.count(),
      prisma.tariffChangeLog.count(),
      prisma.standardHSMapping.count({ where: activeMappingWhere }),
      prisma.standardHSMapping.groupBy({
        by: ["hsCode"],
        where: activeMappingWhere,
      }),
      prisma.standardHSMapping.count({ where: { ...activeMappingWhere, isPrimary: true } }),
      prisma.standard.count({
        where: { hsMappings: { some: { validTo: null } } },
      }),
      prisma.standard.count({
        where: {
          status: "APPROVED_PUBLISHED",
          hsMappings: { some: { validTo: null } },
        },
      }),
      prisma.standard.groupBy({ by: ["isVerified"], _count: { _all: true } }),
      options.includeMappingVerification
        ? prisma.standardHSMapping.groupBy({
            by: ["verificationStatus"],
            where: activeMappingWhere,
            _count: { _all: true },
          })
        : Promise.resolve([] as Array<{ verificationStatus: VerificationStatus; _count: { _all: number } }>),
      options.includePopularSearches ? readPopularSearchesRaw() : Promise.resolve([]),
      prisma.standard.count({ where: { category: "Products_Goods" } }),
      prisma.standard.count({
        where: { category: "Products_Goods", status: "APPROVED_PUBLISHED" },
      }),
      prisma.standard.count({
        where: {
          category: "Products_Goods",
          status: "APPROVED_PUBLISHED",
          hsMappings: { some: { validTo: null } },
        },
      }),
      prisma.standardHSMapping.count({
        where: { validTo: null, standard: { category: "Products_Goods" } },
      }),
      prisma.standardHSMapping.groupBy({
        by: ["hsCode"],
        where: { validTo: null, standard: { category: "Products_Goods" } },
      }),
      prisma.standard.groupBy({
        by: ["category"],
        where: { hsMappings: { some: { validTo: null } } },
        _count: { _all: true },
      }),
      prisma.standard.groupBy({
        by: ["thcId", "category"],
        where: { status: "APPROVED_PUBLISHED" },
        _count: { _all: true },
      }),
      prisma.standard.groupBy({
        by: ["thcId", "category"],
        where: { status: "UNDER_DEVELOPMENT" },
        _count: { _all: true },
      }),
      prisma.standard.groupBy({
        by: ["tcId", "category"],
        where: { status: "APPROVED_PUBLISHED", tcId: { not: null } },
        _count: { _all: true },
      }),
      prisma.standard.groupBy({
        by: ["tcId", "category"],
        where: { status: "UNDER_DEVELOPMENT", tcId: { not: null } },
        _count: { _all: true },
      }),
      prisma.technicalCommittee.findMany({
        orderBy: { code: "asc" },
        select: {
          id: true,
          code: true,
          name: true,
          thc: { select: { code: true, name: true } },
        },
      }),
      prisma.standard.count({
        where: { category: "Products_Goods", status: "UNDER_DEVELOPMENT" },
      }),
      prisma.standard.count({
        where: {
          category: "Products_Goods",
          status: "UNDER_DEVELOPMENT",
          hsMappings: { some: { validTo: null } },
        },
      }),
      prisma.standard.groupBy({
        by: ["tcId"],
        where: { category: "Products_Goods", tcId: { not: null } },
        _count: { _all: true },
      }),
      prisma.standard.groupBy({
        by: ["tcId"],
        where: {
          category: "Products_Goods",
          tcId: { not: null },
          hsMappings: { some: { validTo: null } },
        },
        _count: { _all: true },
      }),
      prisma.standard.groupBy({
        by: ["tcId", "status", "category"],
        where: { tcId: { not: null } },
        _count: { _all: true },
      }),
      prisma.standard.groupBy({
        by: ["tcId", "status", "category"],
        where: {
          tcId: { not: null },
          hsMappings: { some: { validTo: null } },
        },
        _count: { _all: true },
      }),
      prisma.standardHSMapping.groupBy({
        by: ["hsCode"],
        where: {
          validTo: null,
          standard: { category: "Products_Goods", status: "APPROVED_PUBLISHED" },
        },
        _count: { _all: true },
      }),
      prisma.standardHSMapping.groupBy({
        by: ["hsCode"],
        where: {
          validTo: null,
          standard: { category: "Products_Goods", status: "UNDER_DEVELOPMENT" },
        },
        _count: { _all: true },
      }),
      prisma.standard.groupBy({
        by: ["year"],
        where: { category: "Products_Goods", status: "APPROVED_PUBLISHED" },
        _count: { _all: true },
      }),
      prisma.standard.groupBy({
        by: ["year"],
        where: {
          category: "Products_Goods",
          status: "APPROVED_PUBLISHED",
          hsMappings: { some: { validTo: null } },
        },
        _count: { _all: true },
      }),
      prisma.standard.count({
        where: {
          ...underDevUnmappedBase,
          createdAt: { gte: sixMonthsAgo },
        },
      }),
      prisma.standard.count({
        where: {
          ...underDevUnmappedBase,
          createdAt: { lt: sixMonthsAgo, gte: twelveMonthsAgo },
        },
      }),
      prisma.standard.count({
        where: {
          ...underDevUnmappedBase,
          createdAt: { lt: twelveMonthsAgo },
        },
      }),
      ]);
    })();

    const standardsByCategory = allCategoriesZero();
    for (const row of categoryGroups) {
      standardsByCategory[row.category] = row._count._all;
    }

    const standardsByStatus = allStatusesZero();
    for (const row of statusGroups) {
      standardsByStatus[row.status] = row._count._all;
    }

    const standardsByYear = yearGroups
      .map((row) => ({ year: row.year, count: row._count._all }))
      .sort((a, b) => b.year - a.year);

    const yearCategoryMap = new Map<number, Record<StandardCategory, number>>();
    for (const row of yearCategoryGroups as YearCategoryRow[]) {
      if (!yearCategoryMap.has(row.year)) yearCategoryMap.set(row.year, allCategoriesZero());
      const rec = yearCategoryMap.get(row.year)!;
      rec[row.category] = row._count._all;
    }
    const standardsByYearByCategory = Array.from(yearCategoryMap.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([year, byCategory]) => ({
        year,
        byCategory,
        count: sumCategories(byCategory),
      }));

    const yearStatusCategoryMap = new Map<
      StandardStatus,
      Map<number, Record<StandardCategory, number>>
    >([
      ["APPROVED_PUBLISHED", new Map()],
      ["UNDER_DEVELOPMENT", new Map()],
    ]);
    for (const row of yearStatusCategoryGroups as YearStatusCategoryRow[]) {
      const statusMap = yearStatusCategoryMap.get(row.status);
      if (!statusMap) continue;
      if (!statusMap.has(row.year)) statusMap.set(row.year, allCategoriesZero());
      const rec = statusMap.get(row.year)!;
      rec[row.category] = row._count._all;
    }
    const standardsByYearByCategoryByStatus = {
      approvedPublished: Array.from(yearStatusCategoryMap.get("APPROVED_PUBLISHED")!.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([year, byCategory]) => ({ year, byCategory, count: sumCategories(byCategory) })),
      underDevelopment: Array.from(yearStatusCategoryMap.get("UNDER_DEVELOPMENT")!.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([year, byCategory]) => ({ year, byCategory, count: sumCategories(byCategory) })),
    };

    const denominatorTotal = options.denominator === "all" ? totalStandards : publishedStandards;
    const numerator =
      options.denominator === "all" ? standardsWithAnyActiveMapping : publishedWithAnyActiveMapping;
    const percent =
      denominatorTotal > 0 ? Math.round((numerator * 1000) / denominatorTotal) / 10 : null;

    let standardsVerified = 0;
    let standardsNotVerified = 0;
    for (const row of standardVerifiedGroups) {
      if (row.isVerified) standardsVerified += row._count._all;
      else standardsNotVerified += row._count._all;
    }

    let mappingVerificationByStatus: Record<VerificationStatus, number> | undefined;
    if (options.includeMappingVerification) {
      const split = verificationSplitEmpty();
      for (const row of mappingVerificationGroups) {
        split[row.verificationStatus] = row._count._all;
      }
      mappingVerificationByStatus = split;
    }

    const popularSearches = options.includePopularSearches
      ? formatPopularSearchesFromZset(popularRaw)
      : undefined;

    const standardsWithActiveMappingByCategory = allCategoriesZero();
    for (const row of standardsLinkedByCategoryGroups) {
      standardsWithActiveMappingByCategory[row.category] = row._count._all;
    }

    const productPublishedCoveragePercent =
      productGoodsPublished > 0
        ? Math.round((productGoodsPublishedWithMap * 1000) / productGoodsPublished) / 10
        : null;

    const productUnderDevCoveragePercent =
      productGoodsUnderDevelopment > 0
        ? Math.round((productGoodsUnderDevelopmentWithMap * 1000) / productGoodsUnderDevelopment) / 10
        : null;

    const tcMetaById = new Map(allTechnicalCommittees.map((tc) => [tc.id, tc]));
    const withHsByTc = new Map(
      productGoodsWithMapByTc.filter((r) => r.tcId != null).map((r) => [r.tcId as string, r._count._all]),
    );
    const productStandardsByTechnicalCommittee = productGoodsTotalByTc
      .filter((r) => r.tcId != null)
      .map((r) => {
        const tcId = r.tcId as string;
        const total = r._count._all;
        const withHs = withHsByTc.get(tcId) ?? 0;
        const meta = tcMetaById.get(tcId);
        if (!meta) return null;
        return {
          id: tcId,
          code: meta.code,
          name: meta.name,
          thcCode: meta.thc.code,
          thcName: meta.thc.name,
          withHs,
          withoutHs: Math.max(0, total - withHs),
          total,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row != null)
      .sort((a, b) => b.total - a.total)
      .slice(0, 12);

    const withMapByStatusCategoryTc = new Map(
      productCategoryByStatusAndTcWithMap
        .filter((r) => r.tcId != null)
        .map((r) => [`${r.tcId}:${r.status}:${r.category}`, r._count._all]),
    );
    const productByStatusAndCategoryRows = productCategoryByStatusAndTcTotal
      .filter((r) => r.tcId != null)
      .map((r) => {
        const tcId = r.tcId as string;
        const meta = tcMetaById.get(tcId);
        if (!meta) return null;
        const withHs = withMapByStatusCategoryTc.get(`${tcId}:${r.status}:${r.category}`) ?? 0;
        const total = r._count._all;
        return {
          status: r.status,
          id: tcId,
          code: meta.code,
          name: meta.name,
          thcCode: meta.thc.code,
          thcName: meta.thc.name,
          category: r.category,
          withHs,
          withoutHs: Math.max(0, total - withHs),
          total,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row != null);
    const productByStatusAndCategory = {
      approvedPublished: productByStatusAndCategoryRows
        .filter((r) => r.status === "APPROVED_PUBLISHED")
        .sort((a, b) => b.total - a.total)
        .map(({ status: _status, ...row }) => row),
      underDevelopment: productByStatusAndCategoryRows
        .filter((r) => r.status === "UNDER_DEVELOPMENT")
        .sort((a, b) => b.total - a.total)
        .map(({ status: _status, ...row }) => row),
    };

    function topHsByLinkCount(
      rows: Array<{ hsCode: string; _count: { _all: number } }>,
      take: number,
    ): Array<{ hsCode: string; linkCount: number }> {
      return [...rows]
        .sort((a, b) => b._count._all - a._count._all)
        .slice(0, take)
        .map((r) => ({ hsCode: r.hsCode, linkCount: r._count._all }));
    }

    function mergeApprovedProductYearTrend(
      totals: Array<{ year: number; _count: { _all: number } }>,
      mapped: Array<{ year: number; _count: { _all: number } }>,
    ): Array<{
      year: number;
      total: number;
      withHsMapping: number;
      coveragePercent: number | null;
    }> {
      const mapTot = new Map(totals.map((r) => [r.year, r._count._all]));
      const mapMap = new Map(mapped.map((r) => [r.year, r._count._all]));
      const years = new Set<number>([...mapTot.keys(), ...mapMap.keys()]);
      return [...years]
        .sort((a, b) => b - a)
        .slice(0, 20)
        .map((year) => {
          const total = mapTot.get(year) ?? 0;
          const withHsMapping = mapMap.get(year) ?? 0;
          const coveragePercent =
            total > 0 ? Math.round((withHsMapping * 1000) / total) / 10 : null;
          return { year, total, withHsMapping, coveragePercent };
        });
    }

    const mappingTrendApprovedProductGoods = mergeApprovedProductYearTrend(
      approvedProductGoodsByYear,
      approvedProductGoodsWithMapByYear,
    );

    const thcListForMatrix = thcs.map((t) => ({ id: t.id, code: t.code, name: t.name }));
    const committeeMatrices = {
      approvedPublished: {
        byThc: pivotThcCategoryMatrix(thcApprovedCategoryGroups, thcListForMatrix),
        byTc: pivotTcCategoryMatrix(tcApprovedCategoryGroups, allTechnicalCommittees),
      },
      underDevelopment: {
        byThc: pivotThcCategoryMatrix(thcUnderDevCategoryGroups, thcListForMatrix),
        byTc: pivotTcCategoryMatrix(tcUnderDevCategoryGroups, allTechnicalCommittees),
      },
    };

    return {
      generatedAt: new Date().toISOString(),
      standards: {
        total: totalStandards,
        published: publishedStandards,
        byCategory: standardsByCategory,
        byStatus: standardsByStatus,
        byYear: standardsByYear,
        byYearByCategory: standardsByYearByCategory,
        byYearByCategoryByStatus: standardsByYearByCategoryByStatus,
        supersededCount,
        currentLineCount,
      },
      committees: {
        thcCount,
        tcCount,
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
        tcTop: tcTop.map((tc) => ({
          id: tc.id,
          code: tc.code,
          name: tc.name,
          thcCode: tc.thc.code,
          thcName: tc.thc.name,
          thcColor: tc.thc.color,
          standardCount: tc._count.standards,
        })),
        committeeMatrices,
      },
      tariff: {
        linesTotal: tariffLinesTotal,
        linesActive: tariffLinesActive,
        linesInactive: tariffLinesInactive,
        headingCount: tariffHeadingCount,
        changeLogCount: tariffChangeLogCount,
      },
      mappings: {
        activeMappingsCount,
        distinctHsCodesWithActiveMapping: distinctHsGroups.length,
        standardsWithActiveMapping: standardsWithAnyActiveMapping,
        publishedStandardsWithActiveMapping: publishedWithAnyActiveMapping,
        primaryAmongActiveCount,
        standardsVerifiedCount: standardsVerified,
        standardsNotVerifiedCount: standardsNotVerified,
        coverage: {
          denominator: options.denominator,
          denominatorTotal,
          numerator,
          percent,
        },
        standardsWithActiveMappingByCategory,
        productStandards: {
          total: productGoodsTotal,
          published: productGoodsPublished,
          publishedWithActiveHsMapping: productGoodsPublishedWithMap,
          publishedWithoutActiveHsMapping: Math.max(0, productGoodsPublished - productGoodsPublishedWithMap),
          publishedCoveragePercent: productPublishedCoveragePercent,
          underDevelopment: productGoodsUnderDevelopment,
          underDevelopmentWithActiveHsMapping: productGoodsUnderDevelopmentWithMap,
          underDevelopmentWithoutActiveHsMapping: Math.max(
            0,
            productGoodsUnderDevelopment - productGoodsUnderDevelopmentWithMap,
          ),
          underDevelopmentCoveragePercent: productUnderDevCoveragePercent,
          activeMappingRowCount: productGoodsActiveMappingRows,
          distinctHsCodes: productGoodsDistinctHsGroups.length,
          byTechnicalCommittee: productStandardsByTechnicalCommittee,
          byTechnicalCommitteeByStatusAndCategory: productByStatusAndCategory,
          hsCodeTop: {
            approvedPublished: topHsByLinkCount(hsRowsApprovedProductGoods, 15),
            underDevelopment: topHsByLinkCount(hsRowsUnderDevProductGoods, 15),
          },
          mappingTrendApprovedProductGoods,
          underDevelopmentNoMappingAgeBuckets: {
            zeroToSixMonths: underDevNoMap0to6m,
            sixToTwelveMonths: underDevNoMap6to12m,
            twelveMonthsPlus: underDevNoMap12mPlus,
          },
        },
        ...(mappingVerificationByStatus ? { verificationByStatus: mappingVerificationByStatus } : {}),
      },
      ...(popularSearches ? { popularSearches } : {}),
      options: {
        denominator: options.denominator,
        includePopularSearches: options.includePopularSearches,
        includeMappingVerification: options.includeMappingVerification,
      },
    };
  }

  async function getPublicAnalytics(_req: Request, res: Response) {
    const denominator = parseDenominator(process.env.PUBLIC_ANALYTICS_DENOMINATOR);
    const includePopularSearches = parseBoolEnv(process.env.PUBLIC_ANALYTICS_INCLUDE_POPULAR_SEARCHES, false);
    const includeMappingVerification = parseBoolEnv(
      process.env.PUBLIC_ANALYTICS_INCLUDE_MAPPING_VERIFICATION,
      false,
    );
    const ttlSeconds = Math.max(
      60,
      Math.min(3600, Number(process.env.PUBLIC_ANALYTICS_CACHE_TTL_SECONDS ?? 600) || 600),
    );

    const cacheKey = `public:analytics:v7:${denominator}:${includePopularSearches ? 1 : 0}:${includeMappingVerification ? 1 : 0}`;

    const cached = await kv.get(cacheKey).catch(() => null);
    if (cached) {
      res.setHeader("X-Cache", "HIT");
      return res.type("json").send(cached);
    }

    const payload = await buildPayload({
      denominator,
      includePopularSearches,
      includeMappingVerification,
    });

    const body = JSON.stringify(payload);
    await kv.set(cacheKey, body, { EX: ttlSeconds }).catch(() => {
      // non-fatal
    });

    res.setHeader("X-Cache", "MISS");
    return res.type("json").send(body);
  }

  async function buildHsMappingPayload(): Promise<PublicHsMappingAnalyticsResponse> {
    const activeMappingWhere = { validTo: null } as const;
    const productWhere = { category: "Products_Goods" as const };
    const [approvedTotal, developmentTotal, totalTariffLines, totalTariffHeadings] = await Promise.all([
      prisma.standard.count({ where: { ...productWhere, status: "APPROVED_PUBLISHED" } }),
      prisma.standard.count({ where: { ...productWhere, status: "UNDER_DEVELOPMENT" } }),
      prisma.tariffLine.count(),
      prisma.tariffHeading.count(),
    ]);

    const [approvedMapped, developmentMapped, combinedMapped] = await Promise.all([
      prisma.standard.count({
        where: { ...productWhere, status: "APPROVED_PUBLISHED", hsMappings: { some: activeMappingWhere } },
      }),
      prisma.standard.count({
        where: { ...productWhere, status: "UNDER_DEVELOPMENT", hsMappings: { some: activeMappingWhere } },
      }),
      prisma.standard.count({ where: { ...productWhere, hsMappings: { some: activeMappingWhere } } }),
    ]);

    const [coveredApprovedGroups, coveredDevelopmentGroups, coveredCombinedGroups] = await Promise.all([
      prisma.standardHSMapping.groupBy({
        by: ["hsCode"],
        where: {
          ...activeMappingWhere,
          standard: { category: "Products_Goods", status: "APPROVED_PUBLISHED" },
        },
      }),
      prisma.standardHSMapping.groupBy({
        by: ["hsCode"],
        where: {
          ...activeMappingWhere,
          standard: { category: "Products_Goods", status: "UNDER_DEVELOPMENT" },
        },
      }),
      prisma.standardHSMapping.groupBy({
        by: ["hsCode"],
        where: { ...activeMappingWhere, standard: { category: "Products_Goods" } },
      }),
    ]);
    const [coveredApprovedHeadingGroups, coveredDevelopmentHeadingGroups, coveredCombinedHeadingGroups] =
      await Promise.all([
        coveredApprovedGroups.length > 0
          ? prisma.tariffLine.groupBy({
              by: ["headingDigits"],
              where: {
                hsCode: { in: coveredApprovedGroups.map((row) => row.hsCode) },
                headingDigits: { not: null },
              },
            })
          : Promise.resolve([]),
        coveredDevelopmentGroups.length > 0
          ? prisma.tariffLine.groupBy({
              by: ["headingDigits"],
              where: {
                hsCode: { in: coveredDevelopmentGroups.map((row) => row.hsCode) },
                headingDigits: { not: null },
              },
            })
          : Promise.resolve([]),
        coveredCombinedGroups.length > 0
          ? prisma.tariffLine.groupBy({
              by: ["headingDigits"],
              where: {
                hsCode: { in: coveredCombinedGroups.map((row) => row.hsCode) },
                headingDigits: { not: null },
              },
            })
          : Promise.resolve([]),
      ]);

    const approvedUnmapped = Math.max(0, approvedTotal - approvedMapped);
    const developmentUnmapped = Math.max(0, developmentTotal - developmentMapped);
    const combinedTotal = approvedTotal + developmentTotal;
    const combinedUnmapped = Math.max(0, combinedTotal - combinedMapped);
    const distinctCoveredApproved = coveredApprovedGroups.length;
    const distinctCoveredDevelopment = coveredDevelopmentGroups.length;
    const distinctCoveredCombined = coveredCombinedGroups.length;
    const uncoveredTariffLinesCount = Math.max(0, totalTariffLines - distinctCoveredCombined);

    const approvedMissingRows = await prisma.standard.findMany({
      where: {
        status: "APPROVED_PUBLISHED",
        category: "Products_Goods",
        NOT: { hsMappings: { some: activeMappingWhere } },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        arsNumber: true,
        titleEn: true,
        status: true,
        createdAt: true,
      },
    });

    const developmentMissingRows = await prisma.standard.findMany({
      where: {
        status: "UNDER_DEVELOPMENT",
        category: "Products_Goods",
        NOT: { hsMappings: { some: activeMappingWhere } },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        arsNumber: true,
        titleEn: true,
        status: true,
        createdAt: true,
      },
    });

    const uncoveredTariffLinesTop20 = await prisma.tariffLine.findMany({
      where: {
        hsCode: {
          notIn: coveredCombinedGroups.map((row) => row.hsCode),
        },
      },
      orderBy: [{ hsCode: "asc" }],
      take: 20,
      select: { hsCode: true, description: true },
    });

    const coverageRateApproved = ratioPercent(distinctCoveredApproved, totalTariffLines);
    const coverageRateDevelopment = ratioPercent(distinctCoveredDevelopment, totalTariffLines);
    const coverageRateCombined = ratioPercent(distinctCoveredCombined, totalTariffLines);
    const approvedMappedRate = ratioPercent(approvedMapped, approvedTotal);
    const developmentMappedRate = ratioPercent(developmentMapped, developmentTotal);
    const mappingSuccessGap = round1(approvedMappedRate - developmentMappedRate);
    const pipelineRatio = approvedTotal > 0 ? round1(developmentTotal / approvedTotal) : null;
    const densityIndex = totalTariffLines > 0 ? round1(distinctCoveredCombined / totalTariffLines) : 0;
    const standardsCompletenessPercent = ratioPercent(combinedMapped, combinedTotal);

    return {
      generatedAt: new Date().toISOString(),
      metrics: {
        approved: {
          total: approvedTotal,
          mapped: approvedMapped,
          unmapped: approvedUnmapped,
          mappedRate: approvedMappedRate,
        },
        development: {
          total: developmentTotal,
          mapped: developmentMapped,
          unmapped: developmentUnmapped,
          mappedRate: developmentMappedRate,
        },
        combined: {
          total: combinedTotal,
          mapped: combinedMapped,
          unmapped: combinedUnmapped,
          mappedRate: ratioPercent(combinedMapped, combinedTotal),
        },
        totalTariffLines,
        totalTariffHeadings,
        distinctCoveredTariffLines: {
          approved: distinctCoveredApproved,
          development: distinctCoveredDevelopment,
          combined: distinctCoveredCombined,
        },
        distinctCoveredTariffHeadings: {
          approved: coveredApprovedHeadingGroups.length,
          development: coveredDevelopmentHeadingGroups.length,
          combined: coveredCombinedHeadingGroups.length,
        },
        coverageRate: {
          approved: coverageRateApproved,
          development: coverageRateDevelopment,
          combined: coverageRateCombined,
        },
        pipelineRatio,
        mappingSuccessGap,
        densityIndex,
        uncoveredTariffLinesCount,
        standardsCompletenessPercent,
      },
      gaps: {
        approvedMissingHs: approvedMissingRows.map((row) => ({
          id: row.id,
          arsNumber: row.arsNumber,
          titleEn: row.titleEn,
          status: row.status,
          createdAt: row.createdAt.toISOString(),
        })),
        developmentMissingHs: developmentMissingRows.map((row) => ({
          id: row.id,
          arsNumber: row.arsNumber,
          titleEn: row.titleEn,
          status: row.status,
          createdAt: row.createdAt.toISOString(),
        })),
        uncoveredTariffLinesTop20,
      },
    };
  }

  async function getPublicHsMappingAnalytics(_req: Request, res: Response) {
    const ttlSeconds = Math.max(
      60,
      Math.min(3600, Number(process.env.PUBLIC_ANALYTICS_CACHE_TTL_SECONDS ?? 600) || 600),
    );
    const cacheKey = "public:analytics:hs-mapping:v2";
    const cached = await kv.get(cacheKey).catch(() => null);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as Partial<PublicHsMappingAnalyticsResponse>;
        const hasStatusHeadingCoverage =
          parsed?.metrics?.distinctCoveredTariffHeadings?.approved != null &&
          parsed?.metrics?.distinctCoveredTariffHeadings?.development != null &&
          parsed?.metrics?.distinctCoveredTariffHeadings?.combined != null;
        if (hasStatusHeadingCoverage) {
          res.setHeader("X-Cache", "HIT");
          return res.type("json").send(cached);
        }
      } catch {
        // Ignore invalid cache payloads and rebuild below.
      }
    }

    const payload = await buildHsMappingPayload();
    const body = JSON.stringify(payload);
    await kv.set(cacheKey, body, { EX: ttlSeconds }).catch(() => {});
    res.setHeader("X-Cache", "MISS");
    return res.type("json").send(body);
  }

  return { getPublicAnalytics, getPublicHsMappingAnalytics, buildHsMappingPayload };
}
