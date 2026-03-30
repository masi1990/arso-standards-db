"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const STORAGE_KEY = "standardsCsvImportDraft";

type Draft = { tcId: string; tcCode?: string; csv: string };

type CsvFieldKey =
  | "arsNumber"
  | "titleEn"
  | "titleFr"
  | "titleAr"
  | "titlePt"
  | "category"
  | "year"
  | "status"
  | "version"
  | "hsCodes"
  | "primaryHsCode"
  | "markVerified";

const FIELD_ORDER: CsvFieldKey[] = [
  "arsNumber",
  "titleEn",
  "titleFr",
  "titleAr",
  "titlePt",
  "category",
  "year",
  "status",
  "version",
  "hsCodes",
  "primaryHsCode",
  "markVerified",
];

const FIELD_LABEL: Record<CsvFieldKey, string> = {
  arsNumber: "ARS number",
  titleEn: "English title",
  titleFr: "French title",
  titleAr: "Arabic title",
  titlePt: "Portuguese title",
  category: "Category",
  year: "Year",
  status: "Status",
  version: "Version",
  hsCodes: "HS codes",
  primaryHsCode: "Primary HS code",
  markVerified: "Mark verified",
};

type PreviewApiRow = {
  line: number;
  fields: Record<string, string>;
  errors: string[];
};

type LocalRow = {
  line: number;
  fields: Record<string, string>;
  errors: string[];
  selected: boolean;
};

type PreviewResponse = {
  tc: { id: string; code: string; name: string };
  rowCount: number;
  rows: PreviewApiRow[];
};

function loadDraft(): Draft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Draft;
  } catch {
    return null;
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, credentials: "include" });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      json && typeof json === "object" && ("error" in json || "message" in json)
        ? String((json as { message?: string; error?: string }).message ?? (json as { error?: string }).error)
        : `Failed (${res.status})`;
    throw new Error(msg);
  }
  return json as T;
}

