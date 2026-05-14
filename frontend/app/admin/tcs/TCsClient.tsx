"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AdminRole } from "../_lib/auth";

type THCOption = { id: string; code: string; name: string };

type TCRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  thcId: string;
  thc: { id: string; code: string; name: string };
  standardCount: number;
};

type TCManager = {
  adminUser: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    contactPhone: string | null;
    role: AdminRole;
    isActive: boolean;
  };
  isLead: boolean;
  assignedAt: string;
};

type AdminUserList = {
  users: Array<{
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    role: AdminRole;
  }>;
};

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
    window.location.assign("/admin/login?next=%2Fadmin%2Ftcs");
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

/** SHS (THC) rows only — rejects technical-committee list shapes (they carry `thcId`). */
function parseThcPicklist(raw: unknown): THCOption[] {
  if (!Array.isArray(raw)) return [];
  const out: THCOption[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if ("thcId" in o) continue;
    const id = typeof o.id === "string" ? o.id : "";
    const code = typeof o.code === "string" ? o.code : "";
    const name = typeof o.name === "string" ? o.name : "";
    if (!id || !code) continue;
    out.push({ id, code, name });
  }
  return out;
}

export default function TCsClient({ role }: { role: AdminRole }) {
  const queryClient = useQueryClient();
  const canEdit = role === "SUPER_ADMIN";

  const [modal, setModal] = React.useState<{ open: boolean; tcId: string | null }>({ open: false, tcId: null });
  const [deleteId, setDeleteId] = React.useState<string | null>(null);

  const thcsQuery = useQuery<THCOption[], Error>({
    // Distinct from ["adminTCs"] and ["adminTHCs"] so this never shares cache with committee lists.
    queryKey: ["adminShsPicklist", "tcManagementModal"],
    staleTime: 30_000,
    queryFn: async () => {
      const raw = await fetchJson<unknown>("/api/admin/thcs?includeStats=false");
      return parseThcPicklist(raw);
    },
  });

  const tcsQuery = useQuery<TCRow[], Error>({
    queryKey: ["adminTCs"],
    staleTime: 10_000,
    queryFn: () => fetchJson<TCRow[]>("/api/admin/tcs"),
  });

  const managerCandidatesQuery = useQuery<AdminUserList, Error>({
    queryKey: ["adminTCManagerCandidates"],
    enabled: canEdit,
    staleTime: 60_000,
    queryFn: () => fetchJson<AdminUserList>("/api/admin/users?role=TC_MANAGER&isActive=true&page=1&limit=200"),
  });

  const [form, setForm] = React.useState({
    code: "",
    name: "",
    description: "",
    thcId: "",
  });
  const [managerForm, setManagerForm] = React.useState({ addManagerId: "", addAsLead: false });

  const editing = React.useMemo(() => (tcsQuery.data ?? []).find((x) => x.id === modal.tcId) ?? null, [tcsQuery.data, modal.tcId]);
  const tcManagersQuery = useQuery<TCManager[], Error>({
    queryKey: ["adminTCManagers", modal.tcId],
    enabled: canEdit && modal.open && !!modal.tcId,
    staleTime: 10_000,
    queryFn: () => fetchJson<TCManager[]>(`/api/admin/tcs/${encodeURIComponent(String(modal.tcId))}/managers`),
  });

  React.useEffect(() => {
    if (!modal.open) return;
    if (editing) {
      setForm({
        code: editing.code,
        name: editing.name,
        description: editing.description ?? "",
        thcId: editing.thcId,
      });
    } else {
      setForm({ code: "", name: "", description: "", thcId: "" });
    }
  }, [modal.open, editing]);
  React.useEffect(() => {
    if (!modal.open) return;
    setManagerForm({ addManagerId: "", addAsLead: false });
  }, [modal.open, modal.tcId]);

  const duplicateCode = React.useMemo(() => {
    const entered = form.code.trim().toLowerCase();
    if (!entered) return false;
    return (tcsQuery.data ?? []).some((tc) => tc.code.trim().toLowerCase() === entered && tc.id !== (editing?.id ?? ""));
  }, [form.code, tcsQuery.data, editing]);

  const createMutation = useMutation({
    mutationFn: (payload: { code: string; name: string; description: string; thcId: string }) =>
      fetchJson("/api/admin/tcs", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["adminTCs"] });
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
      void queryClient.invalidateQueries({ queryKey: ["adminShsPicklist"] });
      setModal({ open: false, tcId: null });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; code: string; name: string; description: string; thcId?: string }) =>
      fetchJson(`/api/admin/tcs/${encodeURIComponent(payload.id)}`, {
        method: "PUT",
        body: JSON.stringify({
          code: payload.code,
          name: payload.name,
          description: payload.description,
          ...(payload.thcId ? { thcId: payload.thcId } : {}),
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["adminTCs"] });
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
      void queryClient.invalidateQueries({ queryKey: ["adminShsPicklist"] });
      setModal({ open: false, tcId: null });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => fetchJson(`/api/admin/tcs/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["adminTCs"] });
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
      void queryClient.invalidateQueries({ queryKey: ["adminShsPicklist"] });
      setDeleteId(null);
    },
  });

  const assignManagerMutation = useMutation<unknown, Error, { tcId: string; adminUserId: string; isLead: boolean }>({
    mutationFn: ({ tcId, adminUserId, isLead }) =>
      fetchJson(`/api/admin/tcs/${encodeURIComponent(tcId)}/managers`, {
        method: "POST",
        body: JSON.stringify({ adminUserId, isLead }),
      }),
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["adminTCManagers", vars.tcId] });
    },
  });

  const removeManagerMutation = useMutation<unknown, Error, { tcId: string; adminUserId: string }>({
    mutationFn: ({ tcId, adminUserId }) =>
      fetchJson(`/api/admin/tcs/${encodeURIComponent(tcId)}/managers/${encodeURIComponent(adminUserId)}`, {
        method: "DELETE",
      }),
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["adminTCManagers", vars.tcId] });
    },
  });

  const rows = React.useMemo(() => tcsQuery.data ?? [], [tcsQuery.data]);

  /** Prefer GET /api/admin/thcs; if that payload is wrong/empty, derive distinct SHS from loaded TC rows. */
  const shsOptions = React.useMemo(() => {
    const fromApi = thcsQuery.data ?? [];
    if (fromApi.length > 0) {
      return fromApi.slice().sort((a, b) => a.code.localeCompare(b.code, undefined, { sensitivity: "base" }));
    }
    const map = new Map<string, THCOption>();
    for (const row of rows) {
      const th = row.thc;
      if (th?.id) map.set(th.id, { id: th.id, code: th.code, name: th.name });
    }
    return [...map.values()].sort((a, b) => a.code.localeCompare(b.code, undefined, { sensitivity: "base" }));
  }, [thcsQuery.data, rows]);

  return (
    <main className="min-h-screen">
      <div className="mx-auto w-full max-w-6xl px-4 py-8">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-5">
          <div>
            <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
            <h1 className="mt-2 text-2xl font-semibold text-gray-900">TC Management</h1>
            <p className="mt-1 text-sm text-gray-600">Create, update, and delete technical committees under each SHS.</p>
          </div>
          <div className="flex items-center gap-2">
            {!canEdit ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">Editing requires SUPER_ADMIN</div>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                onClick={() => setModal({ open: true, tcId: null })}
                className="rounded-xl border border-slate-600 bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600"
              >
                New TC
              </button>
            ) : null}
          </div>
        </header>

        {tcsQuery.isLoading || thcsQuery.isLoading ? <div className="text-sm text-gray-600">Loading technical committees...</div> : null}
        {tcsQuery.error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{tcsQuery.error.message}</div>
        ) : null}
        {thcsQuery.error ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Could not load the SHS list ({thcsQuery.error.message}). The SHS field may use data from committees already on this page.
          </div>
        ) : null}

        {!tcsQuery.isLoading && !tcsQuery.error ? (
          <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
            <table className="min-w-full border-separate border-spacing-0">
              <thead className="bg-gray-50">
                <tr>
                  {["Code", "Name", "SHS", "Standards", "Actions"].map((h) => (
                    <th key={h} className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-gray-200 last:border-b-0">
                    <td className="px-3 py-2 text-sm font-semibold text-gray-900">{row.code}</td>
                    <td className="px-3 py-2 text-sm text-gray-800">{row.name}</td>
                    <td className="px-3 py-2 text-sm text-gray-700">
                      {row.thc.code} — {row.thc.name}
                    </td>
                    <td className="px-3 py-2 text-sm text-gray-800">{row.standardCount}</td>
                    <td className="px-3 py-2 text-sm">
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setModal({ open: true, tcId: row.id })}
                          className={cn(
                            "rounded-lg border px-2.5 py-1.5 text-xs font-semibold",
                            canEdit ? "border-gray-300 bg-white text-gray-700 hover:bg-gray-100" : "border-gray-200 bg-gray-50 text-gray-400 cursor-not-allowed",
                          )}
                          disabled={!canEdit}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteId(row.id)}
                          className={cn(
                            "rounded-lg border px-2.5 py-1.5 text-xs font-semibold",
                            canEdit ? "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100" : "border-gray-200 bg-gray-50 text-gray-400 cursor-not-allowed",
                          )}
                          disabled={!canEdit}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 ? (
                  <tr>
                    <td className="px-3 py-4 text-sm text-gray-500" colSpan={5}>
                      No technical committees found.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {modal.open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={modal.tcId ? "Edit TC" : "Create TC"}>
          <div className="w-full max-w-lg rounded-3xl border border-gray-200 bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <h2 className="text-lg font-semibold text-gray-900">{modal.tcId ? "Edit Technical Committee" : "Create Technical Committee"}</h2>
              <button
                type="button"
                onClick={() => setModal({ open: false, tcId: null })}
                className="rounded-xl border border-gray-200 bg-white px-3 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
            </div>
            <div className="space-y-4 px-6 py-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-gray-600" htmlFor="tc-code">
                    TC Code
                  </label>
                  <input
                    id="tc-code"
                    value={form.code}
                    onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                    className={cn("mt-1 w-full rounded-xl border bg-gray-50 px-3 py-2 text-sm", duplicateCode ? "border-red-300" : "border-gray-200")}
                  />
                  {duplicateCode ? <div className="mt-1 text-xs text-red-700">A TC with this code already exists.</div> : null}
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600" htmlFor="tc-name">
                    TC Name
                  </label>
                  <input
                    id="tc-name"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="tc-thc">
                  SHS
                </label>
                <select
                  id="tc-thc"
                  value={form.thcId}
                  onChange={(e) => setForm((p) => ({ ...p, thcId: e.target.value }))}
                  disabled={!canEdit}
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
                >
                  <option value="">Select SHS…</option>
                  {shsOptions.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} — {t.name}
                    </option>
                  ))}
                </select>
                {modal.tcId && canEdit ? (
                  <div className="mt-1 text-[11px] text-gray-500">You can move this TC to another SHS by changing the selection and saving.</div>
                ) : null}
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="tc-description">
                  Description
                </label>
                <textarea
                  id="tc-description"
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  className="mt-1 min-h-[88px] w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
                />
              </div>
              {modal.tcId ? (
                <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                  <div className="text-sm font-semibold text-gray-900">Assigned managers</div>
                  {(() => {
                    const currentTcId = modal.tcId;
                    if (!currentTcId) return null;
                    return (
                      <>
                  <div className="mt-2 space-y-2">
                    {(tcManagersQuery.data ?? []).length === 0 ? (
                      <div className="text-sm text-gray-600">No assigned managers.</div>
                    ) : (
                      (tcManagersQuery.data ?? []).map((m) => (
                        <div key={m.adminUser.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2">
                          <div className="min-w-0 text-sm text-gray-800">
                            {m.adminUser.firstName || m.adminUser.lastName
                              ? `${(m.adminUser.firstName ?? "").trim()} ${(m.adminUser.lastName ?? "").trim()}`.trim()
                              : m.adminUser.email}{" "}
                            ({m.adminUser.email}){m.isLead ? " - Lead" : ""}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={!canEdit || m.isLead || assignManagerMutation.isPending}
                              onClick={() => assignManagerMutation.mutate({ tcId: currentTcId, adminUserId: m.adminUser.id, isLead: true })}
                              className={cn(
                                "rounded-xl border px-2 py-1 text-xs font-semibold",
                                m.isLead ? "border-emerald-200 bg-emerald-50 text-emerald-800 cursor-default" : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100",
                              )}
                            >
                              {m.isLead ? "Lead" : "Set lead"}
                            </button>
                            <button
                              type="button"
                              disabled={!canEdit || removeManagerMutation.isPending}
                              onClick={() => removeManagerMutation.mutate({ tcId: currentTcId, adminUserId: m.adminUser.id })}
                              className="rounded-xl border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      value={managerForm.addManagerId}
                      onChange={(e) => setManagerForm((p) => ({ ...p, addManagerId: e.target.value }))}
                      className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">Select TC_MANAGER…</option>
                      {(managerCandidatesQuery.data?.users ?? [])
                        .filter((u) => u.role === "TC_MANAGER")
                        .filter((u) => !(tcManagersQuery.data ?? []).some((m) => m.adminUser.id === u.id))
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {(u.firstName || u.lastName ? `${(u.firstName ?? "").trim()} ${(u.lastName ?? "").trim()}`.trim() : u.email) + ` (${u.email})`}
                          </option>
                        ))}
                    </select>
                    <label className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700">
                      <input
                        type="checkbox"
                        checked={managerForm.addAsLead}
                        onChange={(e) => setManagerForm((p) => ({ ...p, addAsLead: e.target.checked }))}
                      />
                      Set as lead
                    </label>
                    <button
                      type="button"
                      disabled={!canEdit || !managerForm.addManagerId || assignManagerMutation.isPending}
                      onClick={() => {
                        if (!managerForm.addManagerId) return;
                        assignManagerMutation.mutate(
                          { tcId: currentTcId, adminUserId: managerForm.addManagerId, isLead: managerForm.addAsLead },
                          { onSuccess: () => setManagerForm({ addManagerId: "", addAsLead: false }) },
                        );
                      }}
                      className={cn(
                        "rounded-xl px-3 py-2 text-sm font-semibold",
                        !canEdit ? "border border-gray-200 bg-white text-gray-400 cursor-not-allowed" : "bg-slate-700 text-white hover:bg-slate-600",
                      )}
                    >
                      Add manager
                    </button>
                  </div>
                      </>
                    );
                  })()}
                </div>
              ) : null}
              {createMutation.error ? (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{createMutation.error.message}</div>
              ) : null}
              {updateMutation.error ? (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{updateMutation.error.message}</div>
              ) : null}
            </div>
            <div className="flex justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button
                type="button"
                onClick={() => setModal({ open: false, tcId: null })}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canEdit || duplicateCode || !form.code.trim() || !form.name.trim() || !form.thcId || createMutation.isPending || updateMutation.isPending}
                onClick={() => {
                  const payload = {
                    code: form.code.trim(),
                    name: form.name.trim(),
                    description: form.description,
                    thcId: form.thcId,
                  };
                  if (modal.tcId) {
                    updateMutation.mutate({ ...payload, id: modal.tcId });
                  } else {
                    createMutation.mutate(payload);
                  }
                }}
                className={cn(
                  "rounded-xl px-3 py-2 text-sm font-semibold",
                  !canEdit || duplicateCode || !form.code.trim() || !form.name.trim() || !form.thcId
                    ? "border border-gray-200 bg-white text-gray-400 cursor-not-allowed"
                    : "bg-slate-700 text-white hover:bg-slate-600",
                )}
              >
                {modal.tcId ? (updateMutation.isPending ? "Saving…" : "Save") : createMutation.isPending ? "Creating…" : "Create"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {deleteId && canEdit ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Confirm delete TC">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-lg">
            <h2 className="text-lg font-semibold text-gray-900">Delete technical committee?</h2>
            <p className="mt-2 text-sm text-gray-600">
              Standards linked to this TC will have their TC unassigned (they remain under the same SHS). This cannot be undone.
            </p>
            {deleteMutation.error ? (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{deleteMutation.error.message}</div>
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
    </main>
  );
}
