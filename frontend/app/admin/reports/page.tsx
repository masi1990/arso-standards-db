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

