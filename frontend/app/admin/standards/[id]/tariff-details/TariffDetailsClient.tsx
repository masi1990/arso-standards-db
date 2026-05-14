"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

type AdminRole = "SUPER_ADMIN" | "STANDARD_MANAGER" | "TC_MANAGER";

type TariffLine = {
  hsCode: string;
  heading?: string | null;
  description?: string | null;
  baseRate?: string | number | null;
  unit?: string | null;
  effectiveFrom?: string | null;
  isActive?: boolean | null;
};

type HSMapping = {
  id: string;
  hsCode: string;
  isPrimary: boolean;
  validFrom: string;
  validTo?: string | null;
  isVerified: boolean;
  verifiedAt?: string | null;
  tariffLine?: TariffLine | null;
};

type StandardPayload = {
  id: string;
  arsNumber: string;
  titleEn: string;
  year: number;
  category: string;
  isVerified: boolean;
  thc: { code: string; name: string };
  tc: { code: string; name: string } | null;
  hsMappings: HSMapping[];
};

async function fetchJson<T>(url: string) {
  const res = await fetch(url, { method: "GET", credentials: "include", headers: { "Content-Type": "application/json" } });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? json?.message ?? `Failed (${res.status})`);
  return json as T;
}

async function fetchStandard(id: string) {
  return fetchJson<StandardPayload>(`/api/admin/standards/${encodeURIComponent(id)}`);
}

type TariffLineOption = { hsCode: string; description: string | null };
type TariffHeadingOption = { heading: string; description: string | null };

