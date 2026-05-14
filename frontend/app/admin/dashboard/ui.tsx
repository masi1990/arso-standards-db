"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

export type OverviewStats = {
  totalStandards: number;
  approvedPublishedStandards: number;
  underDevelopmentStandards: number;
  mappedStandardsPct: number; // 0..100
  activeSessionsToday: number;
  reportsGenerated24h: number;
  popularSearches: Array<{ term: string; count: number }>;
};

export type ActivityPoint = { t: string; activeUsers: number; sessions: number };
export type MappingProgressPoint = { t: string; mappedPct: number; mappedCount: number; total: number };
export type TopHsCodePoint = { hsCode: string; searches: number };
export type ReportTrendPoint = { t: string; reports: number; failures: number };

export type AuditLogRow = {
  id: string;
  at: string; // ISO
  actor: string;
  action: string;
  ip?: string | null;
  details?: string | null;
};

export type PendingMappingRow = {
  id: string;
  arsNumber: string;
  title: string;
  category: string;
  suggestedHsCode?: string | null;
  ageDays: number;
};

export type ExpiringSessionRow = {
  id: string;
  user: string;
  expiresAt: string; // ISO
  lastUsedAt?: string | null; // ISO
  ip?: string | null;
};

export type AdminDashboardData = {
  overview: OverviewStats;
  charts: {
    activityTimeline: ActivityPoint[];
    mappingProgress: MappingProgressPoint[];
    topSearchedHsCodes: TopHsCodePoint[];
    reportTrends: ReportTrendPoint[];
  };
  tables: {
    recentAuditLogs: AuditLogRow[];
    pendingMappings: PendingMappingRow[];
    expiringSessions: ExpiringSessionRow[];
  };
};

type LoadState =
  | { status: "loading" }
  | { status: "ready"; data: AdminDashboardData }
  | { status: "error"; message: string };

function fmtInt(n: number) {
  try {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n);
  } catch {
    return String(n);
  }
}

function fmtPct(p: number) {
  const v = Math.max(0, Math.min(100, p));
  try {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(v) + "%";
  } catch {
    return `${v}%`;
  }
}

function fmtTime(iso: string) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(t));
  } catch {
    return new Date(t).toISOString();
  }
}

function daysUntil(iso: string) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const diffMs = t - Date.now();
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    credentials: "include",
    cache: "no-store",
  });

  if (res.status === 401) return { ok: false, status: 401, message: "Unauthorized" };

  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      raw && typeof raw === "object" && ("error" in raw || "message" in raw)
        ? String((raw as any).message ?? (raw as any).error)
        : `Request failed (${res.status})`;
    return { ok: false, status: res.status, message: msg };
  }
  return { ok: true, data: raw as T };
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
}) {
  return (
    <div className="rounded-3xl border border-gray-200 bg-gray-50 p-4">
      <div className="text-xs font-semibold tracking-wide text-gray-600">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-gray-900">{value}</div>
      {sub ? <div className="mt-1 text-xs text-gray-500">{sub}</div> : null}
    </div>
  );
}

