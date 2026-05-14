"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { StandardForm } from "@/components/standards/StandardForm";

type AdminRole = "SUPER_ADMIN" | "STANDARD_MANAGER" | "TC_MANAGER";
type StandardStatus = "APPROVED_PUBLISHED" | "UNDER_DEVELOPMENT";

type StandardRow = {
  id: string;
  arsNumber: string;
  titleEn: string;
  category: string;
  year: number;
  thcId: string;
  tcId: string | null;
  status: StandardStatus;
  isVerified: boolean;
  hsMappings?: Array<{
    isVerified: boolean;
    isPrimary: boolean;
    hsCode: string;
    tariffLine?: { heading?: string | null } | null;
  }>;
  thc: { id: string; code: string; name: string };
  tc: { id: string; code: string; name: string } | null;
};

type ManagedTcRow = { id: string };

type TcOptionRow = { id: string; code: string; name: string };

type ListResponse = {
  total: number;
  page: number;
  limit: number;
  items: StandardRow[];
};

type CreateStandardFormState = {
  arsNumber: string;
  titleEn: string;
  thcId: string;
  tcId: string | null;
  category: string;
  status: StandardStatus;
  year: number;
  version: string;
  isVerified: boolean;
  hsMappings: Array<{ hsHeading: string; hsCode: string; isPrimary: boolean }>;
};

async function fetchJson<T>(url: string) {
  const res = await fetch(url, { method: "GET", credentials: "include", headers: { "Content-Type": "application/json" } });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? json?.message ?? `Failed (${res.status})`);
  return json as T;
}

