"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AdminRole } from "../_lib/auth";

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });

  if (res.status === 401) {
    window.location.assign("/admin/login?next=%2Fadmin%2Ftariff-catalog");
    throw new Error("Unauthorized");
  }

  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      raw && typeof raw === "object" && ("error" in raw || "message" in raw)
        ? String((raw as { message?: string; error?: string }).message ?? (raw as { error?: string }).error)
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return raw as T;
}

type HeadingsResponse = {
  total: number;
  page: number;
  limit: number;
  items: Array<{
    digits: string;
    displayCode: string;
    description: string | null;
    lineCount: number;
    createdAt: string;
    updatedAt: string;
  }>;
};

type LinesResponse = {
  total: number;
  page: number;
  limit: number;
  items: Array<{
    hsCode: string;
    heading: string | null;
    headingDigits: string | null;
    /** 4-digit heading catalog text (TariffHeading), when linked. */
    headingDescription: string | null;
    /** Tariff line / HS code text (TariffLine). */
    lineDescription: string | null;
    description: string | null;
    headingRef?: { digits: string; displayCode: string; description: string | null } | null;
    baseRate: string | null;
    unit: string | null;
    effectiveFrom: string | null;
    isActive: boolean;
    activeMappingCount: number;
    yearlyRates: unknown;
  }>;
};

