"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";

import { apiGet, type TechnicalStructureResponse } from "@/lib/api";

type THCTreeViewProps = {
  className?: string;
  managedThcCodes?: string[];
  selectedTcIds?: string[];
  onSelectTc?: (tcId: string, thcCode: string) => void;
  fetchMode?: "public" | "admin";
};

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

async function fetchTechnicalStructure() {
  return apiGet<TechnicalStructureResponse>("/technical/structure");
}

async function fetchAdminTechnicalStructure(): Promise<TechnicalStructureResponse> {
  const [thcsRes, tcsRes] = await Promise.all([
    fetch("/api/admin/thcs?includeStats=true", { method: "GET", credentials: "include" }),
    fetch("/api/admin/tcs", { method: "GET", credentials: "include" }),
  ]);

  if (!thcsRes.ok || !tcsRes.ok) {
    throw new Error("Failed to load admin technical structure");
  }

  const thcsRaw = (await thcsRes.json().catch(() => [])) as Array<{
    id: string;
    code: string;
    name: string;
    color?: string | null;
  }>;
  const tcsRaw = (await tcsRes.json().catch(() => [])) as Array<{
    id: string;
    code: string;
    name: string;
    thcId: string;
    standardCount?: number;
  }>;

  const tcByThc = new Map<string, TechnicalStructureResponse["items"][number]["technicalCommittees"]>();
  for (const tc of tcsRaw) {
    const rows = tcByThc.get(tc.thcId) ?? [];
    rows.push({
      id: tc.id,
      code: tc.code,
      name: tc.name,
      standardCount: tc.standardCount ?? 0,
      pendingVerificationCount: 0,
      verifiedPercentage: 0,
    });
    tcByThc.set(tc.thcId, rows);
  }

  return {
    items: thcsRaw.map((thc) => ({
      id: thc.id,
      code: thc.code,
      name: thc.name,
      color: thc.color ?? null,
      technicalCommittees: tcByThc.get(thc.id) ?? [],
    })),
  };
}

function verificationBadge(pct: number) {
  if (pct >= 80) return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (pct >= 50) return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-red-200 bg-red-50 text-red-800";
}

export function THCTreeView({
  className,
  managedThcCodes = [],
  selectedTcIds = [],
  onSelectTc,
  fetchMode = "public",
}: THCTreeViewProps) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["technical-structure", fetchMode],
    queryFn: fetchMode === "admin" ? fetchAdminTechnicalStructure : fetchTechnicalStructure,
    staleTime: 60_000,
  });

  const [search, setSearch] = React.useState("");
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const managedSet = React.useMemo(() => new Set(managedThcCodes), [managedThcCodes]);
  const selectedSet = React.useMemo(() => new Set(selectedTcIds), [selectedTcIds]);

  React.useEffect(() => {
    if (!data?.items?.length) return;
    setExpanded((prev) => {
      const next = { ...prev };
      for (const thc of data.items) {
        if (next[thc.id] == null) next[thc.id] = true;
      }
      return next;
    });
  }, [data?.items]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || !data?.items) return data?.items ?? [];
    return data.items
      .map((thc) => {
        const thcMatch = `${thc.code} ${thc.name}`.toLowerCase().includes(q);
        const tcs = thc.technicalCommittees.filter((tc) => `${tc.code} ${tc.name}`.toLowerCase().includes(q));
        if (thcMatch) return thc;
        if (tcs.length > 0) return { ...thc, technicalCommittees: tcs };
        return null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [data?.items, search]);

  const expandAll = () => {
    setExpanded(() => {
      const next: Record<string, boolean> = {};
      for (const thc of filtered) next[thc.id] = true;
      return next;
    });
  };
  const collapseAll = () => {
    setExpanded(() => {
      const next: Record<string, boolean> = {};
      for (const thc of filtered) next[thc.id] = false;
      return next;
    });
  };

  return (
    <section className={cn("rounded-2xl border border-gray-200 bg-gray-50 p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold tracking-wide text-gray-600">ARSO Technical Structure</div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={expandAll}
            className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-100"
          >
            Expand all
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-100"
          >
            Collapse all
          </button>
        </div>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search SHC or TC"
        className="mt-3 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-slate-500"
      />

      <div className="mt-3 max-h-[480px] space-y-2 overflow-auto pr-1">
        {isLoading ? <div className="text-sm text-gray-500">Loading structure...</div> : null}
        {isError ? <div className="text-sm text-red-700">Failed to load structure.</div> : null}
        {!isLoading && !isError && filtered.length === 0 ? <div className="text-sm text-gray-500">No matches.</div> : null}

        {filtered.map((thc) => {
          const isManaged = managedSet.has(thc.code);
          const isOpen = expanded[thc.id] ?? true;
          return (
            <div
              key={thc.id}
              className={cn(
                "rounded-xl border bg-white",
                isManaged ? "border-amber-300 ring-1 ring-amber-200" : "border-gray-200",
              )}
            >
              <button
                type="button"
                onClick={() => setExpanded((prev) => ({ ...prev, [thc.id]: !isOpen }))}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-gray-900">📁 {thc.code} - {thc.name}</div>
                  {isManaged ? <div className="text-[11px] text-amber-700">Managed by you</div> : null}
                </div>
                <span className="text-xs text-gray-500">{thc.technicalCommittees.length} TC(s)</span>
              </button>

              {isOpen ? (
                <div className="space-y-1 border-t border-gray-100 px-2 py-2">
                  {thc.technicalCommittees.length === 0 ? (
                    <div className="px-2 py-1 text-xs text-gray-500">No technical committees listed.</div>
                  ) : (
                    thc.technicalCommittees.map((tc) => {
                      const active = selectedSet.has(tc.id);
                      return (
                        <button
                          key={tc.id}
                          type="button"
                          onClick={() => onSelectTc?.(tc.id, thc.code)}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-2 text-left",
                            active
                              ? "border-slate-600 bg-slate-700 text-white"
                              : "border-gray-200 bg-gray-50 text-gray-800 hover:bg-gray-100",
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">📂 {tc.code} - {tc.name}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold", active ? "border-white/30 bg-white/15 text-white" : "border-gray-200 bg-white text-gray-700")}>
                              {tc.standardCount ?? 0}
                            </span>
                            <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold", active ? "border-white/30 bg-white/15 text-white" : verificationBadge(tc.verifiedPercentage ?? 0))}>
                              {tc.verifiedPercentage ?? 0}%
                            </span>
                            {(tc.pendingVerificationCount ?? 0) > 0 ? (
                              <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold", active ? "border-white/30 bg-white/15 text-white" : "border-amber-200 bg-amber-50 text-amber-800")}>
                                {tc.pendingVerificationCount} pending
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

