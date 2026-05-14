"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import {
  fetchPublicAnalytics,
  fetchPublicHsMappingAnalytics,
  isAxiosError,
  type PublicHsMappingAnalyticsResponse,
} from "@/lib/api";

function cn(...parts: Array<string | null | undefined | false>) {
  return parts.filter(Boolean).join(" ");
}

function pct(n: number) {
  return `${n.toFixed(1)}%`;
}

const PIE_COLORS = {
  mapped: "#0d9488",
  unmapped: "#e11d48",
} as const;

function MetricHelp({ text }: { text: string }) {
  return (
    <span
      className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-gray-100 text-[10px] font-bold text-gray-600"
      title={text}
      aria-label={text}
    >
      ?
    </span>
  );
}

function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
      <div className="font-semibold">Could not load HS mapping analytics</div>
      <div className="mt-1">{message}</div>
      <button
        type="button"
        className="mt-3 rounded-xl border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-red-100"
        onClick={onRetry}
      >
        Retry
      </button>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading HS mapping dashboard">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((k) => (
          <div key={k} className="h-28 animate-pulse rounded-2xl bg-gray-100" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-2xl bg-gray-100" />
      <div className="h-64 animate-pulse rounded-2xl bg-gray-100" />
      <div className="h-80 animate-pulse rounded-2xl bg-gray-100" />
    </div>
  );
}

