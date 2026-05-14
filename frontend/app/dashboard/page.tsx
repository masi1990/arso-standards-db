"use client";

import * as React from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";

import { SearchBar } from "@/components/dashboard/SearchBar";
import { ResultsTable } from "@/components/dashboard/ResultsTable";
import { THCCard, THCCardSkeleton } from "@/components/dashboard/THCCard";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { apiGet, type DashboardResponse, type StandardCategory, type THC } from "@/lib/api";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { useI18n } from "@/lib/i18n/I18nProvider";
import { THCTreeView } from "@/components/technical/THCTreeView";

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

const ReportBuilder = dynamic(() => import("@/components/reports/ReportBuilder").then((m) => m.ReportBuilder), {
  ssr: false,
});

function categoryLabel(cat: StandardCategory) {
  switch (cat) {
    case "Products_Goods":
      return "Products / Goods";
    case "Services":
      return "Services";
    case "Tests_Analysis_Sampling":
      return "Tests / Analysis";
    case "Codes_Glossaries_Units":
      return "Codes / Glossaries";
    default:
      return cat;
  }
}

function categoryButtonTone(key: string) {
  switch (key) {
    case "Products_Goods":
      return {
        active: "bg-blue-600 border border-blue-700 text-white",
        idle: "border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 hover:border-blue-300",
      };
    case "Services":
      return {
        active: "bg-emerald-600 border border-emerald-700 text-white",
        idle: "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:border-emerald-300",
      };
    case "Tests_Analysis_Sampling":
      return {
        active: "bg-amber-600 border border-amber-700 text-white",
        idle: "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 hover:border-amber-300",
      };
    case "Codes_Glossaries_Units":
      return {
        active: "bg-fuchsia-600 border border-fuchsia-700 text-white",
        idle: "border border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 hover:bg-fuchsia-100 hover:border-fuchsia-300",
      };
    default:
      return {
        active: "bg-slate-700 border border-slate-600 text-white",
        idle: "border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 hover:border-gray-300",
      };
  }
}

function buildDashboardUrl(
  params: { thc: string[]; tcId: string[]; category: string; status: string; search: string },
  options?: { forceRefresh?: boolean },
) {
  const qs = new URLSearchParams();
  for (const id of params.thc) qs.append("thc", id);
  for (const id of params.tcId) qs.append("tcId", id);
  if (params.category && params.category !== "all") qs.set("category", params.category);
  if (params.status && params.status !== "all") qs.set("status", params.status);
  if (params.search.trim()) qs.set("search", params.search.trim());
  if (options?.forceRefresh) qs.set("_refresh", "1");
  const s = qs.toString();
  return `/dashboard${s ? `?${s}` : ""}`;
}

function formatMs(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

async function fetchDashboard(
  params: { thc: string[]; tcId: string[]; category: string; status: string; search: string },
  options?: { forceRefresh?: boolean },
) {
  const url = buildDashboardUrl(params, options);
  return apiGet<DashboardResponse>(url);
}

function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-gray-200", className)} aria-hidden />;
}

function SidebarSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading sidebar">
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
        <SkeletonBlock className="h-4 w-32" />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <SkeletonBlock className="h-9" />
          <SkeletonBlock className="h-9" />
          <SkeletonBlock className="h-9" />
          <SkeletonBlock className="h-9" />
        </div>
      </div>
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
        <SkeletonBlock className="h-4 w-28" />
        <div className="mt-3 grid grid-cols-1 gap-2">
          <THCCardSkeleton />
          <THCCardSkeleton />
        </div>
      </div>
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
        <SkeletonBlock className="h-4 w-40" />
        <div className="mt-3 space-y-2">
          <SkeletonBlock className="h-8 w-full" />
          <SkeletonBlock className="h-8 w-full" />
          <SkeletonBlock className="h-8 w-2/3" />
        </div>
      </div>
    </div>
  );
}

function MainSkeleton() {
  return (
    <div className="space-y-3" aria-label="Loading results">
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
        <SkeletonBlock className="h-5 w-48" />
        <div className="mt-4 space-y-2">
          <SkeletonBlock className="h-10 w-full" />
          <SkeletonBlock className="h-10 w-full" />
          <SkeletonBlock className="h-10 w-full" />
          <SkeletonBlock className="h-10 w-full" />
        </div>
      </div>
    </div>
  );
}