export default function ImportPreviewClient({ tcId }: { tcId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [storageReady, setStorageReady] = React.useState(false);
  const [localRows, setLocalRows] = React.useState<LocalRow[]>([]);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const initRef = React.useRef(false);

  React.useEffect(() => {
    setDraft(loadDraft());
    setStorageReady(true);
  }, []);

  const draftMatches = draft?.tcId === tcId && !!draft?.csv?.trim();

  const previewQuery = useQuery({
    queryKey: ["standards-csv-preview", tcId, draft?.csv],
    queryFn: () =>
      fetchJson<PreviewResponse>(`/api/admin/tcs/${encodeURIComponent(tcId)}/standards-csv/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: draft!.csv }),
      }),
    enabled: draftMatches,
    retry: false,
  });

  React.useEffect(() => {
    if (!previewQuery.data?.rows || initRef.current) return;
    initRef.current = true;
    setLocalRows(
      previewQuery.data.rows.map((r) => ({
        line: r.line,
        fields: { ...r.fields },
        errors: r.errors,
        selected: r.errors.length === 0,
      })),
    );
  }, [previewQuery.data]);

  const totalPages = Math.max(1, Math.ceil(localRows.length / pageSize));
  const pageClamped = Math.min(page, totalPages);
  const pagedRows = React.useMemo(
    () => localRows.slice((pageClamped - 1) * pageSize, pageClamped * pageSize),
    [localRows, pageClamped, pageSize],
  );

  React.useEffect(() => {
    setPage((p) => Math.min(p, totalPages));
  }, [totalPages]);

  const selectedCount = localRows.filter((r) => r.selected).length;

  const updateField = React.useCallback((line: number, key: CsvFieldKey, value: string) => {
    setLocalRows((prev) =>
      prev.map((r) =>
        r.line === line ? { ...r, fields: { ...r.fields, [key]: value }, errors: [] } : r,
      ),
    );
  }, []);

  const toggleSelected = React.useCallback((line: number) => {
    setLocalRows((prev) => prev.map((r) => (r.line === line ? { ...r, selected: !r.selected } : r)));
  }, []);

  const selectAll = React.useCallback(() => {
    setLocalRows((prev) => prev.map((r) => ({ ...r, selected: true })));
  }, []);

  const selectNone = React.useCallback(() => {
    setLocalRows((prev) => prev.map((r) => ({ ...r, selected: false })));
  }, []);

  const applyMutation = useMutation({
    mutationFn: async () => {
      const rows = localRows
        .filter((r) => r.selected)
        .map((r) => {
          const o: Record<string, string> = {};
          for (const k of FIELD_ORDER) {
            o[k] = String(r.fields[k] ?? "").trim();
          }
          return o;
        });
      if (rows.length === 0) throw new Error("Select at least one row to import.");
      return fetchJson<{ created: number }>(`/api/admin/tcs/${encodeURIComponent(tcId)}/standards-csv/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows }),
      });
    },
    onSuccess: () => {
      sessionStorage.removeItem(STORAGE_KEY);
      void queryClient.invalidateQueries({ queryKey: ["admin-standards"] });
      router.push("/admin/standards");
    },
  });

  if (!tcId) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <p className="text-sm text-gray-600">Missing technical committee. Go back and choose a TC before uploading.</p>
        <Link href="/admin/standards" className="mt-4 inline-block text-sm font-semibold text-slate-700 underline">
          Back to standards
        </Link>
      </main>
    );
  }

  if (!storageReady) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <p className="text-sm text-gray-600">Loading…</p>
      </main>
    );
  }

  if (!draftMatches) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <p className="text-sm text-gray-600">
          No CSV found for this session, or the file was for a different technical committee. Upload again from the standards list.
        </p>
        <Link href="/admin/standards" className="mt-4 inline-block text-sm font-semibold text-slate-700 underline">
          Back to standards
        </Link>
      </main>
    );
  }

  const tcLabel = previewQuery.data?.tc ?? { code: draft?.tcCode ?? tcId, name: "" };

  return (
    <main className="min-h-screen">
      <div className="mx-auto w-full max-w-[1900px] px-2 py-8">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
            <h1 className="mt-1 text-2xl font-semibold text-gray-900">Review CSV import</h1>
            <p className="mt-1 text-sm text-gray-600">
              TC: <span className="font-semibold text-gray-800">{tcLabel.code}</span>
              {tcLabel.name ? ` — ${tcLabel.name}` : null}. Edit rows, uncheck rows to skip, then apply.
            </p>
          </div>
          <Link
            href="/admin/standards"
            className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </Link>
        </header>

        {previewQuery.isLoading ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-600">Parsing CSV…</div>
        ) : null}

        {previewQuery.isError ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {previewQuery.error instanceof Error ? previewQuery.error.message : "Preview failed."}
          </div>
        ) : null}

        {previewQuery.isSuccess && localRows.length === 0 ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            No data rows found (only empty or comment lines). Check the file or download a fresh template.
          </div>
        ) : null}

        {localRows.length > 0 ? (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={selectAll}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50"
              >
                Select all ({localRows.length})
              </button>
              <button
                type="button"
                onClick={selectNone}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50"
              >
                Select none
              </button>
              <span className="text-xs text-gray-600">
                {selectedCount} of {localRows.length} row(s) selected for import
              </span>
              <div className="ml-auto flex items-center gap-2">
                <label className="text-xs text-gray-600" htmlFor="page-size">
                  Rows per page
                </label>
                <select
                  id="page-size"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs"
                >
                  {[10, 25, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
              <table className="min-w-[1400px] border-separate border-spacing-0 text-xs">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="sticky left-0 z-10 border-b border-gray-200 bg-gray-50 px-2 py-2 text-left font-semibold text-gray-600">
                      <input
                        type="checkbox"
                        aria-label="Select all on this page"
                        checked={pagedRows.length > 0 && pagedRows.every((r) => r.selected)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          const lines = new Set(pagedRows.map((r) => r.line));
                          setLocalRows((prev) =>
                            prev.map((r) => (lines.has(r.line) ? { ...r, selected: checked } : r)),
                          );
                        }}
                      />
                    </th>
                    <th className="border-b border-gray-200 px-2 py-2 text-left font-semibold text-gray-600">Line</th>
                    {FIELD_ORDER.map((k) => (
                      <th key={k} className="border-b border-gray-200 px-1 py-2 text-left font-semibold text-gray-600">
                        {FIELD_LABEL[k]}
                      </th>
                    ))}
                    <th className="border-b border-gray-200 px-2 py-2 text-left font-semibold text-rose-700">Issues</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRows.map((row) => (
                    <tr key={row.line} className="hover:bg-gray-50/80">
                      <td className="sticky left-0 border-b border-gray-100 bg-white px-2 py-1">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={() => toggleSelected(row.line)}
                          aria-label={`Select row ${row.line}`}
                        />
                      </td>
                      <td className="border-b border-gray-100 px-2 py-1 text-gray-500">{row.line}</td>
                      {FIELD_ORDER.map((k) => (
                        <td key={k} className="border-b border-gray-100 px-0.5 py-0.5">
                          <input
                            value={row.fields[k] ?? ""}
                            onChange={(e) => updateField(row.line, k, e.target.value)}
                            className="w-full min-w-[72px] rounded border border-gray-200 bg-white px-1 py-1 text-xs text-gray-900"
                          />
                        </td>
                      ))}
                      <td className="max-w-[220px] border-b border-gray-100 px-2 py-1 text-rose-800">
                        {row.errors.length ? row.errors.join(" · ") : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-gray-600">
                Page {pageClamped} of {totalPages}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pageClamped <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pageClamped >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-4">
              <p className="text-xs text-gray-500">
                Edited rows clear issue text until you apply; the server validates again on import. HS codes must exist in the tariff table.
              </p>
              <button
                type="button"
                disabled={selectedCount === 0 || applyMutation.isPending}
                onClick={() => applyMutation.mutate()}
                className="rounded-xl border border-slate-700 bg-slate-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-600 disabled:opacity-50"
              >
                {applyMutation.isPending ? "Applying…" : `Apply import (${selectedCount})`}
              </button>
            </div>

            {applyMutation.error ? (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                {applyMutation.error instanceof Error ? applyMutation.error.message : "Apply failed."}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </main>
  );
}
