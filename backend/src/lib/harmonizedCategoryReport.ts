import type { PrismaClient, StandardCategory, StandardStatus } from "@prisma/client";

export type HarmonizedGroupBy = "shs" | "tc";

export type HarmonizedCategoryRowShs = {
  groupBy: "shs";
  committeeLabel: string;
  thcCode: string;
  thcName: string;
  totalStandards: number;
  productsGoods: number;
  services: number;
  testsAnalysisSampling: number;
  codesGlossariesUnits: number;
};

export type HarmonizedCategoryRowTc = {
  groupBy: "tc";
  committeeLabel: string;
  tcCode: string | null;
  tcName: string | null;
  thcCode: string | null;
  thcName: string | null;
  totalStandards: number;
  productsGoods: number;
  services: number;
  testsAnalysisSampling: number;
  codesGlossariesUnits: number;
};

export type HarmonizedCategoryReport = {
  title: string;
  status: StandardStatus;
  groupBy: HarmonizedGroupBy;
  generatedAt: string;
  rows: HarmonizedCategoryRowShs[] | HarmonizedCategoryRowTc[];
  grandTotal: {
    totalStandards: number;
    productsGoods: number;
    services: number;
    testsAnalysisSampling: number;
    codesGlossariesUnits: number;
  };
};

const CATEGORY_KEYS: StandardCategory[] = [
  "Products_Goods",
  "Services",
  "Tests_Analysis_Sampling",
  "Codes_Glossaries_Units",
];

function emptyCounts(): Record<StandardCategory, number> {
  return {
    Products_Goods: 0,
    Services: 0,
    Tests_Analysis_Sampling: 0,
    Codes_Glossaries_Units: 0,
  };
}

type CountSlice = Pick<
  HarmonizedCategoryRowShs,
  "totalStandards" | "productsGoods" | "services" | "testsAnalysisSampling" | "codesGlossariesUnits"
>;

function sumCounts(rows: CountSlice[]): HarmonizedCategoryReport["grandTotal"] {
  const acc = {
    totalStandards: 0,
    productsGoods: 0,
    services: 0,
    testsAnalysisSampling: 0,
    codesGlossariesUnits: 0,
  };
  for (const r of rows) {
    acc.totalStandards += r.totalStandards;
    acc.productsGoods += r.productsGoods;
    acc.services += r.services;
    acc.testsAnalysisSampling += r.testsAnalysisSampling;
    acc.codesGlossariesUnits += r.codesGlossariesUnits;
  }
  return acc;
}

function reportTitle(referenceDate: Date): string {
  const month = referenceDate.toLocaleString("en-US", { month: "long", year: "numeric" });
  return `Harmonized African Standards by Category — ${month}`;
}