function ErrorPanel({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 p-4" role="alert">
      <div className="text-xs font-semibold uppercase tracking-wide text-red-700">{title}</div>
      <div className="mt-2 text-sm text-red-800">{message}</div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className={cn(
            "mt-3 rounded-xl px-3 py-2 text-xs font-semibold",
            "border border-red-200 bg-red-50 text-red-800",
            "hover:bg-red-50 hover:border-red-300",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
          )}
          aria-label="Retry loading dashboard"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

function CategoryPanel({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const i18n = useI18n();
  const categories: Array<{ key: string; label: string }> = [
    { key: "all", label: i18n.t("dashboard.all") },
    { key: "Products_Goods", label: categoryLabel("Products_Goods") },
    { key: "Services", label: categoryLabel("Services") },
    { key: "Tests_Analysis_Sampling", label: categoryLabel("Tests_Analysis_Sampling") },
    { key: "Codes_Glossaries_Units", label: categoryLabel("Codes_Glossaries_Units") },
  ];

  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <div className="text-xs font-semibold tracking-wide text-gray-600">{i18n.t("dashboard.categories")}</div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {categories.map((c) => {
          const active = value === c.key;
          const tone = categoryButtonTone(c.key);
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => onChange(c.key)}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold text-left",
                active ? tone.active : tone.idle,
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-pressed={active}
              aria-label={`Filter category: ${c.label}`}
            >
              {c.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function StatusPanel({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const statuses: Array<{ key: string; label: string }> = [
    { key: "all", label: "All statuses" },
    { key: "APPROVED_PUBLISHED", label: "Approved / published" },
    { key: "UNDER_DEVELOPMENT", label: "Under development" },
  ];
  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <div className="text-xs font-semibold tracking-wide text-gray-600">Status</div>
      <div className="mt-3 grid grid-cols-1 gap-2">
        {statuses.map((s) => {
          const active = value === s.key;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => onChange(s.key)}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold text-left",
                active
                  ? "bg-slate-700 border border-slate-600 text-white"
                  : "border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 hover:border-gray-300",
              )}
              aria-pressed={active}
            >
              {s.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PopularSearches({
  items,
  onPick,
}: {
  items: DashboardResponse["popularSearches"];
  onPick: (term: string) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold tracking-wide text-gray-600">{i18n.t("dashboard.popularSearches")}</div>
        <div className="text-[11px] text-gray-500">{items.length}</div>
      </div>
      {items.length === 0 ? (
        <div className="mt-3 text-xs text-gray-500">{i18n.t("dashboard.noPopularSearches")}</div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {items.slice(0, 12).map((p) => (
            <button
              key={p.term}
              type="button"
              onClick={() => onPick(p.term)}
              className={cn(
                "rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-[11px] font-semibold text-gray-600",
                "hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-label={`Search for ${p.term}`}
            >
              {p.term}
              <span className="ml-2 text-gray-400">{p.count}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ThcGrid({
  thcs,
  selected,
  onToggle,
}: {
  thcs: THC[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  const i18n = useI18n();
  const selectedSet = React.useMemo(() => new Set(selected), [selected]);
  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold tracking-wide text-gray-600">{i18n.t("dashboard.thcCommittees")}</div>
        <div className="text-[11px] text-gray-500">{thcs.length}</div>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2">
        {thcs.map((t) => (
          <THCCard
            key={t.id}
            code={t.code}
            name={t.name}
            color={t.color?.trim() || "bg-slate-600"}
            count={t.standardCount ?? 0}
            selected={selectedSet.has(t.id)}
            onClick={() => onToggle(t.id)}
          />
        ))}
      </div>
    </div>
  );
}

class DashboardErrorBoundary extends React.Component<
  { children: React.ReactNode; fallback?: React.ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: "" };
  static getDerivedStateFromError(err: unknown) {
    const msg = err instanceof Error ? err.message : "Unexpected error";
    return { hasError: true, message: msg };
  }
  render() {
    if (this.state.hasError) {
      return (
        this.props.fallback ?? (
          <ErrorPanel title="Something went wrong" message={this.state.message} />
        )
      );
    }
    return this.props.children;
  }
}

function DashboardPageInner() {
  const auth = useAuth();
  const qc = useQueryClient();
  const i18n = useI18n();

  const [selectedTHC, setSelectedTHC] = React.useState<string[]>([]);
  const [selectedTC, setSelectedTC] = React.useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = React.useState<string>("all");
  const [selectedStatus, setSelectedStatus] = React.useState<string>("all");
  const [searchQuery, setSearchQuery] = React.useState<string>("");
  const [selectedStandards, setSelectedStandards] = React.useState<string[]>([]);
  const [showReportBuilder, setShowReportBuilder] = React.useState<boolean>(false);
  const [isLoading, setIsLoading] = React.useState<boolean>(false);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState<boolean>(false);
  const [nowTs, setNowTs] = React.useState<number>(() => Date.now());

  const dashboardQueryKey = React.useMemo(
    () =>
      ["dashboard", { thc: selectedTHC, tcId: selectedTC, category: selectedCategory, status: selectedStatus, search: searchQuery.trim() }] as const,
    [searchQuery, selectedCategory, selectedStatus, selectedTC, selectedTHC],
  );

  /** Next dashboard refetch should hit the API with cache-busting (see onRefresh). */
  const forceDashboardServerRefreshRef = React.useRef(false);

  const query = useQuery({
    queryKey: dashboardQueryKey,
    queryFn: () => {
      const forceServer = forceDashboardServerRefreshRef.current;
      forceDashboardServerRefreshRef.current = false;
      return fetchDashboard(
        { thc: selectedTHC, tcId: selectedTC, category: selectedCategory, status: selectedStatus, search: searchQuery },
        forceServer ? { forceRefresh: true } : undefined,
      );
    },
    enabled: !auth.loading, // still allows data even if user info is null; auth layer handles redirects
    staleTime: 10_000,
    retry: 1,
  });

  React.useEffect(() => {
    setIsLoading(query.isFetching);
  }, [query.isFetching]);

  const onToggleThc = React.useCallback((id: string) => {
    setSelectedTHC((prev) => {
      const set = new Set(prev);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      return [...set];
    });
  }, []);

  const onSelectStandard = React.useCallback((id: string) => {
    setSelectedStandards((prev) => {
      const set = new Set(prev);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      return [...set];
    });
  }, []);

  const onSearchNow = React.useCallback(() => {
    // Optimistically update the cache to reflect the new "filters" snapshot while fetching.
    qc.setQueryData<DashboardResponse | undefined>(dashboardQueryKey as any, (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        filters: {
          ...prev.filters,
          search: searchQuery.trim() || null,
        },
      };
    });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  }, [dashboardQueryKey, qc, searchQuery]);

  const onRefresh = React.useCallback(() => {
    // fetchQuery() would no-op while data is still within staleTime, so the button felt broken.
    forceDashboardServerRefreshRef.current = true;
    void qc.refetchQueries({ queryKey: dashboardQueryKey });
    void qc.invalidateQueries({ queryKey: ["technical-structure", "public"] });
  }, [qc, dashboardQueryKey]);

  const standards = query.data?.standards ?? [];
  const thcs = query.data?.thcs ?? [];
  const tcs = query.data?.tcs ?? [];
  const popularSearches = query.data?.popularSearches ?? [];
  const expiresAtTs = auth.session?.expiresAt ? Date.parse(auth.session.expiresAt) : NaN;
  const hasExpiry = Number.isFinite(expiresAtTs);
  const expiresInMs = hasExpiry ? Math.max(0, expiresAtTs - nowTs) : null;
  const expiryLine = hasExpiry
    ? `Token expires ${new Date(expiresAtTs).toLocaleString()} (${formatMs(expiresInMs ?? 0)} left)`
    : "Token expiry not available";

  React.useEffect(() => {
    const timer = window.setInterval(() => setNowTs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const userLine = React.useMemo(() => {
    if (auth.loading) return i18n.t("dashboard.loadingSession");
    if (auth.error) return `${i18n.t("dashboard.sessionError")} ${auth.error}`;
    if (!auth.session?.accessToken) return i18n.t("dashboard.notAuthenticated");
    const displayName =
      auth.session.requestName?.trim() ||
      (auth.session.user?.id ? `User ${auth.session.user.id}` : i18n.t("dashboard.authenticated"));
    const sess = auth.session.sessionId ? `${i18n.t("dashboard.session")} ${auth.session.sessionId}` : i18n.t("dashboard.session");
    const country = auth.session.country?.trim() ? ` · ${auth.session.country.trim()}` : "";
    return `${displayName}${country} · ${sess}`;
  }, [
    auth.error,
    auth.loading,
    auth.session?.accessToken,
    auth.session?.country,
    auth.session?.requestName,
    auth.session?.sessionId,
    auth.session?.user?.id,
    i18n,
  ]);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-gray-200 bg-white/95 backdrop-blur shadow-sm">
        <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-3 py-4 pl-2 pr-3 sm:pl-3 sm:pr-4 lg:pl-4 lg:pr-6">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-gray-900">{i18n.t("dashboard.title")}</div>
            <div className="mt-2 inline-flex items-center gap-1 rounded-xl border border-gray-200 bg-gray-50 p-1 text-[11px] font-semibold">
              <span className="rounded-lg bg-white px-2.5 py-1 text-gray-900 shadow-sm">Dashboard</span>
              <a
                href="/"
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-teal-700",
                  "border border-teal-200 bg-teal-50 hover:bg-teal-100 hover:text-teal-800",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300",
                )}
                aria-label="Back to analytics catalogue"
              >
                <span aria-hidden>←</span>
                Back to analytics catalogue
              </a>
            </div>
            <div className="mt-1 text-xs text-gray-500">{userLine}</div>
            <div className="mt-1 text-[11px] text-gray-500">{expiryLine}</div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <a
              href="/#request"
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                "border border-gray-200 bg-gray-50 text-gray-700",
                "hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-label="Request another access token"
            >
              Request token
            </a>
            <button
              type="button"
              onClick={() => setShowReportBuilder(true)}
              disabled={selectedStandards.length === 0}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                selectedStandards.length > 0
                  ? "bg-slate-700 border border-slate-600 text-white"
                  : "border border-gray-200 bg-gray-50 text-gray-500",
                "border hover:bg-slate-600 hover:border-slate-500",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                "disabled:opacity-50 disabled:cursor-not-allowed",
              )}
              aria-label={i18n.t("dashboard.openReportBuilder")}
            >
              {i18n.t("dashboard.buildReport")} ({selectedStandards.length})
            </button>

            <button
              type="button"
              onClick={auth.logout}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                "border border-gray-200 bg-gray-50 text-gray-700",
                "hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-label={i18n.t("dashboard.logout")}
            >
              {i18n.t("dashboard.logout")}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] py-6 pl-2 pr-3 sm:pl-3 sm:pr-4 lg:pl-4 lg:pr-6">
        <div className="mb-4">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            onSearch={onSearchNow}
            isLoading={isLoading}
            placeholder={i18n.t("dashboard.searchPlaceholder")}
          />
        </div>

        {auth.error ? (
          <ErrorPanel title={i18n.t("dashboard.authErrorTitle")} message={auth.error} />
        ) : null}

        {query.isError ? (
          <ErrorPanel
            title={i18n.t("dashboard.loadErrorTitle")}
            message={query.error instanceof Error ? query.error.message : i18n.t("dashboard.unknownError")}
            onRetry={() => query.refetch()}
          />
        ) : null}

        <div
          className={cn(
            "grid grid-cols-1 gap-4",
            sidebarCollapsed ? "xl:grid-cols-[64px_1fr]" : "xl:grid-cols-[320px_1fr]",
          )}
        >
          <aside className="space-y-4">
            <div className="hidden xl:flex">
              <button
                type="button"
                onClick={() => setSidebarCollapsed((v) => !v)}
                className={cn(
                  "inline-flex items-center justify-center rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-700",
                  "hover:bg-gray-100 hover:border-gray-300",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                )}
                aria-label={sidebarCollapsed ? "Expand filters sidebar" : "Collapse filters sidebar"}
                aria-pressed={sidebarCollapsed}
              >
                {sidebarCollapsed ? "Show filters" : "Hide filters"}
              </button>
            </div>

            {sidebarCollapsed ? (
              <div className="hidden xl:block rounded-2xl border border-gray-200 bg-gray-50 p-2">
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(false)}
                  className={cn(
                    "h-10 w-full rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700",
                    "hover:bg-gray-100 hover:border-gray-300",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  )}
                  aria-label="Expand filters sidebar"
                >
                  Filters
                </button>
              </div>
            ) : null}

            {!sidebarCollapsed
              ? query.isLoading
                ? <SidebarSkeleton />
                : (
                    <>
                      <CategoryPanel value={selectedCategory} onChange={setSelectedCategory} />
                      <StatusPanel value={selectedStatus} onChange={setSelectedStatus} />
                      <ThcGrid thcs={thcs} selected={selectedTHC} onToggle={onToggleThc} />
                      <THCTreeView
                        selectedTcIds={selectedTC}
                        onSelectTc={(tcId) => {
                          setSelectedTC((prev) => {
                            const set = new Set(prev);
                            if (set.has(tcId)) set.delete(tcId);
                            else set.add(tcId);
                            return [...set];
                          });
                        }}
                      />
                      <PopularSearches
                        items={popularSearches}
                        onPick={(term) => {
                          // Optimistic: update input immediately.
                          setSearchQuery(term);
                        }}
                      />
                    </>
                  )
              : null}
          </aside>

          <section className="min-w-0">
            {query.isLoading ? (
              <MainSkeleton />
            ) : (
              <ResultsTable
                standards={standards}
                thcs={thcs}
                tcs={tcs}
                selectedStandards={selectedStandards}
                onSelectStandard={onSelectStandard}
                onRefresh={onRefresh}
              />
            )}
          </section>
        </div>
      </main>

      {showReportBuilder ? (
        <ReportBuilder
          standardIds={selectedStandards}
          onClose={() => setShowReportBuilder(false)}
          onComplete={() => {
            setShowReportBuilder(false);
            setSelectedStandards([]);
          }}
        />
      ) : null}
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

export default function DashboardPage() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider redirectOnLogout>
        <DashboardErrorBoundary>
          <div id="main">
            <DashboardPageInner />
          </div>
        </DashboardErrorBoundary>
      </AuthProvider>
    </QueryClientProvider>
  );
}