function MappingPieCard({
  title,
  mapped,
  unmapped,
  percent,
  accent,
}: {
  title: string;
  mapped: number;
  unmapped: number;
  percent: number;
  accent: "emerald" | "amber" | "indigo";
}) {
  const palette =
    accent === "emerald"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : accent === "amber"
        ? "border-amber-200 bg-amber-50 text-amber-900"
        : "border-indigo-200 bg-indigo-50 text-indigo-900";
  const pieData = [
    { name: "Mapped", value: mapped, color: PIE_COLORS.mapped },
    { name: "Unmapped", value: unmapped, color: PIE_COLORS.unmapped },
  ];
  return (
    <div className={cn("rounded-xl border p-3", palette)}>
      <div className="text-xs font-semibold uppercase tracking-wide">{title}</div>
      <div className="mt-2 text-2xl font-bold">{pct(percent)}</div>
      <div className="mt-1 text-xs">{mapped} mapped / {unmapped} unmapped</div>
      <div className="mt-2 h-36">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={pieData} dataKey="value" innerRadius={34} outerRadius={52} paddingAngle={2}>
              {pieData.map((entry) => (
                <Cell key={entry.name} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip formatter={(value: number, name: string) => [value, name]} />
          </PieChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function CoverageMiniDonut({
  covered,
  uncovered,
  coveredColor,
  uncoveredColor,
}: {
  covered: number;
  uncovered: number;
  coveredColor: string;
  uncoveredColor: string;
}) {
  const total = covered + uncovered;
  const percent = total > 0 ? (covered * 100) / total : 0;
  const pieData = [
    { name: "Covered", value: covered, color: coveredColor },
    { name: "Uncovered", value: uncovered, color: uncoveredColor },
  ];
  return (
    <div className="relative h-28 w-28">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={pieData} dataKey="value" innerRadius={30} outerRadius={44} paddingAngle={1}>
            {pieData.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-bold text-gray-800">
        {pct(percent)}
      </div>
    </div>
  );
}

function segmentLabel({
  value,
  x,
  y,
  width,
  height,
}: {
  value?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}) {
  if (value == null || x == null || y == null || width == null || height == null) return <g />;
  if (value < 7 || height < 18) return <g />;
  return (
    <text
      x={x + width / 2}
      y={y + height / 2}
      fill="#ffffff"
      textAnchor="middle"
      dominantBaseline="middle"
      fontSize={11}
      fontWeight={700}
    >
      {`${value.toFixed(1)}%`}
    </text>
  );
}

export function HsMappingAnalyticsDashboard() {
  const [data, setData] = React.useState<PublicHsMappingAnalyticsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [analysisTab, setAnalysisTab] = React.useState<"approved" | "development" | "both">("both");
  const [tariffCodeTab, setTariffCodeTab] = React.useState<"8-digit" | "4-digit">("8-digit");
  const [highlightSegment, setHighlightSegment] = React.useState<"mapped" | "unmapped" | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPublicHsMappingAnalytics();
      setData(res);
    } catch (e) {
      if (isAxiosError(e) && e.response?.status === 404) {
        try {
          // Backward-compatible fallback for environments not yet deployed with
          // /api/public/analytics/hs-mapping.
          const legacy = await fetchPublicAnalytics();
          const approvedTotal = legacy.mappings.productStandards?.published ?? 0;
          const developmentTotal = legacy.mappings.productStandards?.underDevelopment ?? 0;
          const approvedMapped = legacy.mappings.publishedStandardsWithActiveMapping ?? 0;
          const developmentMapped = legacy.mappings.productStandards?.underDevelopmentWithActiveHsMapping ?? 0;
          const combinedMapped = approvedMapped + developmentMapped;
          const totalTariffLines = legacy.tariff.linesTotal ?? 0;
          const totalTariffHeadings = legacy.tariff.headingCount ?? 0;
          const distinctCoveredCombined = legacy.mappings.distinctHsCodesWithActiveMapping ?? 0;
          const uncoveredTariffLinesCount = Math.max(0, totalTariffLines - distinctCoveredCombined);
          const approvedMappedRate = approvedTotal > 0 ? (approvedMapped * 100) / approvedTotal : 0;
          const developmentMappedRate = developmentTotal > 0 ? (developmentMapped * 100) / developmentTotal : 0;
          const combinedTotal = approvedTotal + developmentTotal;
          const combinedMappedRate = combinedTotal > 0 ? (combinedMapped * 100) / combinedTotal : 0;
          const coverageCombined = totalTariffLines > 0 ? (distinctCoveredCombined * 100) / totalTariffLines : 0;

          setData({
            generatedAt: legacy.generatedAt,
            metrics: {
              approved: {
                total: approvedTotal,
                mapped: approvedMapped,
                unmapped: Math.max(0, approvedTotal - approvedMapped),
                mappedRate: approvedMappedRate,
              },
              development: {
                total: developmentTotal,
                mapped: developmentMapped,
                unmapped: Math.max(0, developmentTotal - developmentMapped),
                mappedRate: developmentMappedRate,
              },
              combined: {
                total: combinedTotal,
                mapped: combinedMapped,
                unmapped: Math.max(0, combinedTotal - combinedMapped),
                mappedRate: combinedMappedRate,
              },
              totalTariffLines,
              totalTariffHeadings,
              distinctCoveredTariffLines: {
                approved: 0,
                development: 0,
                combined: distinctCoveredCombined,
              },
              distinctCoveredTariffHeadings: {
                approved: 0,
                development: 0,
                combined: 0,
              },
              coverageRate: {
                approved: 0,
                development: 0,
                combined: coverageCombined,
              },
              pipelineRatio: approvedTotal > 0 ? developmentTotal / approvedTotal : null,
              mappingSuccessGap: approvedMappedRate - developmentMappedRate,
              densityIndex: totalTariffLines > 0 ? distinctCoveredCombined / totalTariffLines : 0,
              uncoveredTariffLinesCount,
              standardsCompletenessPercent: combinedMappedRate,
            },
            gaps: {
              approvedMissingHs: [],
              developmentMissingHs: [],
              uncoveredTariffLinesTop20: [],
            },
          });
          setError(null);
          return;
        } catch {
          setError(
            "HS mapping endpoint is not deployed yet, and fallback data could not be loaded from /api/public/analytics.",
          );
          return;
        }
      } else {
        setError(e instanceof Error ? e.message : "Failed to load HS mapping analytics.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <DashboardSkeleton />;
  if (error) return <ErrorPanel message={error} onRetry={() => void load()} />;
  if (!data) return null;

  const selectedStatusKey = analysisTab === "approved" ? "approved" : analysisTab === "development" ? "development" : "combined";
  const selectedCoveredTariffLines = data.metrics.distinctCoveredTariffLines[selectedStatusKey] ?? 0;
  const selectedCoveredTariffHeadings = data.metrics.distinctCoveredTariffHeadings[selectedStatusKey] ?? 0;
  const isEightDigitTab = tariffCodeTab === "8-digit";
  const approvedCoveredLines = data.metrics.distinctCoveredTariffLines.approved;
  const developmentCoveredLines = data.metrics.distinctCoveredTariffLines.development;
  const combinedCoveredLinesWithOverlap = approvedCoveredLines + developmentCoveredLines;
  const coveredOverlapTariffLines = Math.max(0, combinedCoveredLinesWithOverlap - data.metrics.distinctCoveredTariffLines.combined);
  const approvedCoveredHeadings = data.metrics.distinctCoveredTariffHeadings.approved;
  const developmentCoveredHeadings = data.metrics.distinctCoveredTariffHeadings.development;
  const combinedCoveredHeadingsWithOverlap = approvedCoveredHeadings + developmentCoveredHeadings;
  const coveredOverlapTariffHeadings = Math.max(
    0,
    combinedCoveredHeadingsWithOverlap - data.metrics.distinctCoveredTariffHeadings.combined,
  );
  const selectedStandards =
    analysisTab === "approved"
      ? data.metrics.approved
      : analysisTab === "development"
        ? data.metrics.development
        : data.metrics.combined;
  const displayCoveredTariffLines = analysisTab === "both" ? combinedCoveredLinesWithOverlap : selectedCoveredTariffLines;
  const displayCoveredTariffHeadings =
    analysisTab === "both" ? combinedCoveredHeadingsWithOverlap : selectedCoveredTariffHeadings;

  const rows = [
    {
      status: "Approved",
      total: data.metrics.approved.total,
      mapped: data.metrics.approved.mapped,
      unmapped: data.metrics.approved.unmapped,
      pctMapped: data.metrics.approved.mappedRate,
    },
    {
      status: "Under Development",
      total: data.metrics.development.total,
      mapped: data.metrics.development.mapped,
      unmapped: data.metrics.development.unmapped,
      pctMapped: data.metrics.development.mappedRate,
    },
    {
      status: "Combined",
      total: data.metrics.combined.total,
      mapped: data.metrics.combined.mapped,
      unmapped: data.metrics.combined.unmapped,
      pctMapped: data.metrics.combined.mappedRate,
    },
  ];

  const chartData = [
    {
      key: "Approved",
      mappedPercent: data.metrics.approved.mappedRate,
      unmappedPercent: Math.max(0, 100 - data.metrics.approved.mappedRate),
      mapped: data.metrics.approved.mapped,
      unmapped: data.metrics.approved.unmapped,
      total: data.metrics.approved.total,
    },
    {
      key: "Development",
      mappedPercent: data.metrics.development.mappedRate,
      unmappedPercent: Math.max(0, 100 - data.metrics.development.mappedRate),
      mapped: data.metrics.development.mapped,
      unmapped: data.metrics.development.unmapped,
      total: data.metrics.development.total,
    },
    {
      key: "Combined",
      mappedPercent: data.metrics.combined.mappedRate,
      unmappedPercent: Math.max(0, 100 - data.metrics.combined.mappedRate),
      mapped: data.metrics.combined.mapped,
      unmapped: data.metrics.combined.unmapped,
      total: data.metrics.combined.total,
    },
  ];

  return (
    <div className="space-y-5">
      
        <div className="text-sm font-semibold text-gray-900">
          EAC Tariff Structure (8-digit tariff lines and 4-digit headers)
          <MetricHelp text="Coverage analytics comparing mapped and unmapped product standards against EAC 8-digit lines and 4-digit headings." />
        </div>
        <div className="mt-3 inline-flex rounded-xl border border-gray-200 bg-gray-50 p-1 text-xs font-semibold">
          {[
            { id: "approved", label: "Approved" },
            { id: "development", label: "Under development" },
            { id: "both", label: "Both" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={cn(
                "rounded-lg px-3 py-1.5 transition-colors",
                analysisTab === t.id ? "bg-white text-teal-700 shadow-sm" : "text-gray-600 hover:text-gray-900",
              )}
              onClick={() => setAnalysisTab(t.id as "approved" | "development" | "both")}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="mt-3 inline-flex rounded-xl border border-gray-200 bg-gray-50 p-1 text-xs font-semibold">
          {[
            { id: "8-digit", label: "8-digit tariff lines" },
            { id: "4-digit", label: "4-digit headers" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={cn(
                "rounded-lg px-3 py-1.5 transition-colors",
                tariffCodeTab === tab.id ? "bg-white text-teal-700 shadow-sm" : "text-gray-600 hover:text-gray-900",
              )}
              onClick={() => setTariffCodeTab(tab.id as "8-digit" | "4-digit")}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="mt-4">
          {isEightDigitTab ? (
            <div className="rounded-xl border border-teal-200 bg-teal-50 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-teal-700">8-digit tariff lines</div>
                  <div className="mt-2 text-2xl font-bold text-teal-900">{data.metrics.totalTariffLines}</div>
                  <div className="mt-2 text-xs text-teal-900">
                    Covered: <span className="font-bold">{displayCoveredTariffLines}</span>
                  </div>
                  <div className="text-xs text-teal-900">
                    Uncovered: <span className="font-bold">{Math.max(0, data.metrics.totalTariffLines - displayCoveredTariffLines)}</span>
                  </div>
                </div>
                <CoverageMiniDonut
                  covered={displayCoveredTariffLines}
                  uncovered={Math.max(0, data.metrics.totalTariffLines - displayCoveredTariffLines)}
                  coveredColor="#0d9488"
                  uncoveredColor="#99f6e4"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700">4-digit headers</div>
                  <div className="mt-2 text-2xl font-bold text-indigo-900">{data.metrics.totalTariffHeadings}</div>
                  <div className="mt-2 text-xs text-indigo-900">
                    Covered: <span className="font-bold">{displayCoveredTariffHeadings}</span>
                  </div>
                  <div className="text-xs text-indigo-900">
                    Uncovered:{" "}
                    <span className="font-bold">
                      {Math.max(0, data.metrics.totalTariffHeadings - displayCoveredTariffHeadings)}
                    </span>
                  </div>
                </div>
                <CoverageMiniDonut
                  covered={displayCoveredTariffHeadings}
                  uncovered={Math.max(0, data.metrics.totalTariffHeadings - displayCoveredTariffHeadings)}
                  coveredColor="#4f46e5"
                  uncoveredColor="#c7d2fe"
                />
              </div>
            </div>
          )}
        </div>
        <div className="mt-3 text-sm text-gray-700">
          Product standards: <span className="font-semibold text-emerald-700">{selectedStandards.mapped} mapped</span> /{" "}
          <span className="font-semibold text-rose-700">{selectedStandards.unmapped} unmapped</span>
        </div>
       
          
        
     

      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-gray-900">Standards and HS Analysis Reports</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {(analysisTab === "approved" || analysisTab === "both") && (
            <MappingPieCard
              title="Approved products"
              mapped={data.metrics.approved.mapped}
              unmapped={data.metrics.approved.unmapped}
              percent={data.metrics.approved.mappedRate}
              accent="emerald"
            />
          )}
          {(analysisTab === "development" || analysisTab === "both") && (
            <MappingPieCard
              title="Under-development products"
              mapped={data.metrics.development.mapped}
              unmapped={data.metrics.development.unmapped}
              percent={data.metrics.development.mappedRate}
              accent="amber"
            />
          )}
          {analysisTab === "both" && (
            <MappingPieCard
              title="Combined products"
              mapped={data.metrics.combined.mapped}
              unmapped={data.metrics.combined.unmapped}
              percent={data.metrics.combined.mappedRate}
              accent="indigo"
            />
          )}
        </div>
        <div className="mt-3 text-xs text-gray-600">
          Success gap: <span className="font-semibold">{pct(data.metrics.mappingSuccessGap)}</span> | Density index:{" "}
          <span className="font-semibold">{data.metrics.densityIndex.toFixed(2)}</span>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-gray-900">Mapped vs Unmapped Product Standards</h2>
          <div className="text-xs text-gray-500">Updated {new Date(data.generatedAt).toLocaleString()}</div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setHighlightSegment((prev) => (prev === "mapped" ? null : "mapped"))}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-1 font-semibold transition-colors",
              highlightSegment === "mapped"
                ? "border-emerald-400 bg-emerald-100 text-emerald-900"
                : "border-emerald-200 bg-emerald-50 text-emerald-800",
            )}
          >
            <span className="h-2 w-2 rounded-full bg-[#0d9488]" aria-hidden />
            Mapped
            <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[10px] font-bold text-emerald-900">
              {data.metrics.combined.mapped}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setHighlightSegment((prev) => (prev === "unmapped" ? null : "unmapped"))}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-1 font-semibold transition-colors",
              highlightSegment === "unmapped"
                ? "border-rose-400 bg-rose-100 text-rose-900"
                : "border-rose-200 bg-rose-50 text-rose-800",
            )}
          >
            <span className="h-2 w-2 rounded-full bg-[#e11d48]" aria-hidden />
            Unmapped
            <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[10px] font-bold text-rose-900">
              {data.metrics.combined.unmapped}
            </span>
          </button>
        </div>
        <div className="mt-4 h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="key" />
              <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
              <Tooltip
                formatter={(value: number, name: string, payload: any) => {
                  if (name === "Mapped") {
                    return [`${value.toFixed(1)}% (${payload?.payload?.mapped ?? 0})`, "Mapped"];
                  }
                  return [`${value.toFixed(1)}% (${payload?.payload?.unmapped ?? 0})`, "Unmapped"];
                }}
                labelFormatter={(_label, payload) => {
                  const row = payload?.[0]?.payload;
                  return row ? `${row.mapped} mapped / ${row.unmapped} unmapped (total ${row.total})` : "";
                }}
              />
              <Bar
                dataKey="mappedPercent"
                name="Mapped"
                fill="#0d9488"
                radius={[8, 8, 0, 0]}
                label={segmentLabel}
                fillOpacity={highlightSegment == null || highlightSegment === "mapped" ? 1 : 0.25}
              />
              <Bar
                dataKey="unmappedPercent"
                name="Unmapped"
                fill="#e11d48"
                radius={[8, 8, 0, 0]}
                label={segmentLabel}
                fillOpacity={highlightSegment == null || highlightSegment === "unmapped" ? 1 : 0.25}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-gray-900">Product Standards Mapping Completeness</h2>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
              <tr>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Total Standards</th>
                <th className="px-3 py-2 text-right">Mapped</th>
                <th className="px-3 py-2 text-right">Unmapped</th>
                <th className="px-3 py-2 text-right">% Mapped</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.status} className="border-t border-gray-100">
                  <td className="px-3 py-2 font-medium text-gray-900">{r.status}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.total}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.mapped}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.unmapped}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{pct(r.pctMapped)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
