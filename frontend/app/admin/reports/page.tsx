"use client";

import * as React from "react";
type ReportsSummary = {
  summary: {
    avgCompletionRate: number;
    currentPendingVerifications: number;
    changeRequestsVolume6m: number;
  };
  verificationRateData: Array<{ month: string; completionRate: number }>;
  pendingByThcData: Array<{ thc: string; pending: number }>;
  avgTimeByTcData: Array<{ tc: string; avgDays: number }>;
  changeVolumeData: Array<{ month: string; requests: number }>;
  approvalByReasonData: Array<{ reason: string; approved: number; rejected: number }>;
  frequentHsCodes: Array<{ hsCode: string; changes: number; topReason: string }>;
};

type HarmonizedReport = {
  title: string;
  status: "UNDER_DEVELOPMENT" | "APPROVED_PUBLISHED";
  groupBy: "shs" | "tc";
  generatedAt: string;
  rows: Array<{
    committeeLabel: string;
    totalStandards: number;
    productsGoods: number;
    services: number;
    testsAnalysisSampling: number;
    codesGlossariesUnits: number;
  }>;
  grandTotal: {
    totalStandards: number;
    productsGoods: number;
    services: number;
    testsAnalysisSampling: number;
    codesGlossariesUnits: number;
  };
};

function StatCard({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <div className="text-xs font-semibold tracking-wide text-gray-600">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-gray-900">{value}</div>
    </div>
  );
}