function Modal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-xl rounded-3xl border border-gray-200 bg-white shadow-lg">
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-6 py-4">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-gray-200 bg-white px-3 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            Close
          </button>
        </div>
        <div className="max-h-[70vh] overflow-auto px-6 py-5">{children}</div>
        {footer ? <div className="border-t border-gray-100 px-6 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}

export default function TariffCatalogClient({ role }: { role: AdminRole }) {
  const queryClient = useQueryClient();
  const canEdit = role === "SUPER_ADMIN" || role === "STANDARD_MANAGER";

  const [tab, setTab] = React.useState<"headings" | "lines">("headings");

  const [hPage, setHPage] = React.useState(1);
  const [hQ, setHQ] = React.useState("");
  const [hQDebounced, setHQDebounced] = React.useState("");
  React.useEffect(() => {
    const t = window.setTimeout(() => setHQDebounced(hQ), 300);
    return () => window.clearTimeout(t);
  }, [hQ]);

  const [lPage, setLPage] = React.useState(1);
  const [lQ, setLQ] = React.useState("");
  const [lQDebounced, setLQDebounced] = React.useState("");
  React.useEffect(() => {
    const t = window.setTimeout(() => setLQDebounced(lQ), 300);
    return () => window.clearTimeout(t);
  }, [lQ]);
  const [lHeading, setLHeading] = React.useState("");
  const [lActive, setLActive] = React.useState<"" | "true" | "false">("");

  const headingsQuery = useQuery({
    queryKey: ["tariff-catalog-headings", hPage, hQDebounced],
    queryFn: () => {
      const u = new URL("/api/admin/tariff-catalog/headings", window.location.origin);
      u.searchParams.set("page", String(hPage));
      u.searchParams.set("limit", "25");
      if (hQDebounced.trim()) u.searchParams.set("q", hQDebounced.trim());
      return fetchJson<HeadingsResponse>(u.toString());
    },
    enabled: tab === "headings",
  });

  const linesQuery = useQuery({
    queryKey: ["tariff-catalog-lines", lPage, lQDebounced, lHeading, lActive],
    queryFn: () => {
      const u = new URL("/api/admin/tariff-catalog/lines", window.location.origin);
      u.searchParams.set("page", String(lPage));
      u.searchParams.set("limit", "25");
      if (lQDebounced.trim()) u.searchParams.set("q", lQDebounced.trim());
      if (lHeading.trim()) u.searchParams.set("headingDigits", lHeading.trim().replace(/\D/g, "").slice(0, 4));
      if (lActive) u.searchParams.set("isActive", lActive);
      return fetchJson<LinesResponse>(u.toString());
    },
    enabled: tab === "lines",
  });

  const invalidateTariffPickers = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-tariff-headings"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-tariff-lines"] });
  };

  const [headingModal, setHeadingModal] = React.useState<{ open: boolean; edit: HeadingsResponse["items"][0] | null }>({
    open: false,
    edit: null,
  });
  const [headingForm, setHeadingForm] = React.useState({ digits: "", displayCode: "", description: "" });

  React.useEffect(() => {
    if (!headingModal.open) return;
    if (headingModal.edit) {
      setHeadingForm({
        digits: headingModal.edit.digits,
        displayCode: headingModal.edit.displayCode,
        description: headingModal.edit.description ?? "",
      });
    } else {
      setHeadingForm({ digits: "", displayCode: "", description: "" });
    }
  }, [headingModal]);

  const createHeadingMutation = useMutation({
    mutationFn: () =>
      fetchJson("/api/admin/tariff-catalog/headings", {
        method: "POST",
        body: JSON.stringify({
          digits: headingForm.digits.trim(),
          displayCode: headingForm.displayCode.trim() || undefined,
          description: headingForm.description.trim() || null,
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tariff-catalog-headings"] });
      invalidateTariffPickers();
      setHeadingModal({ open: false, edit: null });
    },
  });

  const updateHeadingMutation = useMutation({
    mutationFn: () => {
      const d = headingModal.edit?.digits;
      if (!d) throw new Error("Missing heading");
      return fetchJson(`/api/admin/tariff-catalog/headings/${encodeURIComponent(d)}`, {
        method: "PUT",
        body: JSON.stringify({
          displayCode: headingForm.displayCode.trim() || undefined,
          description: headingForm.description.trim() || null,
        }),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tariff-catalog-headings"] });
      invalidateTariffPickers();
      setHeadingModal({ open: false, edit: null });
    },
  });

  const deleteHeadingMutation = useMutation({
    mutationFn: (digits: string) =>
      fetchJson(`/api/admin/tariff-catalog/headings/${encodeURIComponent(digits)}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tariff-catalog-headings"] });
      invalidateTariffPickers();
      setDeleteHeading(null);
    },
  });

  const [deleteHeading, setDeleteHeading] = React.useState<string | null>(null);

  const [lineModal, setLineModal] = React.useState<{ open: boolean; edit: LinesResponse["items"][0] | null }>({
    open: false,
    edit: null,
  });
  const [lineForm, setLineForm] = React.useState({
    hsCode: "",
    description: "",
    headingDigits: "",
    baseRate: "",
    unit: "",
    effectiveFrom: "",
    isActive: true,
    yearlyRatesJson: "",
  });

  const headingOptionsQuery = useQuery({
    queryKey: ["tariff-catalog-headings-options"],
    queryFn: () => {
      const u = new URL("/api/admin/tariff-catalog/headings", window.location.origin);
      u.searchParams.set("page", "1");
      u.searchParams.set("limit", "200");
      return fetchJson<HeadingsResponse>(u.toString());
    },
    enabled: lineModal.open,
    staleTime: 60_000,
  });

  const selectedHeadingOption = React.useMemo(() => {
    const digits = (lineForm.headingDigits ?? "").replace(/\D/g, "").slice(0, 4);
    if (!digits) return null;
    return (headingOptionsQuery.data?.items ?? []).find((h) => h.digits === digits) ?? null;
  }, [lineForm.headingDigits, headingOptionsQuery.data]);

  React.useEffect(() => {
    if (!lineModal.open) return;
    if (lineModal.edit) {
      const e = lineModal.edit;
      const eff =
        e.effectiveFrom && !Number.isNaN(Date.parse(e.effectiveFrom))
          ? new Date(e.effectiveFrom).toISOString().slice(0, 16)
          : "";
      setLineForm({
        hsCode: e.hsCode,
        description: e.lineDescription ?? e.description ?? "",
        headingDigits: e.headingDigits ?? "",
        baseRate: e.baseRate ?? "",
        unit: e.unit ?? "",
        effectiveFrom: eff,
        isActive: e.isActive,
        yearlyRatesJson: e.yearlyRates != null ? JSON.stringify(e.yearlyRates, null, 2) : "",
      });
    } else {
      setLineForm({
        hsCode: "",
        description: "",
        headingDigits: "",
        baseRate: "",
        unit: "",
        effectiveFrom: "",
        isActive: true,
        yearlyRatesJson: "",
      });
    }
  }, [lineModal]);

  const saveLineMutation = useMutation({
    mutationFn: async () => {
      const hsDigits8 = lineForm.hsCode.replace(/\D/g, "").slice(0, 8);
      const hsHeadingDigits = hsDigits8 ? hsDigits8.slice(0, 4) : "";
      const chosenHeadingDigits = (lineForm.headingDigits ?? "").replace(/\D/g, "").slice(0, 4);
      if (!lineModal.edit && chosenHeadingDigits && hsHeadingDigits && chosenHeadingDigits !== hsHeadingDigits) {
        throw new Error("Selected heading does not match the heading digits derived from HS code.");
      }

      const t = lineForm.yearlyRatesJson.trim();
      let yearlyRates: unknown | undefined;
      if (t) {
        try {
          yearlyRates = JSON.parse(t) as unknown;
        } catch {
          throw new Error("Yearly rates must be valid JSON");
        }
      } else if (lineModal.edit) {
        yearlyRates = null;
      }

      const payload: Record<string, unknown> = {
        hsCode: lineForm.hsCode.trim(),
        description: lineForm.description.trim() || null,
        headingDigits: lineForm.headingDigits.trim().replace(/\D/g, "").slice(0, 4) || undefined,
        baseRate: lineForm.baseRate.trim() === "" ? null : lineForm.baseRate.trim(),
        unit: lineForm.unit.trim() || null,
        effectiveFrom: lineForm.effectiveFrom ? new Date(lineForm.effectiveFrom).toISOString() : null,
        isActive: lineForm.isActive,
      };
      if (yearlyRates !== undefined) payload.yearlyRates = yearlyRates;

      if (lineModal.edit) {
        return fetchJson(`/api/admin/tariff-catalog/lines/${encodeURIComponent(lineModal.edit.hsCode)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
      }
      return fetchJson("/api/admin/tariff-catalog/lines", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tariff-catalog-lines"] });
      invalidateTariffPickers();
      setLineModal({ open: false, edit: null });
    },
  });

  const deleteLineMutation = useMutation({
    mutationFn: (hsCode: string) =>
      fetchJson(`/api/admin/tariff-catalog/lines/${encodeURIComponent(hsCode)}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tariff-catalog-lines"] });
      invalidateTariffPickers();
      setDeleteLine(null);
    },
  });

  const [deleteLine, setDeleteLine] = React.useState<string | null>(null);

  const hTotalPages = Math.max(1, Math.ceil((headingsQuery.data?.total ?? 0) / (headingsQuery.data?.limit ?? 25)));
  const lTotalPages = Math.max(1, Math.ceil((linesQuery.data?.total ?? 0) / (linesQuery.data?.limit ?? 25)));

  const groupedLines = React.useMemo(() => {
    const items = linesQuery.data?.items ?? [];
    const map = new Map<
      string,
      {
        headingDigits: string | null;
        headingDisplayCode: string | null;
        headingDescription: string | null;
        rows: LinesResponse["items"];
      }
    >();

    for (const row of items) {
      const headingDigits = row.headingDigits ?? null;
      const key = headingDigits ?? "__unlinked__";

      const existing = map.get(key);
      const headingDisplayCode = row.headingRef?.displayCode ?? null;
      const headingDescription = row.headingDescription ?? row.headingRef?.description ?? null;

      if (existing) {
        existing.rows.push(row);
        continue;
      }

      map.set(key, {
        headingDigits,
        headingDisplayCode,
        headingDescription,
        rows: [row],
      });
    }

    const groups = Array.from(map.values()).sort((a, b) => {
      if (!a.headingDigits && !b.headingDigits) return 0;
      if (!a.headingDigits) return 1;
      if (!b.headingDigits) return -1;
      return a.headingDigits.localeCompare(b.headingDigits, undefined, { numeric: true, sensitivity: "base" });
    });

    for (const g of groups) {
      g.rows.sort((x, y) => x.hsCode.localeCompare(y.hsCode, undefined, { numeric: true, sensitivity: "base" }));
    }

    return groups;
  }, [linesQuery.data]);

  return (
    <main className="min-h-screen">
      <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">HS headings &amp; tariff lines</h1>
          <p className="mt-1 text-sm text-gray-600">
            <span className="font-medium text-gray-800">Heading description</span> applies to the 4-digit HS row (chapter/heading).{" "}
            <span className="font-medium text-gray-800">Line description</span> is specific to each tariff line / HS code (8-digit identification). Lines should exist here before mapping standards.
          </p>
        </div>
      </div>

      <div className="mb-4 flex gap-2 border-b border-gray-200">
        <button
          type="button"
          onClick={() => setTab("headings")}
          className={cn(
            "border-b-2 px-3 py-2 text-sm font-semibold transition-colors",
            tab === "headings" ? "border-slate-800 text-slate-900" : "border-transparent text-gray-500 hover:text-gray-800",
          )}
        >
          HS headings (4-digit)
        </button>
        <button
          type="button"
          onClick={() => setTab("lines")}
          className={cn(
            "border-b-2 px-3 py-2 text-sm font-semibold transition-colors",
            tab === "lines" ? "border-slate-800 text-slate-900" : "border-transparent text-gray-500 hover:text-gray-800",
          )}
        >
          Tariff lines (HS code)
        </button>
      </div>

      {tab === "headings" ? (
        <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <input
              type="search"
              value={hQ}
              onChange={(e) => {
                setHQ(e.target.value);
                setHPage(1);
              }}
              placeholder="Search digits, code, heading description…"
              className="w-full max-w-md rounded-xl border border-gray-200 px-3 py-2 text-sm"
            />
            {canEdit ? (
              <button
                type="button"
                onClick={() => setHeadingModal({ open: true, edit: null })}
                className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900"
              >
                Add heading
              </button>
            ) : null}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-600">
                <tr>
                  <th className="px-4 py-3">Digits</th>
                  <th className="px-4 py-3">Display</th>
                  <th className="min-w-[200px] px-4 py-3">Heading description (4-digit)</th>
                  <th className="px-4 py-3">Lines</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {(headingsQuery.data?.items ?? []).map((row) => (
                  <tr key={row.digits} className="hover:bg-gray-50/80">
                    <td className="px-4 py-3 font-mono text-xs">{row.digits}</td>
                    <td className="px-4 py-3 font-mono text-xs">{row.displayCode}</td>
                    <td className="px-4 py-3 text-gray-700">{row.description ?? "—"}</td>
                    <td className="px-4 py-3">{row.lineCount}</td>
                    <td className="px-4 py-3 text-right">
                      {canEdit ? (
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            className="rounded-lg border border-gray-200 px-2 py-1 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                            onClick={() => setHeadingModal({ open: true, edit: row })}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="rounded-lg border border-rose-200 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                            onClick={() => setDeleteHeading(row.digits)}
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">View only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {headingsQuery.isError ? (
            <div className="px-4 py-6 text-sm text-rose-700">{(headingsQuery.error as Error).message}</div>
          ) : null}
          <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3 text-sm text-gray-600">
            <span>
              Page {hPage} of {hTotalPages} ({headingsQuery.data?.total ?? 0} total)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={hPage <= 1}
                onClick={() => setHPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-gray-200 px-3 py-1 font-semibold disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={hPage >= hTotalPages}
                onClick={() => setHPage((p) => p + 1)}
                className="rounded-lg border border-gray-200 px-3 py-1 font-semibold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                value={lQ}
                onChange={(e) => {
                  setLQ(e.target.value);
                  setLPage(1);
                }}
                placeholder="Search HS code, line or heading description…"
                className="min-w-[200px] flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm"
              />
              <input
                type="text"
                inputMode="numeric"
                value={lHeading}
                onChange={(e) => {
                  setLHeading(e.target.value);
                  setLPage(1);
                }}
                placeholder="Heading (4 digits)"
                className="w-36 rounded-xl border border-gray-200 px-3 py-2 text-sm font-mono"
              />
              <select
                value={lActive}
                onChange={(e) => {
                  setLActive(e.target.value as "" | "true" | "false");
                  setLPage(1);
                }}
                className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
              >
                <option value="">All activity</option>
                <option value="true">Active only</option>
                <option value="false">Inactive only</option>
              </select>
            </div>
            {canEdit ? (
              <button
                type="button"
                onClick={() => setLineModal({ open: true, edit: null })}
                className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900"
              >
                Add tariff line
              </button>
            ) : null}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-600">
                <tr>
                  <th className="px-4 py-3">HS code</th>
                  <th className="px-4 py-3">Heading</th>
                  <th className="min-w-[180px] px-4 py-3">Heading desc. (4-digit)</th>
                  <th className="min-w-[180px] px-4 py-3">Line desc. (tariff line)</th>
                  <th className="px-4 py-3">Rate</th>
                  <th className="px-4 py-3">Active</th>
                  <th className="px-4 py-3">Maps</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {groupedLines.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-sm text-gray-500">
                      No tariff lines found.
                    </td>
                  </tr>
                ) : (
                  groupedLines.map((group) => (
                    <React.Fragment key={(group.headingDigits ?? "__unlinked__") + "::" + (group.headingDisplayCode ?? "")}>
                      <tr className="bg-slate-50/60">
                        <td colSpan={8} className="px-4 py-2">
                          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
                            <div>
                              <div className="text-sm font-semibold text-gray-900">
                                {group.headingDisplayCode ??
                                  (group.headingDigits
                                    ? `${group.headingDigits.slice(0, 2)}.${group.headingDigits.slice(2, 4)}`
                                    : "Unlinked heading")}
                              </div>
                              <div className="text-xs text-gray-500">{group.headingDescription ?? "—"}</div>
                            </div>
                            <div className="text-xs text-gray-500">{group.rows.length} lines</div>
                          </div>
                        </td>
                      </tr>

                      {group.rows.map((row) => {
                        const headingDesc = row.headingDescription ?? row.headingRef?.description ?? null;
                        const lineDesc = row.lineDescription ?? row.description ?? null;
                        return (
                          <tr key={row.hsCode} className="hover:bg-gray-50/80">
                            <td className="px-4 py-3 font-mono text-xs">{row.hsCode}</td>
                            <td className="px-4 py-3 font-mono text-xs">{row.headingDigits ?? row.heading ?? "—"}</td>
                            <td className="max-w-[280px] whitespace-normal break-words px-4 py-3 text-gray-700" title={headingDesc ?? undefined}>
                              {headingDesc ?? "—"}
                            </td>
                            <td className="max-w-[320px] whitespace-normal break-words px-4 py-3 text-gray-700" title={lineDesc ?? undefined}>
                              {lineDesc ?? "—"}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs">{row.baseRate ?? "—"}</td>
                            <td className="px-4 py-3">{row.isActive ? "Yes" : "No"}</td>
                            <td className="px-4 py-3">{row.activeMappingCount}</td>
                            <td className="px-4 py-3 text-right">
                              {canEdit ? (
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    className="rounded-lg border border-gray-200 px-2 py-1 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                                    onClick={() => setLineModal({ open: true, edit: row })}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    className="rounded-lg border border-rose-200 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                                    onClick={() => setDeleteLine(row.hsCode)}
                                  >
                                    Delete
                                  </button>
                                </div>
                              ) : (
                                <span className="text-xs text-gray-400">View only</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {linesQuery.isError ? (
            <div className="px-4 py-6 text-sm text-rose-700">{(linesQuery.error as Error).message}</div>
          ) : null}
          <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3 text-sm text-gray-600">
            <span>
              Page {lPage} of {lTotalPages} ({linesQuery.data?.total ?? 0} total)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={lPage <= 1}
                onClick={() => setLPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-gray-200 px-3 py-1 font-semibold disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={lPage >= lTotalPages}
                onClick={() => setLPage((p) => p + 1)}
                className="rounded-lg border border-gray-200 px-3 py-1 font-semibold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      )}

      <Modal
        open={headingModal.open}
        title={headingModal.edit ? "Edit HS heading" : "Add HS heading"}
        onClose={() => setHeadingModal({ open: false, edit: null })}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-800"
              onClick={() => setHeadingModal({ open: false, edit: null })}
            >
              Cancel
            </button>
            {canEdit ? (
              <button
                type="button"
                disabled={createHeadingMutation.isPending || updateHeadingMutation.isPending}
                className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                onClick={() => {
                  if (headingModal.edit) updateHeadingMutation.mutate();
                  else createHeadingMutation.mutate();
                }}
              >
                {headingModal.edit ? "Save" : "Create"}
              </button>
            ) : null}
          </div>
        }
      >
        <div className="space-y-4">
          <label className="block text-xs font-semibold text-gray-600">
            Digits (4)
            <input
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 font-mono text-sm"
              value={headingForm.digits}
              onChange={(e) => setHeadingForm((f) => ({ ...f, digits: e.target.value }))}
              disabled={!!headingModal.edit}
              placeholder="5101"
            />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Display code
            <input
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 font-mono text-sm"
              value={headingForm.displayCode}
              onChange={(e) => setHeadingForm((f) => ({ ...f, displayCode: e.target.value }))}
              placeholder="51.01"
            />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Heading description (4-digit HS row)
            <textarea
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
              rows={3}
              value={headingForm.description}
              onChange={(e) => setHeadingForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="e.g. Wool, not carded or combed."
            />
          </label>
          {(createHeadingMutation.error || updateHeadingMutation.error) && (
            <p className="text-sm text-rose-700">
              {(createHeadingMutation.error ?? updateHeadingMutation.error)?.message ?? "Error"}
            </p>
          )}
        </div>
      </Modal>

      <Modal
        open={!!deleteHeading}
        title="Delete heading?"
        onClose={() => setDeleteHeading(null)}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold" onClick={() => setDeleteHeading(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={deleteHeadingMutation.isPending}
              onClick={() => {
                if (deleteHeading) deleteHeadingMutation.mutate(deleteHeading);
              }}
            >
              Delete
            </button>
          </div>
        }
      >
        <p className="text-sm text-gray-700">
          Delete heading <span className="font-mono font-semibold">{deleteHeading}</span>? This only works if no tariff lines reference it.
        </p>
        {deleteHeadingMutation.error ? <p className="mt-2 text-sm text-rose-700">{(deleteHeadingMutation.error as Error).message}</p> : null}
      </Modal>

      <Modal
        open={lineModal.open}
        title={lineModal.edit ? "Edit tariff line" : "Add tariff line"}
        onClose={() => setLineModal({ open: false, edit: null })}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-800"
              onClick={() => setLineModal({ open: false, edit: null })}
            >
              Cancel
            </button>
            {canEdit ? (
              <button
                type="button"
                disabled={saveLineMutation.isPending}
                className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                onClick={() => saveLineMutation.mutate()}
              >
                {lineModal.edit ? "Save" : "Create"}
              </button>
            ) : null}
          </div>
        }
      >
        <div className="space-y-4">
          <label className="block text-xs font-semibold text-gray-600">
            HS heading (4-digit catalog)
            <select
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
              value={lineForm.headingDigits}
              disabled={headingOptionsQuery.isLoading || !!lineModal.edit}
              onChange={(e) => setLineForm((f) => ({ ...f, headingDigits: e.target.value }))}
            >
              <option value="">Auto from HS code</option>
              {(headingOptionsQuery.data?.items ?? []).map((h) => (
                <option key={h.digits} value={h.digits}>
                  {h.displayCode}
                  {h.description ? ` - ${h.description}` : ""}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] font-normal text-gray-500">
              {selectedHeadingOption
                ? `Selected: ${selectedHeadingOption.displayCode} — ${selectedHeadingOption.description ?? "—"}`
                : lineModal.edit
                  ? `${lineModal.edit.headingRef?.displayCode ?? lineModal.edit.headingDigits ?? "—"} — ${lineModal.edit.headingDescription ?? lineModal.edit.headingRef?.description ?? "—"}`
                  : "Auto from HS code (heading links when provided/derived)."}
            </span>
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            HS code (tariff line)
            <input
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 font-mono text-sm"
              value={lineForm.hsCode}
              onChange={(e) => setLineForm((f) => ({ ...f, hsCode: e.target.value }))}
              disabled={!!lineModal.edit}
              placeholder="5101.11.00"
            />
            <span className="mt-1 block text-[11px] font-normal text-gray-500">
              Eight digits after stripping punctuation (e.g. 5101.11.00).
            </span>
          </label>
          {lineModal.edit ? (
            <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-sm">
              <div className="text-xs font-semibold text-slate-600">Heading description (4-digit catalog)</div>
              <p className="mt-1 text-slate-800">
                {lineModal.edit.headingDescription ??
                  lineModal.edit.headingRef?.description ??
                  "— Not linked to a heading row, or that heading has no description yet. Edit it on the Headings tab."}
              </p>
            </div>
          ) : (
            <p className="text-xs text-gray-500">
              The <strong>heading description</strong> (4-digit) is edited on the <strong>HS headings</strong> tab. Link this line using heading digits above.
            </p>
          )}
          <label className="block text-xs font-semibold text-gray-600">
            Line description (this HS / tariff line)
            <textarea
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
              rows={2}
              value={lineForm.description}
              onChange={(e) => setLineForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Specific text for this tariff line (distinct from the 4-digit heading text)."
            />
          </label>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-gray-600">
              Base rate
              <input
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 font-mono text-sm"
                value={lineForm.baseRate}
                onChange={(e) => setLineForm((f) => ({ ...f, baseRate: e.target.value }))}
              />
            </label>
            <label className="block text-xs font-semibold text-gray-600">
              Unit
              <input
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={lineForm.unit}
                onChange={(e) => setLineForm((f) => ({ ...f, unit: e.target.value }))}
                placeholder="kg"
              />
            </label>
          </div>
          <label className="block text-xs font-semibold text-gray-600">
            Effective from
            <input
              type="datetime-local"
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
              value={lineForm.effectiveFrom}
              onChange={(e) => setLineForm((f) => ({ ...f, effectiveFrom: e.target.value }))}
            />
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-gray-800">
            <input
              type="checkbox"
              checked={lineForm.isActive}
              onChange={(e) => setLineForm((f) => ({ ...f, isActive: e.target.checked }))}
            />
            Active
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Yearly rates (JSON, optional)
            <textarea
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 font-mono text-xs"
              rows={4}
              value={lineForm.yearlyRatesJson}
              onChange={(e) => setLineForm((f) => ({ ...f, yearlyRatesJson: e.target.value }))}
              placeholder='{"2024": 2.5, "2025": 3}'
            />
          </label>
          {saveLineMutation.error ? <p className="text-sm text-rose-700">{saveLineMutation.error.message}</p> : null}
        </div>
      </Modal>

      <Modal
        open={!!deleteLine}
        title="Delete tariff line?"
        onClose={() => setDeleteLine(null)}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold" onClick={() => setDeleteLine(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={deleteLineMutation.isPending}
              onClick={() => {
                if (deleteLine) deleteLineMutation.mutate(deleteLine);
              }}
            >
              Delete
            </button>
          </div>
        }
      >
        <p className="text-sm text-gray-700">
          Delete line <span className="font-mono font-semibold">{deleteLine}</span>? Fails if standards still map to this code.
        </p>
        {deleteLineMutation.error ? <p className="mt-2 text-sm text-rose-700">{(deleteLineMutation.error as Error).message}</p> : null}
      </Modal>
    </main>
  );
}