function deriveHeadingFromHsCode(hsCode: string): string {
  const digits = String(hsCode ?? "").replace(/\D/g, "").slice(0, 4);
  if (digits.length !== 4) return "";
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}`;
}

function normalizeHeadingDigits(value: string): string {
  return String(value ?? "").replace(/\D/g, "").slice(0, 4);
}

async function createHsMapping(standardId: string, payload: { hsMappings: Array<{ hsCode: string; isPrimary?: boolean }>; isVerified?: boolean }) {
  const res = await fetch(`/api/admin/standards/${encodeURIComponent(standardId)}/hs-mappings`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? json?.message ?? `Failed (${res.status})`);
  return json;
}

async function updateHsMapping(
  standardId: string,
  mappingId: string,
  payload: { isPrimary?: boolean; isVerified?: boolean },
) {
  const res = await fetch(
    `/api/admin/standards/${encodeURIComponent(standardId)}/hs-mappings/${encodeURIComponent(mappingId)}`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? json?.message ?? `Failed (${res.status})`);
  return json;
}

async function deleteHsMapping(standardId: string, mappingId: string) {
  const res = await fetch(
    `/api/admin/standards/${encodeURIComponent(standardId)}/hs-mappings/${encodeURIComponent(mappingId)}`,
    {
      method: "DELETE",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
    },
  );
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? json?.message ?? `Failed (${res.status})`);
  return json;
}

export default function TariffDetailsClient({ id, role }: { id: string; role: AdminRole }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const canEdit = role === "SUPER_ADMIN" || role === "STANDARD_MANAGER" || role === "TC_MANAGER";

  const [draftHsHeading, setDraftHsHeading] = React.useState("");
  const [draftHsCode, setDraftHsCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [searchModal, setSearchModal] = React.useState<{ open: boolean; mode: "heading" | "line" }>({
    open: false,
    mode: "heading",
  });
  const [searchTerm, setSearchTerm] = React.useState("");
  const [editingMapping, setEditingMapping] = React.useState<{ id: string; hsCode: string; isPrimary: boolean; isVerified: boolean } | null>(null);
  const [editHsHeading, setEditHsHeading] = React.useState("");
  const [editHsCode, setEditHsCode] = React.useState("");

  const standardQuery = useQuery<StandardPayload>({
    queryKey: ["admin-standard-tariff-details", id],
    queryFn: () => fetchStandard(id),
    enabled: Boolean(id),
  });

  const tariffHeadingsQuery = useQuery<TariffHeadingOption[]>({
    queryKey: ["admin-tariff-headings"],
    queryFn: () => fetchJson<TariffHeadingOption[]>("/api/admin/tariff/headings"),
    staleTime: 60_000,
  });

  const tariffLinesQuery = useQuery<TariffLineOption[]>({
    queryKey: ["admin-tariff-lines", draftHsHeading],
    queryFn: () => fetchJson<TariffLineOption[]>(`/api/admin/tariff/lines?heading=${encodeURIComponent(draftHsHeading)}`),
    staleTime: 60_000,
    enabled: draftHsHeading.trim().length > 0,
  });

  const editTariffLinesQuery = useQuery<TariffLineOption[]>({
    queryKey: ["admin-tariff-lines-edit", editHsHeading],
    queryFn: () => fetchJson<TariffLineOption[]>(`/api/admin/tariff/lines?heading=${encodeURIComponent(editHsHeading)}`),
    staleTime: 60_000,
    enabled: editHsHeading.trim().length > 0,
  });

  const addMutation = useMutation({
    mutationFn: (payload: { hsCode: string; isPrimary: boolean }) =>
      createHsMapping(id, { hsMappings: [{ hsCode: payload.hsCode, isPrimary: payload.isPrimary }], isVerified: false }),
    onSuccess: () => {
      setError(null);
      setDraftHsCode("");
      void queryClient.invalidateQueries({ queryKey: ["admin-standard-tariff-details", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-standards"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const setPrimaryMutation = useMutation({
    mutationFn: (payload: { mappingId: string }) => updateHsMapping(id, payload.mappingId, { isPrimary: true }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-standard-tariff-details", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-standards"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const toggleVerifiedMutation = useMutation({
    mutationFn: (payload: { mappingId: string; isVerified: boolean }) =>
      updateHsMapping(id, payload.mappingId, { isVerified: payload.isVerified }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-standard-tariff-details", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-standards"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (payload: { mappingId: string }) => deleteHsMapping(id, payload.mappingId),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-standard-tariff-details", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-standards"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const editMappingMutation = useMutation({
    mutationFn: async (payload: { mappingId: string; nextHsCode: string; isPrimary: boolean; isVerified: boolean }) => {
      await deleteHsMapping(id, payload.mappingId);
      await createHsMapping(id, {
        hsMappings: [{ hsCode: payload.nextHsCode, isPrimary: payload.isPrimary }],
        isVerified: payload.isVerified,
      });
    },
    onSuccess: () => {
      setError(null);
      setEditingMapping(null);
      setEditHsHeading("");
      setEditHsCode("");
      void queryClient.invalidateQueries({ queryKey: ["admin-standard-tariff-details", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-standards"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const headings = React.useMemo(() => tariffHeadingsQuery.data ?? [], [tariffHeadingsQuery.data]);
  const headingDescriptionByDigits = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const h of headings) {
      const key = normalizeHeadingDigits(h.heading);
      if (!key) continue;
      const desc = h.description?.trim();
      if (desc) map.set(key, desc);
    }
    return map;
  }, [headings]);

  const headingLabel = React.useMemo(() => {
    const found = headings.find((h) => h.heading === draftHsHeading);
    if (!found) return draftHsHeading || "";
    return `${found.heading}${found.description ? ` — ${found.description}` : ""}`;
  }, [draftHsHeading, headings]);

  const lineLabel = React.useMemo(() => {
    const found = (tariffLinesQuery.data ?? []).find((x) => x.hsCode === draftHsCode);
    if (!found) return draftHsCode || "";
    return `${found.hsCode}${found.description ? ` — ${found.description}` : ""}`;
  }, [draftHsCode, tariffLinesQuery.data]);

  const modalItems = React.useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (searchModal.mode === "heading") {
      const list = headings.map((h) => ({
        key: h.heading,
        value: h.heading,
        label: `${h.heading}${h.description ? ` — ${h.description}` : ""}`,
        searchable: `${h.heading} ${h.description ?? ""}`.toLowerCase(),
      }));
      return term ? list.filter((x) => x.searchable.includes(term)) : list;
    }
    const list = (tariffLinesQuery.data ?? []).map((l) => ({
      key: l.hsCode,
      value: l.hsCode,
      label: `${l.hsCode}${l.description ? ` — ${l.description}` : ""}`,
      searchable: `${l.hsCode} ${l.description ?? ""}`.toLowerCase(),
    }));
    return term ? list.filter((x) => x.searchable.includes(term)) : list;
  }, [headings, searchModal.mode, searchTerm, tariffLinesQuery.data]);

  const standard = standardQuery.data ?? null;

  return (
    <main className="min-h-screen">
      <div className="mx-auto w-full max-w-4xl px-4 py-8">
        <header className="mb-4">
          <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
          <h1 className="mt-1 text-2xl font-semibold text-gray-900">Tariff details</h1>
        </header>

        {standardQuery.isLoading || !standard ? (
          <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm">Loading…</div>
        ) : standardQuery.isError ? (
          <div className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-sm font-semibold text-rose-800 shadow-sm">
            {standardQuery.error instanceof Error ? standardQuery.error.message : "Failed to load standard."}
          </div>
        ) : (
          <>
            <div className="rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-gray-900">{standard.arsNumber}</div>
                  <div className="mt-1 text-xl font-semibold text-gray-900">{standard.titleEn}</div>
                  <div className="mt-2 text-sm text-gray-600">
                    {standard.thc.code} - {standard.thc.name}
                    {standard.tc ? ` · ${standard.tc.code} - ${standard.tc.name}` : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => router.push("/admin/standards")}
                    className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => router.push(`/admin/standards/${id}/edit`)}
                    className="rounded-xl border border-slate-600 bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600 disabled:opacity-60"
                  >
                    Edit HS Mappings
                  </button>
                </div>
              </div>

              <div className="mt-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm font-semibold text-gray-900">Active HS mappings</div>
                  <div className="text-xs text-gray-500">{standard.hsMappings.length} mapping(s)</div>
                </div>

                {standard.hsMappings.length === 0 ? (
                  <div className="mt-3 text-sm text-gray-500">No HS mappings yet.</div>
                ) : (
                  <div className="mt-3 space-y-3">
                    {standard.hsMappings.map((m) => {
                      const verified = Boolean(m.isVerified);
                      const badgeClass = verified
                        ? "inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800"
                        : "inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800";

                      const headingDigits =
                        normalizeHeadingDigits(m.tariffLine?.heading ?? "") || normalizeHeadingDigits(m.hsCode);
                      const headingCode = headingDigits || "—";
                      const headingDesc = headingDescriptionByDigits.get(headingDigits) ?? "—";
                      const lineDesc = m.tariffLine?.description?.trim() || "No description";

                      return (
                        <div key={m.id} className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2">
                                <div className="text-sm font-semibold text-gray-900">{m.hsCode}</div>
                                {m.isPrimary ? <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-800">Primary</span> : null}
                              </div>
                              <div className="mt-2 space-y-1 text-xs text-gray-700">
                                <div className="flex flex-wrap items-start gap-2">
                                  <span className="font-mono font-semibold text-gray-900">{headingCode}</span>
                                  <span className="whitespace-normal break-words">{headingDesc}</span>
                                </div>
                                <div className="pl-4">
                                  <div className="flex flex-wrap items-start gap-2">
                                    <span className="font-mono text-gray-800">{m.hsCode}</span>
                                    <span className="whitespace-normal break-words">{lineDesc}</span>
                                  </div>
                                </div>
                              </div>
                              <div className="mt-2 text-xs text-gray-500">
                                Valid from {m.validFrom}
                                {m.validTo ? ` → ${m.validTo}` : ""}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={!canEdit || toggleVerifiedMutation.isPending}
                                onClick={() => toggleVerifiedMutation.mutate({ mappingId: m.id, isVerified: !verified })}
                                className={badgeClass}
                                title={verified ? "Mark as not verified" : "Mark as verified"}
                              >
                                {verified ? "Verified" : "Not verified"}
                              </button>
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => {
                                  const initialHeading = m.tariffLine?.heading ?? deriveHeadingFromHsCode(m.hsCode);
                                  setEditingMapping({
                                    id: m.id,
                                    hsCode: m.hsCode,
                                    isPrimary: Boolean(m.isPrimary),
                                    isVerified: Boolean(m.isVerified),
                                  });
                                  setEditHsHeading(initialHeading);
                                  setEditHsCode(m.hsCode);
                                  setError(null);
                                }}
                                className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-60"
                              >
                                Edit
                              </button>
                              {!m.isPrimary ? (
                                <button
                                  type="button"
                                  disabled={!canEdit || setPrimaryMutation.isPending}
                                  onClick={() => setPrimaryMutation.mutate({ mappingId: m.id })}
                                  className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-60"
                                >
                                  Set primary
                                </button>
                              ) : null}
                              <button
                                type="button"
                                disabled={!canEdit || deleteMutation.isPending}
                                onClick={() => {
                                  const ok = window.confirm(`Remove HS mapping ${m.hsCode}?`);
                                  if (!ok) return;
                                  deleteMutation.mutate({ mappingId: m.id });
                                }}
                                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
                              >
                                Remove
                              </button>
                            </div>
                          </div>

                          {m.tariffLine ? (
                            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                              {m.tariffLine.baseRate != null ? <span>Base rate: {String(m.tariffLine.baseRate)}</span> : null}
                              {m.tariffLine.unit ? <span>Unit: {m.tariffLine.unit}</span> : null}
                              {m.tariffLine.effectiveFrom ? <span>Effective: {m.tariffLine.effectiveFrom}</span> : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="mt-6 rounded-2xl border border-gray-200 bg-gray-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm font-semibold text-gray-900">Add HS mapping</div>
                </div>

                {error ? <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">{error}</div> : null}

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="text-xs text-gray-600">
                    HS code heading
                    <div className="mt-1 flex items-center gap-2">
                      <select
                        value={draftHsHeading}
                        onChange={(e) => {
                          setDraftHsHeading(e.target.value);
                          setDraftHsCode("");
                        }}
                        className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                        disabled={!canEdit}
                      >
                        <option value="">Select heading</option>
                        {(tariffHeadingsQuery.data ?? []).map((h) => (
                          <option key={h.heading} value={h.heading}>
                            {h.heading}
                            {h.description ? ` - ${h.description}` : ""}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!canEdit || tariffHeadingsQuery.isLoading}
                        onClick={() => {
                          setSearchTerm("");
                          setSearchModal({ open: true, mode: "heading" });
                        }}
                        className="shrink-0 rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-60"
                      >
                        Search
                      </button>
                    </div>
                    {draftHsHeading ? <div className="mt-1 text-[11px] text-gray-500">{headingLabel}</div> : null}
                  </label>

                  <label className="text-xs text-gray-600">
                    HS code
                    <div className="mt-1 flex items-center gap-2">
                      <select
                        value={draftHsCode}
                        onChange={(e) => setDraftHsCode(e.target.value)}
                        className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                        disabled={!canEdit || !draftHsHeading}
                      >
                        <option value="">Select HS code</option>
                        {(tariffLinesQuery.data ?? []).map((opt) => (
                          <option key={opt.hsCode} value={opt.hsCode}>
                            {opt.hsCode}
                            {opt.description ? ` - ${opt.description}` : ""}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!canEdit || !draftHsHeading || tariffLinesQuery.isLoading}
                        onClick={() => {
                          setSearchTerm("");
                          setSearchModal({ open: true, mode: "line" });
                        }}
                        className="shrink-0 rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-60"
                      >
                        Search
                      </button>
                    </div>
                    {draftHsCode ? <div className="mt-1 text-[11px] text-gray-500">{lineLabel}</div> : null}
                  </label>
                </div>

                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={!canEdit || !draftHsHeading || !draftHsCode || addMutation.isPending}
                    onClick={() => {
                      const existingCount = standard.hsMappings.length;
                      const isPrimary = existingCount === 0;
                      addMutation.mutate({ hsCode: draftHsCode, isPrimary });
                    }}
                    className="rounded-xl border border-slate-600 bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600 disabled:opacity-60"
                  >
                    {addMutation.isPending ? "Adding…" : "Add mapping"}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {searchModal.open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Search HS codes">
          <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <div>
                <div className="text-xs font-semibold tracking-wide text-gray-500">Select</div>
                <h2 className="mt-0.5 text-lg font-semibold text-gray-900">{searchModal.mode === "heading" ? "HS heading" : "Tariff line (HS code)"}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSearchModal({ open: false, mode: searchModal.mode })}
                className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
            </div>
            <div className="px-6 py-4">
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={searchModal.mode === "heading" ? "Search headings (e.g. 51.01 or wool)" : "Search tariff lines (e.g. 5101.11.00 or shorn)"}
                className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
              />

              {searchModal.mode === "line" && !draftHsHeading ? (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  Select a heading first.
                </div>
              ) : null}

              <div className="mt-3 max-h-[420px] overflow-auto rounded-2xl border border-gray-200">
                {modalItems.length === 0 ? (
                  <div className="p-4 text-sm text-gray-500">No results.</div>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {modalItems.map((it) => (
                      <li key={it.key}>
                        <button
                          type="button"
                          className="w-full px-4 py-3 text-left text-sm hover:bg-gray-50"
                          onClick={() => {
                            if (searchModal.mode === "heading") {
                              setDraftHsHeading(it.value);
                              setDraftHsCode("");
                              setSearchModal({ open: false, mode: "heading" });
                              return;
                            }
                            setDraftHsCode(it.value);
                            setSearchModal({ open: false, mode: "line" });
                          }}
                        >
                          <div className="font-semibold text-gray-900">{it.label}</div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button
                type="button"
                onClick={() => setSearchModal({ open: false, mode: searchModal.mode })}
                className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {editingMapping ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Edit HS mapping">
          <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <div>
                <div className="text-xs font-semibold tracking-wide text-gray-500">Update</div>
                <h2 className="mt-0.5 text-lg font-semibold text-gray-900">Edit HS mapping</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingMapping(null);
                  setEditHsHeading("");
                  setEditHsCode("");
                }}
                className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
            </div>
            <div className="px-6 py-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs text-gray-600">
                  HS code heading
                  <select
                    value={editHsHeading}
                    onChange={(e) => {
                      setEditHsHeading(e.target.value);
                      setEditHsCode("");
                    }}
                    className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                    disabled={!canEdit || editMappingMutation.isPending}
                  >
                    <option value="">Select heading</option>
                    {(tariffHeadingsQuery.data ?? []).map((h) => (
                      <option key={h.heading} value={h.heading}>
                        {h.heading}
                        {h.description ? ` - ${h.description}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-gray-600">
                  HS code
                  <select
                    value={editHsCode}
                    onChange={(e) => setEditHsCode(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
                    disabled={!canEdit || !editHsHeading || editMappingMutation.isPending}
                  >
                    <option value="">Select HS code</option>
                    {(editTariffLinesQuery.data ?? []).map((opt) => (
                      <option key={opt.hsCode} value={opt.hsCode}>
                        {opt.hsCode}
                        {opt.description ? ` - ${opt.description}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button
                type="button"
                onClick={() => {
                  setEditingMapping(null);
                  setEditHsHeading("");
                  setEditHsCode("");
                }}
                className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                disabled={editMappingMutation.isPending}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canEdit || !editHsHeading || !editHsCode || editMappingMutation.isPending}
                onClick={() => {
                  if (!editingMapping) return;
                  if (editHsCode === editingMapping.hsCode) {
                    setEditingMapping(null);
                    return;
                  }
                  const hasDuplicate = (standard?.hsMappings ?? [])
                    .filter((x) => x.id !== editingMapping.id)
                    .some((x) => x.hsCode === editHsCode);
                  if (hasDuplicate) {
                    setError(`HS code ${editHsCode} is already mapped to this standard.`);
                    return;
                  }
                  editMappingMutation.mutate({
                    mappingId: editingMapping.id,
                    nextHsCode: editHsCode,
                    isPrimary: editingMapping.isPrimary,
                    isVerified: editingMapping.isVerified,
                  });
                }}
                className="rounded-xl border border-slate-600 bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600 disabled:opacity-60"
              >
                {editMappingMutation.isPending ? "Saving..." : "Save mapping"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

