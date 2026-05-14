const axios = require("axios");

const COLORS = {
  approvedBg: "DBEAFE",
  developmentBg: "FEE2E2",
  combinedBg: "DCFCE7",
  white: "FFFFFF",
  title: "0F172A",
  muted: "475569",
  positive: "0D9488",
  risk: "E11D48",
};

function pct(value, total) {
  if (!total) return 0;
  return Number(((value * 100) / total).toFixed(1));
}

function toSlideModel(analytics, hsAnalytics) {
  const generatedAt = hsAnalytics.generatedAt || analytics.generatedAt || new Date().toISOString();
  const byCategory = analytics.standards.byCategory;
  const totalStandards = analytics.standards.total;
  const categoryMix = [
    { label: "Products / Goods", count: byCategory.Products_Goods },
    { label: "Services", count: byCategory.Services },
    { label: "Tests / Analysis / Sampling", count: byCategory.Tests_Analysis_Sampling },
    { label: "Codes / Glossaries / Units", count: byCategory.Codes_Glossaries_Units },
  ].map((row) => ({ ...row, percent: pct(row.count, totalStandards) }));

  const topTc = (analytics.committees.tcTop || [])
    .slice(0, 5)
    .map((row) => `${row.code} - ${row.name} (${row.standardCount})`);

  const topHsApproved = (analytics.mappings.productStandards.hsCodeTop.approvedPublished || [])
    .slice(0, 5)
    .map((row) => `${row.hsCode} (${row.linkCount})`);
  const topHsDevelopment = (analytics.mappings.productStandards.hsCodeTop.underDevelopment || [])
    .slice(0, 5)
    .map((row) => `${row.hsCode} (${row.linkCount})`);

  return {
    generatedAt,
    colors: COLORS,
    snapshot: {
      totalStandards: analytics.standards.total,
      approved: analytics.standards.byStatus.APPROVED_PUBLISHED,
      development: analytics.standards.byStatus.UNDER_DEVELOPMENT,
      productTotal: hsAnalytics.metrics.combined.total,
      mappedCombined: hsAnalytics.metrics.combined.mapped,
      unmappedCombined: hsAnalytics.metrics.combined.unmapped,
      completeness: hsAnalytics.metrics.standardsCompletenessPercent,
    },
    approved: hsAnalytics.metrics.approved,
    development: hsAnalytics.metrics.development,
    combined: hsAnalytics.metrics.combined,
    tariff: {
      linesTotal: hsAnalytics.metrics.totalTariffLines,
      headingsTotal: hsAnalytics.metrics.totalTariffHeadings,
      distinctCoveredLinesCombined: hsAnalytics.metrics.distinctCoveredTariffLines.combined,
      distinctCoveredHeadingsCombined: hsAnalytics.metrics.distinctCoveredTariffHeadings.combined,
      coverageCombined: hsAnalytics.metrics.coverageRate.combined,
      coverageApproved: hsAnalytics.metrics.coverageRate.approved,
      coverageDevelopment: hsAnalytics.metrics.coverageRate.development,
      uncoveredLines: hsAnalytics.metrics.uncoveredTariffLinesCount,
    },
    comparison: {
      pipelineRatio: hsAnalytics.metrics.pipelineRatio,
      mappingSuccessGap: hsAnalytics.metrics.mappingSuccessGap,
      densityIndex: hsAnalytics.metrics.densityIndex,
    },
    ageBuckets: analytics.mappings.productStandards.underDevelopmentNoMappingAgeBuckets,
    categoryMix,
    topTc,
    topHsApproved,
    topHsDevelopment,
  };
}

async function fetchAnalyticsData(baseUrl) {
  const client = axios.create({
    baseURL: baseUrl,
    timeout: 60000,
  });

  const [analyticsRes, hsRes] = await Promise.all([
    client.get("/public/analytics"),
    client.get("/public/analytics/hs-mapping"),
  ]);

  return toSlideModel(analyticsRes.data, hsRes.data);
}

module.exports = {
  COLORS,
  fetchAnalyticsData,
};