function Panel({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-gray-200 bg-gray-50 p-5" aria-label={title}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-gray-900">{title}</div>
        </div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function TableShell({
  columns,
  children,
}: {
  columns: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-gray-200">
      <table className="min-w-full border-separate border-spacing-0">
        <thead>
          <tr className="bg-gray-100">
            {columns.map((c) => (
              <th
                key={c}
                className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500 border-b border-gray-200"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="bg-gray-50">{children}</tbody>
      </table>
    </div>
  );
}

function ActionButton({
  label,
  onClick,
  disabled,
  tone = "sky",
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "sky" | "amber" | "rose";
}) {
  const toneClass =
    tone === "amber"
      ? "bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100 focus-visible:ring-slate-400"
      : tone === "rose"
        ? "bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200 focus-visible:ring-slate-400"
        : "bg-slate-700 border-slate-600 text-white hover:bg-slate-600 hover:border-slate-500 focus-visible:ring-slate-400";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex items-center justify-center rounded-2xl px-3 py-2 text-xs font-semibold border transition-all duration-200 ease-out",
        toneClass,
        "focus:outline-none focus-visible:ring-2",
        "disabled:opacity-60 disabled:cursor-not-allowed",
      )}
    >
      {label}
    </button>
  );
}

export function AdminDashboardClient() {
  const router = useRouter();
  const [state, setState] = React.useState<LoadState>({ status: "loading" });
  const [actionMsg, setActionMsg] = React.useState<string | null>(null);
  const [actionBusy, setActionBusy] = React.useState<null | "import" | "export" | "retention" | "runReports">(null);

  const load = React.useCallback(async () => {
    setState({ status: "loading" });
    const res = await fetchJson<AdminDashboardData>("/api/admin/dashboard", { method: "GET" });
    if (!res.ok) {
      if (res.status === 401) {
        const next = encodeURIComponent("/admin/dashboard");
        router.replace(`/admin/login?next=${next}`);
        return;
      }
      setState({ status: "error", message: `Unable to load dashboard data: ${res.message}` });
      return;
    }
    setActionMsg(null);
    setState({ status: "ready", data: res.data });
  }, [router]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (kind: NonNullable<typeof actionBusy>, url: string) => {
    setActionMsg(null);
    setActionBusy(kind);
    try {
      const res = await fetchJson<{ ok: boolean; message?: string }>(url, { method: "POST" });
      if (!res.ok) {
        if (res.status === 401) {
          const next = encodeURIComponent("/admin/dashboard");
          router.replace(`/admin/login?next=${next}`);
          return;
        }
        setActionMsg(res.message);
        return;
      }
      setActionMsg(res.data.message ?? "Action queued.");
      await load();
    } catch (e) {
      setActionMsg(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setActionBusy(null);
    }
  };

  if (state.status === "loading") {
    return (
      <main className="min-h-screen">
        <div className="mx-auto w-full max-w-7xl px-4 py-10">
          <div className="rounded-3xl border border-gray-200 bg-gray-50 p-6 sm:p-8">
            <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
            <h1 className="mt-2 text-2xl font-semibold text-gray-900">Dashboard</h1>
            <div className="mt-5 flex items-center gap-3 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-700">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-200 border-t-slate-600" aria-hidden />
              Loading admin metrics…
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className="min-h-screen">
        <div className="mx-auto w-full max-w-3xl px-4 py-10">
          <div className="rounded-3xl border border-red-200 bg-red-50 p-6 sm:p-8" role="alert">
            <div className="text-xs font-semibold uppercase tracking-wide text-red-800/80">Error</div>
            <div className="mt-2 text-sm text-red-800">{state.message}</div>
            <div className="mt-4">
              <ActionButton label="Retry" onClick={() => void load()} />
            </div>
          </div>
        </div>
      </main>
    );
  }

  const data = state.data;

  return (
    <main className="min-h-screen">
      <div className="mx-auto w-full max-w-7xl px-4 py-8">
        <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
            <h1 className="mt-2 text-2xl font-semibold text-gray-900">Dashboard</h1>
            <div className="mt-1 text-xs text-gray-500">
              Live data • Rate-limited • Brute-force protected • Session-managed
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              label={actionBusy === "import" ? "Importing…" : "Import new tariff data"}
              onClick={() => void runAction("import", "/api/admin/tariff/import")}
              disabled={actionBusy != null}
              tone="amber"
            />
            <ActionButton
              label={actionBusy === "export" ? "Exporting…" : "Export audit logs"}
              onClick={() => void runAction("export", "/api/admin/audit/export")}
              disabled={actionBusy != null}
            />
            <ActionButton
              label={actionBusy === "retention" ? "Running…" : "Trigger data retention"}
              onClick={() => void runAction("retention", "/api/admin/retention/run")}
              disabled={actionBusy != null}
              tone="rose"
            />
            <ActionButton
              label={actionBusy === "runReports" ? "Running…" : "Run reports"}
              onClick={() => void runAction("runReports", "/api/admin/reports/run")}
              disabled={actionBusy != null}
            />
          </div>
        </header>

        {actionMsg ? (
          <div className="mb-5 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-700" role="status">
            {actionMsg}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
          <StatCard label="Total standards" value={fmtInt(data.overview.totalStandards)} sub="All categories" />
          <StatCard
            label="Approved / published"
            value={fmtInt(data.overview.approvedPublishedStandards)}
            sub="Status-separated metric"
          />
          <StatCard
            label="Under development"
            value={fmtInt(data.overview.underDevelopmentStandards)}
            sub="Status-separated metric"
          />
          <StatCard
            label="Mapped standards (%)"
            value={fmtPct(data.overview.mappedStandardsPct)}
            sub="Coverage of HS mappings"
          />
          <StatCard label="Active sessions today" value={fmtInt(data.overview.activeSessionsToday)} sub="Unique activity" />
          <StatCard
            label="Reports generated (24h)"
            value={fmtInt(data.overview.reportsGenerated24h)}
            sub="Success + retries excluded"
          />
          <StatCard
            label="Popular searches"
            value={fmtInt(data.overview.popularSearches.length)}
            sub={data.overview.popularSearches[0] ? `Top: ${data.overview.popularSearches[0].term}` : "—"}
          />
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Panel title="User activity timeline" right={<div className="text-[11px] text-gray-500">Last 7 days</div>}>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.charts.activityTimeline}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="t" stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} />
                  <YAxis stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: 12 }} />
                  <Legend />
                  <Line type="monotone" dataKey="activeUsers" name="Active users" stroke="#7dd3fc" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="sessions" name="Sessions" stroke="#fbbf24" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel title="Standards mapping progress" right={<div className="text-[11px] text-gray-500">Mapped %</div>}>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.charts.mappingProgress}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="t" stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} />
                  <YAxis stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} domain={[0, 100]} />
                  <Tooltip contentStyle={{ background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: 12 }} />
                  <Area type="monotone" dataKey="mappedPct" name="Mapped %" stroke="#34d399" fill="rgba(52,211,153,0.18)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel title="Top searched HS codes" right={<div className="text-[11px] text-gray-500">Searches</div>}>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.topSearchedHsCodes}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="hsCode" stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} />
                  <YAxis stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: 12 }} />
                  <Bar dataKey="searches" name="Searches" fill="rgba(125, 211, 252, 0.55)" stroke="rgba(125,211,252,0.9)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel title="Report generation trends" right={<div className="text-[11px] text-gray-500">Reports / failures</div>}>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.charts.reportTrends}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="t" stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} />
                  <YAxis stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: 12 }} />
                  <Legend />
                  <Line type="monotone" dataKey="reports" name="Reports" stroke="#7dd3fc" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="failures" name="Failures" stroke="#fb7185" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-3">
          <Panel title="Recent audit logs" right={<div className="text-[11px] text-gray-500">Latest events</div>}>
            <TableShell columns={["Time", "Actor", "Action", "IP", "Details"]}>
              {data.tables.recentAuditLogs.slice(0, 7).map((r) => (
                <tr key={r.id} className="border-b border-gray-200 last:border-b-0">
                  <td className="px-3 py-2 text-xs text-gray-700">{fmtTime(r.at)}</td>
                  <td className="px-3 py-2 text-xs font-semibold text-gray-800">{r.actor}</td>
                  <td className="px-3 py-2 text-xs text-gray-700">{r.action}</td>
                  <td className="px-3 py-2 text-xs text-gray-500">{r.ip ?? "—"}</td>
                  <td className="px-3 py-2 text-xs text-gray-500">{r.details ?? "—"}</td>
                </tr>
              ))}
            </TableShell>
          </Panel>

          <Panel title="Pending mappings" right={<div className="text-[11px] text-gray-500">Needs review</div>}>
            <TableShell columns={["ARS", "Title", "Category", "Suggested HS", "Age"]}>
              {data.tables.pendingMappings.slice(0, 7).map((r) => (
                <tr key={r.id} className="border-b border-gray-200 last:border-b-0">
                  <td className="px-3 py-2 text-xs font-semibold text-gray-800">{r.arsNumber}</td>
                  <td className="px-3 py-2 text-xs text-gray-700">{r.title}</td>
                  <td className="px-3 py-2 text-xs text-gray-500">{r.category}</td>
                  <td className="px-3 py-2 text-xs text-gray-700">{r.suggestedHsCode ?? "—"}</td>
                  <td className="px-3 py-2 text-xs text-gray-500">{r.ageDays}d</td>
                </tr>
              ))}
            </TableShell>
          </Panel>

          <Panel title="Expiring sessions" right={<div className="text-[11px] text-gray-500">Next 24h</div>}>
            <TableShell columns={["User", "Expires", "In", "Last used", "IP"]}>
              {data.tables.expiringSessions.slice(0, 7).map((r) => {
                const inDays = daysUntil(r.expiresAt);
                const inLabel = inDays == null ? "—" : inDays <= 0 ? "Today" : `${inDays}d`;
                return (
                  <tr key={r.id} className="border-b border-gray-200 last:border-b-0">
                    <td className="px-3 py-2 text-xs font-semibold text-gray-800">{r.user}</td>
                    <td className="px-3 py-2 text-xs text-gray-700">{fmtTime(r.expiresAt)}</td>
                    <td className="px-3 py-2 text-xs text-gray-500">{inLabel}</td>
                    <td className="px-3 py-2 text-xs text-gray-500">{r.lastUsedAt ? fmtTime(r.lastUsedAt) : "—"}</td>
                    <td className="px-3 py-2 text-xs text-gray-500">{r.ip ?? "—"}</td>
                  </tr>
                );
              })}
            </TableShell>
          </Panel>
        </div>

        <footer className="mt-6 text-xs text-gray-500">
          If the admin API returns `401`, this page will redirect to `\u002Fadmin\u002Flogin`.
        </footer>
      </div>
    </main>
  );
}