export async function buildHarmonizedCategoryReport(
  prisma: PrismaClient,
  params: { status: StandardStatus; groupBy: HarmonizedGroupBy; referenceDate?: Date },
): Promise<HarmonizedCategoryReport> {
  const { status, groupBy } = params;
  const referenceDate = params.referenceDate ?? new Date();
  const title = reportTitle(referenceDate);
  const generatedAt = new Date().toISOString();

  if (groupBy === "shs") {
    const [thcs, grouped] = await Promise.all([
      prisma.tHC.findMany({ orderBy: { code: "asc" } }),
      prisma.standard.groupBy({
        by: ["thcId", "category"],
        where: { status },
        _count: { _all: true },
      }),
    ]);

    const byThc = new Map<string, Record<StandardCategory, number>>();
    for (const t of thcs) {
      byThc.set(t.id, emptyCounts());
    }
    for (const row of grouped) {
      const m = byThc.get(row.thcId);
      if (m) {
        m[row.category] = row._count._all;
      }
    }

    const rows: HarmonizedCategoryRowShs[] = thcs.map((t) => {
      const c = byThc.get(t.id) ?? emptyCounts();
      const totalStandards = CATEGORY_KEYS.reduce((s, k) => s + c[k], 0);
      return {
        groupBy: "shs" as const,
        committeeLabel: `${t.code}, ${t.name}`,
        thcCode: t.code,
        thcName: t.name,
        totalStandards,
        productsGoods: c.Products_Goods,
        services: c.Services,
        testsAnalysisSampling: c.Tests_Analysis_Sampling,
        codesGlossariesUnits: c.Codes_Glossaries_Units,
      };
    });

    return {
      title,
      status,
      groupBy: "shs",
      generatedAt,
      rows,
      grandTotal: sumCounts(rows),
    };
  }

  const [tcs, grouped] = await Promise.all([
    prisma.technicalCommittee.findMany({
      orderBy: { code: "asc" },
      include: { thc: true },
    }),
    prisma.standard.groupBy({
      by: ["tcId", "category"],
      where: { status },
      _count: { _all: true },
    }),
  ]);

  const byTc = new Map<string | null, Record<StandardCategory, number>>();
  for (const tc of tcs) {
    byTc.set(tc.id, emptyCounts());
  }
  byTc.set(null, emptyCounts());

  for (const row of grouped) {
    const key = row.tcId ?? null;
    if (!byTc.has(key)) {
      byTc.set(key, emptyCounts());
    }
    const m = byTc.get(key)!;
    m[row.category] = row._count._all;
  }

  const rows: HarmonizedCategoryRowTc[] = [];
  for (const tc of tcs) {
    const c = byTc.get(tc.id) ?? emptyCounts();
    const totalStandards = CATEGORY_KEYS.reduce((s, k) => s + c[k], 0);
    rows.push({
      groupBy: "tc",
      committeeLabel: `${tc.code}, ${tc.name} (${tc.thc.code})`,
      tcCode: tc.code,
      tcName: tc.name,
      thcCode: tc.thc.code,
      thcName: tc.thc.name,
      totalStandards,
      productsGoods: c.Products_Goods,
      services: c.Services,
      testsAnalysisSampling: c.Tests_Analysis_Sampling,
      codesGlossariesUnits: c.Codes_Glossaries_Units,
    });
  }

  const unassigned = byTc.get(null) ?? emptyCounts();
  const unassignedTotal = CATEGORY_KEYS.reduce((s, k) => s + unassigned[k], 0);
  if (unassignedTotal > 0) {
    rows.push({
      groupBy: "tc",
      committeeLabel: "(No TC assigned)",
      tcCode: null,
      tcName: null,
      thcCode: null,
      thcName: null,
      totalStandards: unassignedTotal,
      productsGoods: unassigned.Products_Goods,
      services: unassigned.Services,
      testsAnalysisSampling: unassigned.Tests_Analysis_Sampling,
      codesGlossariesUnits: unassigned.Codes_Glossaries_Units,
    });
  }

  return {
    title,
    status,
    groupBy: "tc",
    generatedAt,
    rows,
    grandTotal: sumCounts(rows),
  };
}

function csvEscape(s: string): string {
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function harmonizedCategoryReportToCsv(report: HarmonizedCategoryReport): string {
  const headers = [
    report.groupBy === "shs" ? "Technical Harmonization Committee (SHS)" : "Technical Committee (with SHS)",
    "No. of standards published",
    "Products (Goods)",
    "Services",
    "Tests, analysis, sampling",
    "Codes, glossaries, units",
  ];
  const lines: string[] = [headers.map(csvEscape).join(",")];

  for (const row of report.rows) {
    lines.push(
      [
        csvEscape(row.committeeLabel),
        String(row.totalStandards),
        String(row.productsGoods),
        String(row.services),
        String(row.testsAnalysisSampling),
        String(row.codesGlossariesUnits),
      ].join(","),
    );
  }

  const g = report.grandTotal;
  lines.push(
    [
      csvEscape("Grand total"),
      String(g.totalStandards),
      String(g.productsGoods),
      String(g.services),
      String(g.testsAnalysisSampling),
      String(g.codesGlossariesUnits),
    ].join(","),
  );

  return lines.join("\r\n");
}