async function deleteStandard(id: string) {
  const res = await fetch(`/api/admin/standards/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? json?.message ?? `Failed (${res.status})`);
  return json;
}

type StandardsListView = "all" | "product_no_hs";

function buildUrl(params: {
  search: string;
  category: string;
  status: string;
  page: number;
  limit: number;
  listView: StandardsListView;
}) {
  const qs = new URLSearchParams();
  if (params.search.trim()) qs.set("search", params.search.trim());
  if (params.listView === "product_no_hs") {
    qs.set("category", "Products_Goods");
    qs.set("productNoActiveHsMapping", "true");
  } else if (params.category !== "all") {
    qs.set("category", params.category);
  }
  if (params.status !== "all") qs.set("status", params.status);
  qs.set("page", String(params.page));
  qs.set("limit", String(params.limit));
  return `/api/admin/standards?${qs.toString()}`;
}

async function createStandard(input: CreateStandardFormState) {
  const res = await fetch("/api/admin/standards", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? json?.message ?? `Failed (${res.status})`);
  return json as { id: string };
}

function formatHeadingFromDigits(digits4: string): string {
  const d = String(digits4 ?? "").replace(/\D/g, "").slice(0, 4);
  if (d.length !== 4) return "";
  return `${d.slice(0, 2)}.${d.slice(2, 4)}`;
}

const STANDARDS_CSV_IMPORT_DRAFT_KEY = "standardsCsvImportDraft";

export default function StandardsListClient({ role }: { role: AdminRole }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [listView, setListView] = React.useState<StandardsListView>("all");
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(25);
  const [deleteId, setDeleteId] = React.useState<string | null>(null);
  const defaultYear = React.useMemo(() => new Date().getUTCFullYear(), []);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [createSaving, setCreateSaving] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [createSuccessMsg, setCreateSuccessMsg] = React.useState<string | null>(null);
  const [createForm, setCreateForm] = React.useState<CreateStandardFormState>({
    arsNumber: "",
    titleEn: "",
    thcId: "",
    tcId: null,
    category: "Products_Goods",
    status: "UNDER_DEVELOPMENT",
    year: defaultYear,
    version: "",
    isVerified: false,
    hsMappings: [],
  });

  // HS mapping picker state (inside "New Standard" modal)
  const [draftHsHeading, setDraftHsHeading] = React.useState("");
  const [draftHsCode, setDraftHsCode] = React.useState("");

  type TariffHeadingOption = string | { heading: string; description?: string | null };
  type TariffHeadingResponse = TariffHeadingOption[];
  type TariffLineOption = { hsCode: string; description: string | null };

  const tariffHeadingsQuery = useQuery({
    queryKey: ["admin-tariff-headings"],
    queryFn: () => fetchJson<TariffHeadingResponse>("/api/admin/tariff/headings"),
    staleTime: 60_000,
    enabled: createOpen,
  });

  const tariffLinesQuery = useQuery({
    queryKey: ["admin-tariff-lines", draftHsHeading],
    queryFn: () => fetchJson<TariffLineOption[]>(`/api/admin/tariff/lines?heading=${encodeURIComponent(draftHsHeading)}`),
    staleTime: 60_000,
    enabled: createOpen && draftHsHeading.trim().length > 0,
  });

  const normalizedTariffHeadings = React.useMemo(
    () =>
      (tariffHeadingsQuery.data ?? [])
        .map((item) => {
          if (typeof item === "string") {
            return { value: item, label: item };
          }
          const value = item?.heading?.trim() ?? "";
          if (!value) return null;
          const description = item?.description?.trim();
          return {
            value,
            label: description ? `${value} - ${description}` : value,
          };
        })
        .filter((x): x is { value: string; label: string } => Boolean(x)),
    [tariffHeadingsQuery.data],
  );

  const canCreate = role === "SUPER_ADMIN" || role === "STANDARD_MANAGER" || role === "TC_MANAGER";
  const managedTcsQuery = useQuery({
    queryKey: ["admin-managed-tcs-for-standards"],
    queryFn: () => fetchJson<ManagedTcRow[]>("/api/admin/tcs"),
    staleTime: 20_000,
    enabled: role === "TC_MANAGER",
  });
  const managedTcIds = React.useMemo(() => new Set((managedTcsQuery.data ?? []).map((t) => t.id)), [managedTcsQuery.data]);

  const csvTcsQuery = useQuery({
    queryKey: ["admin-tcs-csv-options"],
    queryFn: () => fetchJson<TcOptionRow[]>("/api/admin/tcs"),
    staleTime: 20_000,
    enabled: canCreate,
  });
  const [bulkCsvTcId, setBulkCsvTcId] = React.useState("");
  const [csvBusy, setCsvBusy] = React.useState<"template" | "export" | "import" | null>(null);
  const [csvMsg, setCsvMsg] = React.useState<string | null>(null);
  const [csvErr, setCsvErr] = React.useState<string | null>(null);
  const csvFileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!canCreate) return;
    const list = csvTcsQuery.data ?? [];
    if (role === "TC_MANAGER" && list.length === 1 && !bulkCsvTcId) {
      setBulkCsvTcId(list[0]!.id);
    }
  }, [canCreate, role, csvTcsQuery.data, bulkCsvTcId]);

  const query = useQuery({
    queryKey: ["admin-standards", { search, category, status, page, limit, listView }],
    queryFn: () => fetchJson<ListResponse>(buildUrl({ search, category, status, page, limit, listView })),
    staleTime: 20_000,
  });

  const deleteMutation = useMutation({
    mutationFn: deleteStandard,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-standards"] });
      setDeleteId(null);
    },
  });

  const downloadCsvGet = React.useCallback(async (url: string) => {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      throw new Error(
        json && typeof json === "object" && ("error" in json || "message" in json)
          ? String((json as { message?: string; error?: string }).message ?? (json as { error?: string }).error)
          : `Failed (${res.status})`,
      );
    }
    const blob = await res.blob();
    const cd = res.headers.get("Content-Disposition");
    let filename = "download.csv";
    const m = cd?.match(/filename="([^"]+)"/);
    if (m?.[1]) filename = m[1];
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(href);
  }, []);

  const runCsvTemplate = React.useCallback(async () => {
    if (!bulkCsvTcId) return;
    setCsvErr(null);
    setCsvMsg(null);
    setCsvBusy("template");
    try {
      await downloadCsvGet(`/api/admin/tcs/${encodeURIComponent(bulkCsvTcId)}/standards-csv/template`);
    } catch (e) {
      setCsvErr(e instanceof Error ? e.message : "Download failed");
    } finally {
      setCsvBusy(null);
    }
  }, [bulkCsvTcId, downloadCsvGet]);

  const runCsvExport = React.useCallback(async () => {
    if (!bulkCsvTcId) return;
    setCsvErr(null);
    setCsvMsg(null);
    setCsvBusy("export");
    try {
      await downloadCsvGet(`/api/admin/tcs/${encodeURIComponent(bulkCsvTcId)}/standards-csv/export`);
    } catch (e) {
      setCsvErr(e instanceof Error ? e.message : "Export failed");
    } finally {
      setCsvBusy(null);
    }
  }, [bulkCsvTcId, downloadCsvGet]);

  const runCsvImport = React.useCallback(
    async (file: File) => {
      if (!bulkCsvTcId) return;
      setCsvErr(null);
      setCsvMsg(null);
      setCsvBusy("import");
      try {
        const text = await file.text();
        const tc = (csvTcsQuery.data ?? []).find((t) => t.id === bulkCsvTcId);
        sessionStorage.setItem(
          STANDARDS_CSV_IMPORT_DRAFT_KEY,
          JSON.stringify({ tcId: bulkCsvTcId, tcCode: tc?.code, csv: text }),
        );
        router.push(`/admin/standards/import-preview?tcId=${encodeURIComponent(bulkCsvTcId)}`);
      } catch (e) {
        setCsvErr(e instanceof Error ? e.message : "Could not read file");
      } finally {
        setCsvBusy(null);
        if (csvFileInputRef.current) csvFileInputRef.current.value = "";
      }
    },
    [bulkCsvTcId, csvTcsQuery.data, router],
  );

  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const requiresHsMapping = createForm.category === "Products_Goods";

  return (
    <main className="min-h-screen">
      <div className="mx-0 w-full max-w-[1900px] px-2 py-8">
        <header className="mb-4 flex items-end justify-between">
          <div>
            <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
            <h1 className="mt-1 text-2xl font-semibold text-gray-900">Standards</h1>
          </div>
          {canCreate ? (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setCreateSaving(false);
                setCreateForm({
                  arsNumber: "",
                  titleEn: "",
                  thcId: "",
                  tcId: null,
                  category: "Products_Goods",
                  status: "UNDER_DEVELOPMENT",
                  year: defaultYear,
                  version: "",
                  isVerified: false,
                  hsMappings: [],
                });
                setDraftHsHeading("");
                setDraftHsCode("");
                setCreateOpen(true);
              }}
              className="rounded-xl border border-slate-600 bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600"
            >
              New Standard
            </button>
          ) : null}
        </header>

        {createSuccessMsg ? (
          <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
            {createSuccessMsg}
          </div>
        ) : null}

        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Standards list view">
          <button
            type="button"
            role="tab"
            aria-selected={listView === "all"}
            onClick={() => {
              setListView("all");
              setPage(1);
            }}
            className={
              listView === "all"
                ? "rounded-xl border border-slate-600 bg-slate-700 px-3 py-2 text-xs font-semibold text-white"
                : "rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100"
            }
          >
            All standards
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listView === "product_no_hs"}
            onClick={() => {
              setListView("product_no_hs");
              setCategory("Products_Goods");
              setPage(1);
            }}
            className={
              listView === "product_no_hs"
                ? "rounded-xl border border-slate-600 bg-slate-700 px-3 py-2 text-xs font-semibold text-white"
                : "rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100"
            }
          >
            Products / goods — no active HS mapping
          </button>
        </div>

        {listView === "product_no_hs" ? (
          <p className="mb-4 text-xs text-gray-600">
            Product (goods) standards with no current HS tariff line linked yet. Open a row and use <span className="font-semibold">Tariff</span>{" "}
            to add HS codes.
          </p>
        ) : null}

        <section className="mb-4 rounded-2xl border border-gray-200 bg-gray-50 p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search ARS number or title"
              className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
            />
            <select
              value={listView === "product_no_hs" ? "Products_Goods" : category}
              disabled={listView === "product_no_hs"}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500"
            >
              <option value="all">All categories</option>
              <option value="Products_Goods">Products / Goods</option>
              <option value="Services">Services</option>
              <option value="Tests_Analysis_Sampling">Tests / Analysis</option>
              <option value="Codes_Glossaries_Units">Codes / Glossaries</option>
            </select>
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All statuses</option>
              <option value="APPROVED_PUBLISHED">Approved &amp; published</option>
              <option value="UNDER_DEVELOPMENT">Under development</option>
            </select>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
            >
              <option value={10}>10 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
            </select>
            <div className="flex items-center text-sm text-gray-600">{total} result(s)</div>
          </div>
        </section>

        {canCreate ? (
          <section className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-sm font-semibold text-slate-900">Bulk CSV for one technical committee</div>
            <p className="mt-1 text-xs text-slate-600">
              Choose a TC first. Template and import apply only to that TC (SHS and TC are set automatically). Use export to download existing standards for the same TC.
            </p>
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-slate-600">
              <li>
                Import CSV opens a review page: edit rows, choose which rows to apply, then confirm. Download the template: the file starts with{" "}
                <span className="font-mono text-[11px]">#</span> comment lines explaining categories, status, mark verified, and how to list multiple HS codes (
                <span className="font-mono text-[11px]">|</span>, <span className="font-mono text-[11px]">;</span>, or comma).
              </li>
              <li>
                Categories: <span className="font-mono text-[11px]">Products_Goods</span>, <span className="font-mono text-[11px]">Services</span>,{" "}
                <span className="font-mono text-[11px]">Tests_Analysis_Sampling</span>, <span className="font-mono text-[11px]">Codes_Glossaries_Units</span>.
              </li>
              <li>
                Status: <span className="font-mono text-[11px]">UNDER_DEVELOPMENT</span> or <span className="font-mono text-[11px]">APPROVED_PUBLISHED</span>. Mark verified:{" "}
                <span className="font-mono text-[11px]">true</span>/<span className="font-mono text-[11px]">false</span> (HS codes must exist in the tariff table).
              </li>
            </ul>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
              <div className="min-w-[220px] flex-1">
                <label className="text-xs font-semibold text-slate-600" htmlFor="bulk-csv-tc">
                  Technical committee
                </label>
                <select
                  id="bulk-csv-tc"
                  value={bulkCsvTcId}
                  onChange={(e) => {
                    setBulkCsvTcId(e.target.value);
                    setCsvErr(null);
                    setCsvMsg(null);
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select TC…</option>
                  {(csvTcsQuery.data ?? []).map((tc) => (
                    <option key={tc.id} value={tc.id}>
                      {tc.code} — {tc.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!bulkCsvTcId || csvBusy !== null}
                  onClick={() => void runCsvTemplate()}
                  className="rounded-xl border border-slate-600 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  {csvBusy === "template" ? "…" : "Download template"}
                </button>
                <button
                  type="button"
                  disabled={!bulkCsvTcId || csvBusy !== null}
                  onClick={() => void runCsvExport()}
                  className="rounded-xl border border-slate-600 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  {csvBusy === "export" ? "…" : "Export TC standards"}
                </button>
                <input
                  ref={csvFileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void runCsvImport(f);
                  }}
                />
                <button
                  type="button"
                  disabled={!bulkCsvTcId || csvBusy !== null}
                  onClick={() => csvFileInputRef.current?.click()}
                  className="rounded-xl border border-slate-700 bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-600 disabled:opacity-50"
                >
                  {csvBusy === "import" ? "…" : "Import CSV"}
                </button>
              </div>
            </div>
            {csvErr ? (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{csvErr}</div>
            ) : null}
            {csvMsg ? (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{csvMsg}</div>
            ) : null}
          </section>
        ) : null}

        <section className="rounded-2xl border border-gray-200 bg-white">
          <div className="overflow-x-auto pb-2">
            <table className="min-w-[1600px] border-separate border-spacing-0">
              <thead className="bg-gray-50">
                <tr>
                  {["ARS #", "Title", "Category", "Status", "HS code heading", "HS code", "status", "Year", "SHS", "TC", "Actions"].map((h) => {
                    const isTitle = h === "Title";
                    return (
                      <th
                        key={h}
                        className={
                          "border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500" +
                          (isTitle ? " min-w-[420px] w-[420px] max-w-[420px]" : "")
                        }
                      >
                        {h}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {query.isLoading ? (
                  <tr>
                    <td colSpan={11} className="px-3 py-8 text-center text-sm text-gray-500">
                      Loading...
                    </td>
                  </tr>
                ) : query.isError ? (
                  <tr>
                    <td colSpan={11} className="px-3 py-8 text-center text-sm text-red-700">
                      {query.error instanceof Error ? query.error.message : "Failed to load standards."}
                    </td>
                  </tr>
                ) : (query.data?.items.length ?? 0) === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-3 py-8 text-center text-sm text-gray-500">
                      No standards found.
                    </td>
                  </tr>
                ) : (
                  (query.data?.items ?? []).map((row) => (
                    <tr key={row.id} className="border-b border-gray-200 last:border-b-0">
                      <td className="px-3 py-2 text-sm font-semibold text-gray-900">
                        {(() => {
                          const isUnderDevelopmentArs =
                            row.arsNumber.startsWith("UNDER-DEVELOPMENT-") || row.arsNumber.startsWith("DRAFT-");
                          if (!isUnderDevelopmentArs) return row.arsNumber;
                          return (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{row.arsNumber}</span>
                              <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                                Under development
                              </span>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-700 min-w-[420px] w-[420px] max-w-[420px] whitespace-normal break-words">
                        {row.titleEn}
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-700">{row.category}</td>
                      <td className="px-3 py-2 text-sm text-gray-700">
                        {row.status === "APPROVED_PUBLISHED" ? "Approved & published" : "Under development"}
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-700">
                        {(() => {
                          const mappings = row.hsMappings ?? [];
                          const headings = [...new Set(
                            mappings
                              .map((m) => m.tariffLine?.heading ?? formatHeadingFromDigits(m.hsCode))
                              .filter((h) => Boolean(h)),
                          )] as string[];

                          if (headings.length === 0) return <span className="text-gray-400">-</span>;
                          return (
                            <div className="flex flex-wrap gap-1">
                              {headings.map((h) => (
                                <span key={h} className="inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-semibold text-gray-700">
                                  {h}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-700">
                        {(() => {
                          const mappings = row.hsMappings ?? [];
                          if (mappings.length === 0) return <span className="text-gray-400">-</span>;
                          const sorted = [...mappings].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
                          return (
                            <div className="flex flex-wrap gap-1">
                              {sorted.map((m) => (
                                <span
                                  key={m.hsCode}
                                  className={
                                    m.isPrimary
                                      ? "inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-800"
                                      : "inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-semibold text-gray-700"
                                  }
                                >
                                  {m.hsCode}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-700">
                        {(() => {
                          const mappings = row.hsMappings ?? [];
                          if (mappings.length > 0) {
                            const allVerified = mappings.every((m) => m.isVerified);
                            return allVerified ? (
                              <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                                Verified
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-800">
                                Not verified
                              </span>
                            );
                          }

                          return row.isVerified ? (
                            <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                              Verified
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-800">
                              Not verified
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-700">{row.year}</td>
                      <td className="px-3 py-2 text-sm text-gray-700">{row.thc.code}</td>
                      <td className="px-3 py-2 text-sm text-gray-700">{row.tc?.code ?? "-"}</td>
                      <td className="px-3 py-2 text-sm">
                        <div className="flex justify-end gap-2">
                          {(() => {
                            const canMutateRow = role !== "TC_MANAGER" || (row.tcId != null && managedTcIds.has(row.tcId));
                            return (
                              <Link
                                href={`/admin/standards/${row.id}/edit`}
                                className={canMutateRow
                                  ? "rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                                  : "rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs font-semibold text-gray-400 pointer-events-none"}
                              >
                                Edit
                              </Link>
                            );
                          })()}
                          <Link
                            href={`/admin/standards/${row.id}/tariff-details`}
                            className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                          >
                            Tariff details
                          </Link>
                          {(role === "SUPER_ADMIN" || role === "STANDARD_MANAGER" || (role === "TC_MANAGER" && row.tcId != null && managedTcIds.has(row.tcId))) ? (
                            <button
                              type="button"
                              onClick={() => setDeleteId(row.id)}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                            >
                              Delete
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-gray-200 px-3 py-3">
            <div className="text-xs text-gray-500">
              Page {page} of {totalPages}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 disabled:opacity-50"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>

      {deleteId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Confirm delete">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-lg">
            <h2 className="text-lg font-semibold text-gray-900">Delete standard?</h2>
            <p className="mt-2 text-sm text-gray-600">This removes the standard and its HS mappings. This cannot be undone.</p>
            {deleteMutation.error ? (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                {deleteMutation.error instanceof Error ? deleteMutation.error.message : "Delete failed."}
              </div>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteId(null);
                  deleteMutation.reset();
                }}
                className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleteId)}
                className="rounded-xl border border-rose-600 bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-600 disabled:opacity-60"
              >
                {deleteMutation.isPending ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {createOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Create standard">
          <div className="w-full max-w-3xl overflow-hidden rounded-3xl border border-gray-200 bg-white p-6 shadow-lg">
            <header className="mb-4">
              <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
              <h2 className="mt-1 text-xl font-semibold text-gray-900">Create Standard</h2>
            </header>

            <StandardForm
              value={{
                arsNumber: createForm.arsNumber,
                titleEn: createForm.titleEn,
                thcId: createForm.thcId,
                tcId: createForm.tcId,
              }}
              onChange={(next) => setCreateForm((prev) => ({ ...prev, ...next }))}
              fetchMode="admin"
            />
            <p className="mt-2 text-xs text-gray-600">
              Leave ARS Number empty for standards under development. A temporary under-development ARS will be generated automatically, and you
              can update it later when the official ARS number is issued.
            </p>

            <div className="mt-4 rounded-2xl border border-gray-200 bg-gray-50 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-gray-900">HS mapping</div>
                  <div className="text-xs text-gray-600">
                    {requiresHsMapping ? "Required for Products / Goods standards." : "Optional (only required for Products / Goods)."}
                  </div>
                </div>
                <div className="text-xs text-gray-500">{createForm.hsMappings.length} mapping(s)</div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs text-gray-600">
                  HS code heading
                  <select
                    value={draftHsHeading}
                    onChange={(e) => {
                      setDraftHsHeading(e.target.value);
                      setDraftHsCode("");
                    }}
                    className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                    disabled={!requiresHsMapping || tariffHeadingsQuery.isLoading}
                  >
                    <option value="">Select heading</option>
                    {normalizedTariffHeadings.map((h) => (
                      <option key={h.value} value={h.value}>
                        {h.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs text-gray-600">
                  HS code
                  <select
                    value={draftHsCode}
                    onChange={(e) => setDraftHsCode(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                    disabled={!requiresHsMapping || !draftHsHeading || tariffLinesQuery.isLoading}
                  >
                    <option value="">Select HS code</option>
                    {(tariffLinesQuery.data ?? []).map((opt) => (
                      <option key={opt.hsCode} value={opt.hsCode}>
                        {opt.hsCode}
                        {opt.description ? ` - ${opt.description}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!requiresHsMapping || !draftHsHeading || !draftHsCode || createSaving}
                  onClick={() => {
                    if (!draftHsHeading || !draftHsCode) return;
                    setCreateForm((prev) => {
                      const exists = prev.hsMappings.some((m) => m.hsCode === draftHsCode);
                      if (exists) return prev;
                      const isPrimary = prev.hsMappings.length === 0;
                      return {
                        ...prev,
                        hsMappings: [...prev.hsMappings, { hsHeading: draftHsHeading, hsCode: draftHsCode, isPrimary }],
                      };
                    });
                    setDraftHsCode("");
                  }}
                  className="rounded-xl border border-slate-600 bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-600 disabled:opacity-60"
                >
                  Add HS mapping
                </button>
                <button
                  type="button"
                  disabled={createForm.hsMappings.length === 0}
                  onClick={() => setCreateForm((p) => ({ ...p, hsMappings: [] }))}
                  className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                >
                  Clear mappings
                </button>
              </div>

              {createForm.hsMappings.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {createForm.hsMappings.map((m) => (
                    <span
                      key={m.hsCode}
                      className={m.isPrimary ? "inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-800" : "inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-semibold text-gray-600"}
                    >
                      {m.hsCode}
                      {m.isPrimary ? <span className="ml-1 text-[10px] text-slate-600">(Primary)</span> : null}
                      <button
                        type="button"
                        aria-label={`Remove HS mapping ${m.hsCode}`}
                        className="ml-2 rounded-full px-1 text-[11px] font-semibold text-gray-500 hover:text-gray-700"
                        onClick={() => {
                          setCreateForm((prev) => {
                            const next = prev.hsMappings.filter((x) => x.hsCode !== m.hsCode);
                            if (next.length > 0 && !next.some((x) => x.isPrimary)) {
                              next[0] = { ...next[0], isPrimary: true };
                            }
                            return { ...prev, hsMappings: next };
                          });
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <div className="mt-3 text-xs text-gray-500">No HS mappings added yet.</div>
              )}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="text-xs text-gray-600">
                Category
                <select
                  value={createForm.category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setCreateForm((p) => ({
                      ...p,
                      category: nextCat,
                      hsMappings: nextCat === "Products_Goods" ? p.hsMappings : [],
                      isVerified: nextCat === "Products_Goods" ? p.isVerified : false,
                    }));
                    if (nextCat !== "Products_Goods") {
                      setDraftHsHeading("");
                      setDraftHsCode("");
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="Products_Goods">Products / Goods</option>
                  <option value="Services">Services</option>
                  <option value="Tests_Analysis_Sampling">Tests / Analysis</option>
                  <option value="Codes_Glossaries_Units">Codes / Glossaries</option>
                </select>
              </label>

              <label className="text-xs text-gray-600">
                Status
                <select
                  value={createForm.status}
                  onChange={(e) => setCreateForm((p) => ({ ...p, status: e.target.value as StandardStatus }))}
                  className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="UNDER_DEVELOPMENT">Under development</option>
                  <option value="APPROVED_PUBLISHED">Approved &amp; published</option>
                </select>
              </label>

              <label className="text-xs text-gray-600">
                Year
                <input
                  type="number"
                  value={createForm.year}
                  onChange={(e) => setCreateForm((p) => ({ ...p, year: Number(e.target.value) }))}
                  className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                />
              </label>

              <label className="text-xs text-gray-600">
                Version
                <input
                  value={createForm.version}
                  onChange={(e) => setCreateForm((p) => ({ ...p, version: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                />
              </label>
            </div>
            <label className="mt-3 flex items-center gap-2 text-xs text-gray-700">
              <input
                type="checkbox"
                checked={createForm.isVerified}
                onChange={(e) => setCreateForm((p) => ({ ...p, isVerified: e.target.checked }))}
                className="h-4 w-4 rounded border-gray-300"
                disabled={!requiresHsMapping}
              />
              Verified badge (HS mapping verified for heading, description, unit and time frame)
            </label>

            {createError ? (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{createError}</div>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCreateOpen(false);
                  setCreateError(null);
                  setCreateSuccessMsg(null);
                  setCreateSaving(false);
                }}
                className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={createSaving}
                onClick={async () => {
                  setCreateSaving(true);
                  setCreateError(null);
                  try {
                    const created = await createStandard(createForm);
                    setCreateOpen(false);
                    setCreateSuccessMsg("Standard created successfully.");
                    await queryClient.invalidateQueries({ queryKey: ["admin-standards"] });
                  } catch (e) {
                    setCreateError(e instanceof Error ? e.message : "Failed to create standard");
                  } finally {
                    setCreateSaving(false);
                  }
                }}
                className="rounded-xl border border-slate-600 bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600 disabled:opacity-60"
              >
                {createSaving ? "Creating..." : "Create Standard"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