export default function AdminReportsPage() {
  const [data, setData] = React.useState<ReportsSummary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [harmStatus, setHarmStatus] = React.useState<"UNDER_DEVELOPMENT" | "APPROVED_PUBLISHED">("APPROVED_PUBLISHED");
  const [harmGroupBy, setHarmGroupBy] = React.useState<"shs" | "tc">("shs");
  const [harmData, setHarmData] = React.useState<HarmonizedReport | null>(null);
  const [harmLoading, setHarmLoading] = React.useState(false);
  const [harmError, setHarmError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch("/api/admin/reports/summary", {
          method: "GET",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
        });
        if (res.status === 401) {
          window.location.assign("/admin/login?next=%2Fadmin%2Freports");
          return;
        }
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.message ?? body?.error ?? `Request failed (${res.status})`);
        }
        const json = (await res.json()) as ReportsSummary;
        if (mounted) setData(json);
      } catch (e) {
        if (mounted) setError(e instanceof Error ? e.message : "Failed to load reports");
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  React.useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        setHarmLoading(true);
        setHarmError(null);
        const qs = new URLSearchParams({
          status: harmStatus,
          groupBy: harmGroupBy,
        });
        const res = await fetch(`/api/admin/reports/harmonized-by-category?${qs.toString()}`, {
          method: "GET",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
        });
        if (res.status === 401) {
          window.location.assign("/admin/login?next=%2Fadmin%2Freports");
          return;
        }
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.message ?? body?.error ?? `Request failed (${res.status})`);
        }
        const json = (await res.json()) as HarmonizedReport;
        if (mounted) setHarmData(json);
      } catch (e) {
        if (mounted) setHarmError(e instanceof Error ? e.message : "Failed to load harmonized report");
      } finally {
        if (mounted) setHarmLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [harmStatus, harmGroupBy]);

  async function downloadHarmonizedCsv() {
    const qs = new URLSearchParams({
      status: harmStatus,
      groupBy: harmGroupBy,
      format: "csv",
    });
    const res = await fetch(`/api/admin/reports/harmonized-by-category?${qs.toString()}`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    });
    if (res.status === 401) {
      window.location.assign("/admin/login?next=%2Fadmin%2Freports");
      return;
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.message ?? body?.error ?? `Download failed (${res.status})`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `harmonized-standards-${harmStatus}-${harmGroupBy}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto w-full max-w-6xl px-4 py-8">
        <header className="mb-5 rounded-3xl border border-gray-200 bg-gray-50 p-5">
          <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
          <h1 className="mt-2 text-2xl font-semibold text-gray-900">Reports</h1>
          <div className="mt-1 text-sm text-gray-600">Live reporting data from the database.</div>
        </header>

        {loading ? <div className="text-sm text-gray-600">Loading reports...</div> : null}
        {error ? <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div> : null}

        <section className="mb-8 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-gray-900">Harmonized African Standards by category</div>
              <div className="mt-0.5 text-xs text-gray-500">
                Counts by standard category (Products, Services, Tests, Codes) for each lifecycle status. Group by SHS (sector) or by technical committee.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1 text-xs text-gray-600">
                Status
                <select
                  className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900"
                  value={harmStatus}
                  onChange={(e) => setHarmStatus(e.target.value as typeof harmStatus)}
                >
                  <option value="APPROVED_PUBLISHED">Approved &amp; published</option>
                  <option value="UNDER_DEVELOPMENT">Under development</option>
                </select>
              </label>
              <label className="flex items-center gap-1 text-xs text-gray-600">
                Group by
                <select
                  className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900"
                  value={harmGroupBy}
                  onChange={(e) => setHarmGroupBy(e.target.value as typeof harmGroupBy)}
                >
                  <option value="shs">SHS (Standards Harmonisation Sector)</option>
                  <option value="tc">Technical committee</option>
                </select>
              </label>
              <button
                type="button"
                className="rounded-lg border border-gray-300 bg-gray-50 px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-100"
                onClick={() => void downloadHarmonizedCsv().catch((e) => alert(e instanceof Error ? e.message : "Download failed"))}
              >
                Download CSV
              </button>
            </div>
          </div>

          {harmLoading ? <div className="mt-4 text-sm text-gray-600">Loading harmonized report…</div> : null}
          {harmError ? <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{harmError}</div> : null}

          {!harmLoading && !harmError && harmData ? (
            <div className="mt-4">
              <div className="mb-2 text-center text-sm font-semibold text-gray-900">{harmData.title}</div>
              <div className="overflow-x-auto rounded-2xl border border-gray-200">
                <table className="min-w-full border-separate border-spacing-0 text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        {harmData.groupBy === "shs" ? "Technical Harmonization Committee (SHS)" : "Technical committee"}
                      </th>
                      <th className="border-b border-gray-200 px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        No. of standards
                      </th>
                      <th className="border-b border-gray-200 px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        Products (Goods)
                      </th>
                      <th className="border-b border-gray-200 px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        Services
                      </th>
                      <th className="border-b border-gray-200 px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        Tests, analysis, sampling
                      </th>
                      <th className="border-b border-gray-200 px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        Codes, glossaries, units
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {harmData.rows.map((row, i) => (
                      <tr key={`${row.committeeLabel}-${i}`} className="border-b border-gray-100 last:border-b-0">
                        <td className="px-3 py-2 text-left text-gray-900">{row.committeeLabel}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-900">{row.totalStandards}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{row.productsGoods}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{row.services}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{row.testsAnalysisSampling}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{row.codesGlossariesUnits}</td>
                      </tr>
                    ))}
                    <tr className="bg-gray-50 font-semibold">
                      <td className="px-3 py-2 text-left text-gray-900">Grand total</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{harmData.grandTotal.totalStandards}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{harmData.grandTotal.productsGoods}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{harmData.grandTotal.services}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{harmData.grandTotal.testsAnalysisSampling}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{harmData.grandTotal.codesGlossariesUnits}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="mt-2 text-[11px] text-gray-500">Generated {new Date(harmData.generatedAt).toLocaleString()}</div>
            </div>
          ) : null}
        </section>

        {!loading && !error && data ? (
          <>
            <section className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-3">
              <StatCard label="Avg verification completion (6m)" value={`${data.summary.avgCompletionRate.toFixed(1)}%`} />
              <StatCard label="Current pending verifications" value={data.summary.currentPendingVerifications} />
              <StatCard label="Change requests volume (6m)" value={data.summary.changeRequestsVolume6m} />
            </section>

            <section className="space-y-4">
              <div className="text-sm font-semibold text-gray-900">Frequent HS code changes</div>
              <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                <table className="min-w-full border-separate border-spacing-0">
                  <thead className="bg-gray-50">
                    <tr>
                      {["HS Code", "Changes", "Reason"].map((h) => (
                        <th key={h} className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.frequentHsCodes.map((row) => (
                      <tr key={row.hsCode} className="border-b border-gray-200 last:border-b-0">
                        <td className="px-3 py-2 text-sm font-semibold text-gray-900">{row.hsCode}</td>
                        <td className="px-3 py-2 text-sm text-gray-800">{row.changes}</td>
                        <td className="px-3 py-2 text-sm text-gray-700">{row.topReason}</td>
                      </tr>
                    ))}
                    {data.frequentHsCodes.length === 0 ? (
                      <tr>
                        <td className="px-3 py-4 text-sm text-gray-500" colSpan={3}>
                          No report records found.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}

