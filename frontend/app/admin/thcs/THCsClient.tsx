"use client";

import * as React from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

type AdminRole = "SUPER_ADMIN" | "STANDARD_MANAGER" | "TC_MANAGER";

type THCItem = {
  id: string;
  code: string;
  name: string;
  color: string | null;
  description?: string | null;
  tcCode?: string | null;
  tcName?: string | null;
  tcCount: number;
  /** All standards with this SHS (`Standard.thcId`). */
  standardCount: number;
  /** Standards whose `tcId` points to a TC under this same SHS (sums with TC rows when data is consistent). */
  standardCountUnderTcs: number;
  /** `standardCount` minus linked-to-TC count: no TC, or TC not under this SHS. */
  standardCountNotUnderTcs: number;
  verificationProgress: {
    verifiedStandards: number;
    totalStandards: number;
    percent: number;
  };
};

type TCItem = {
  id: string;
  code: string;
  name: string;
  thcId: string;
  standardCount: number;
};

type THCManager = {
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

type AdminUserDetailWithStats = {
  id: string;
  email: string;
  role: AdminRole;
  firstName: string | null;
  lastName: string | null;
  contactPhone: string | null;
  isActive: boolean;
  verificationStats?: {
    verificationsCompleted: number;
    verificationsInReview: number;
    avgVerificationTimeMs: number | null;
    lastVerifiedAt: string | null;
  };
};

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function displayName(user: { firstName?: string | null; lastName?: string | null; email?: string | null }) {
  const full = `${(user.firstName ?? "").trim()} ${(user.lastName ?? "").trim()}`.trim();
  return full || user.email || "Unknown";
}

function formatIso(iso: string | null) {
  if (!iso) return "—";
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
    return iso;
  }
}

function hexColorOrNull(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (/^#[0-9a-fA-F]{6}$/.test(v) || /^#[0-9a-fA-F]{3}$/.test(v)) return v;
  return null;
}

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
      <div className="w-full max-w-2xl rounded-3xl border border-gray-200 bg-white shadow-lg">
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

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });

  if (res.status === 401) {
    const next = encodeURIComponent("/admin/thcs");
    window.location.assign(`/admin/login?next=${next}`);
    throw new Error("Unauthorized");
  }

  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      raw && typeof raw === "object" && ("error" in raw || "message" in raw)
        ? String((raw as any).message ?? (raw as any).error)
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return raw as T;
}

export default function THCsClient({ adminId, role }: { adminId: string; role: AdminRole }) {
  const queryClient = useQueryClient();
  const canEdit = role === "SUPER_ADMIN";

  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const [thcEditId, setThcEditId] = React.useState<string | null>(null);
  const [tcModal, setTcModal] = React.useState<{ open: boolean; tcId: string | null; thcId: string | null }>({
    open: false,
    tcId: null,
    thcId: null,
  });

  const thcsQuery = useQuery<THCItem[], Error>({
    queryKey: ["adminTHCs"],
    staleTime: 10_000,
    queryFn: () => fetchJson<THCItem[]>("/api/admin/thcs?includeStats=true"),
  });

  const tcsQuery = useQuery<TCItem[], Error>({
    queryKey: ["adminTCs"],
    staleTime: 10_000,
    queryFn: () => fetchJson<TCItem[]>("/api/admin/tcs"),
  });

  const thcIds = React.useMemo(() => thcsQuery.data?.map((t) => t.id) ?? [], [thcsQuery.data]);
  const managersPerThc = useQueries({
    queries: thcIds.map((thcId) => ({
      queryKey: ["adminTHCManagers", thcId],
      enabled: !!thcId,
      staleTime: 10_000,
      queryFn: () => fetchJson<THCManager[]>(`/api/admin/thcs/${encodeURIComponent(thcId)}/managers`),
    })),
  });

  const managerIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const q of managersPerThc) {
      const rows = q.data ?? [];
      for (const m of rows) ids.add(m.adminUser.id);
    }
    return [...ids];
  }, [managersPerThc]);

  const managerDetailsQueries = useQueries({
    queries: managerIds.map((id) => ({
      queryKey: ["adminManagerDetail", id],
      enabled: !!id,
      staleTime: 20_000,
      queryFn: () => fetchJson<AdminUserDetailWithStats>(`/api/admin/users/${encodeURIComponent(id)}`),
    })),
  });

  const managerDetailById = React.useMemo(() => {
    const map = new Map<string, AdminUserDetailWithStats>();
    for (const q of managerDetailsQueries) {
      if (q.data) map.set(q.data.id, q.data);
    }
    return map;
  }, [managerDetailsQueries]);

  const managersByThcId = React.useMemo(() => {
    const map = new Map<string, THCManager[]>();
    thcIds.forEach((id, i) => {
      map.set(id, managersPerThc[i]?.data ?? []);
    });
    return map;
  }, [thcIds, managersPerThc]);

  const tcsByThcId = React.useMemo(() => {
    const map = new Map<string, TCItem[]>();
    for (const tc of tcsQuery.data ?? []) {
      const arr = map.get(tc.thcId) ?? [];
      arr.push(tc);
      map.set(tc.thcId, arr);
    }
    return map;
  }, [tcsQuery.data]);

  const [dragManagerId, setDragManagerId] = React.useState<string | null>(null);
  const [dragThcId, setDragThcId] = React.useState<string | null>(null);

  const assignManagerMutation = useMutation<
    unknown,
    Error,
    { thcId: string; adminUserId: string; isLead: boolean }
  >({
    mutationFn: ({ thcId, adminUserId, isLead }) =>
      fetchJson(`/api/admin/thcs/${encodeURIComponent(thcId)}/managers`, {
        method: "POST",
        body: JSON.stringify({ adminUserId, isLead }),
      }),
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["adminTHCManagers", vars.thcId] });
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
    },
  });

  const removeManagerMutation = useMutation<unknown, Error, { thcId: string; adminUserId: string }>({
    mutationFn: ({ thcId, adminUserId }) =>
      fetchJson(`/api/admin/thcs/${encodeURIComponent(thcId)}/managers/${encodeURIComponent(adminUserId)}`, {
        method: "DELETE",
      }),
    onSuccess: (_d, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["adminTHCManagers", vars.thcId] });
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
    },
  });

  const [createThcOpen, setCreateThcOpen] = React.useState(false);
  const [deleteThcId, setDeleteThcId] = React.useState<string | null>(null);
  const [createThcForm, setCreateThcForm] = React.useState({
    code: "",
    name: "",
    color: "",
    description: "",
    tcCode: "",
    tcName: "",
  });

  const thcUpdateMutation = useMutation<
    unknown,
    Error,
    { id: string; code: string; name: string; color: string | null; description: string; tcCode: string | null; tcName: string | null }
  >({
    mutationFn: ({ id, code, name, color, description, tcCode, tcName }) =>
      fetchJson(`/api/admin/thcs/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ code, name, color, description, tcCode, tcName }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
    },
  });

  const thcCreateMutation = useMutation<
    unknown,
    Error,
    { code: string; name: string; color: string | null; description: string; tcCode: string | null; tcName: string | null }
  >({
    mutationFn: (body) =>
      fetchJson(`/api/admin/thcs`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
      setCreateThcOpen(false);
      setCreateThcForm({ code: "", name: "", color: "", description: "", tcCode: "", tcName: "" });
    },
  });

  const thcDeleteMutation = useMutation<unknown, Error, { id: string }>({
    mutationFn: ({ id }) => fetchJson(`/api/admin/thcs/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
      void queryClient.invalidateQueries({ queryKey: ["adminTCs"] });
      setDeleteThcId(null);
    },
  });

  const tcCreateMutation = useMutation<unknown, Error, { code: string; name: string; description: string; thcId: string }>({
    mutationFn: ({ code, name, description, thcId }) =>
      fetchJson(`/api/admin/tcs`, {
        method: "POST",
        body: JSON.stringify({ code, name, description, thcId }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["adminTCs"] });
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
    },
  });

  const tcUpdateMutation = useMutation<unknown, Error, { id: string; code: string; name: string; description: string; thcId?: string }>({
    mutationFn: ({ id, code, name, description, thcId }) =>
      fetchJson(`/api/admin/tcs/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ code, name, description, thcId }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["adminTCs"] });
      void queryClient.invalidateQueries({ queryKey: ["adminTHCs"] });
    },
  });

  const [thcForm, setThcForm] = React.useState({
    code: "",
    name: "",
    color: "",
    description: "",
    tcCode: "",
    tcName: "",
  });
  const editingTHC = React.useMemo(() => (thcsQuery.data ?? []).find((t) => t.id === thcEditId) ?? null, [thcsQuery.data, thcEditId]);

  React.useEffect(() => {
    if (!editingTHC) return;
    setThcForm({
      code: editingTHC.code,
      name: editingTHC.name,
      color: editingTHC.color ?? "",
      description: editingTHC.description ?? "",
      tcCode: editingTHC.tcCode ?? "",
      tcName: editingTHC.tcName ?? "",
    });
  }, [editingTHC]);

  const thcDuplicateCreateCode = React.useMemo(() => {
    const entered = createThcForm.code.trim().toLowerCase();
    if (!entered) return false;
    return (thcsQuery.data ?? []).some((t) => t.code.trim().toLowerCase() === entered);
  }, [createThcForm.code, thcsQuery.data]);

  const [tcForm, setTcForm] = React.useState({
    code: "",
    name: "",
    description: "",
    thcId: "",
  });
  const editingTC = React.useMemo(() => (tcsQuery.data ?? []).find((x) => x.id === tcModal.tcId) ?? null, [tcsQuery.data, tcModal.tcId]);

  React.useEffect(() => {
    if (!tcModal.open) return;
    if (editingTC) {
      setTcForm({ code: editingTC.code, name: editingTC.name, description: "", thcId: editingTC.thcId });
    } else {
      setTcForm({ code: "", name: "", description: "", thcId: tcModal.thcId ?? "" });
    }
  }, [tcModal.open, tcModal.thcId, editingTC]);

  const tcDuplicateCode = React.useMemo(() => {
    const entered = tcForm.code.trim().toLowerCase();
    if (!entered) return false;
    return (tcsQuery.data ?? []).some((tc) => tc.code.trim().toLowerCase() === entered && tc.id !== (editingTC?.id ?? ""));
  }, [tcForm.code, tcsQuery.data, editingTC]);

  const pendingByThc = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const thcId of thcIds) {
      const managers = managersByThcId.get(thcId) ?? [];
      const pending = managers.reduce((sum, m) => {
        return sum + (managerDetailById.get(m.adminUser.id)?.verificationStats?.verificationsInReview ?? 0);
      }, 0);
      map.set(thcId, pending);
    }
    return map;
  }, [thcIds, managersByThcId, managerDetailById]);

  if (thcsQuery.isLoading || tcsQuery.isLoading) {
    return (
      <main className="min-h-screen" id="main">
        <div className="mx-auto w-full max-w-7xl px-4 py-10">
          <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8">
            <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
            <h1 className="mt-2 text-2xl font-semibold text-gray-900">SHS Management</h1>
            <div className="mt-4 text-sm text-gray-700">Loading SHS data…</div>
          </div>
        </div>
      </main>
    );
  }

  if (thcsQuery.error || tcsQuery.error) {
    return (
      <main className="min-h-screen" id="main">
        <div className="mx-auto w-full max-w-7xl px-4 py-10">
          <div className="rounded-3xl border border-red-200 bg-red-50 p-6 sm:p-8 text-red-800">
            {thcsQuery.error?.message ?? tcsQuery.error?.message ?? "Failed to load SHS/TC data."}
          </div>
        </div>
      </main>
    );
  }

  const thcs = thcsQuery.data ?? [];

  return (
    <main className="min-h-screen" id="main">
      <div className="mx-auto w-full max-w-7xl px-4 py-10">
        <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8">
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
              <h1 className="mt-2 text-2xl font-semibold text-gray-900">SHS Management</h1>
              <div className="mt-1 text-sm text-gray-600">Expand an SHS (Standards Harmonisation Sector) to manage technical committees and assigned TC managers.</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!canEdit ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">Read/write actions require SUPER_ADMIN</div>
              ) : null}
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => setCreateThcOpen(true)}
                  className="rounded-xl border border-slate-600 bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-600"
                >
                  Create SHS
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-6 space-y-3">
            {thcs.map((thc) => {
              const isOpen = !!expanded[thc.id];
              const tcs = tcsByThcId.get(thc.id) ?? [];
              const managers = managersByThcId.get(thc.id) ?? [];
              const pending = pendingByThc.get(thc.id) ?? 0;

              return (
                <section key={thc.id} className="rounded-2xl border border-gray-200 bg-gray-50">
                  <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExpanded((p) => ({ ...p, [thc.id]: !p[thc.id] }))}
                          className="rounded-xl border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                        >
                          {isOpen ? "Hide" : "Expand"}
                        </button>
                        <span className="rounded-xl border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700">{thc.code}</span>
                        <span className="text-sm font-semibold text-gray-900">{thc.name}</span>
                        {thc.color ? <span className="inline-block h-4 w-4 rounded-full border border-gray-300" style={{ background: thc.color }} aria-label={`Color ${thc.color}`} /> : null}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                        <span className="rounded-xl border border-gray-200 bg-white px-2 py-1">TC count: {thc.tcCount}</span>
                        <span className="rounded-xl border border-gray-200 bg-white px-2 py-1">
                          Standards (SHS): {thc.standardCount}
                          {thc.standardCount > 0 ? (
                            <>
                              {" "}
                              · under TCs: {thc.standardCountUnderTcs ?? 0}
                              {(thc.standardCountNotUnderTcs ?? 0) > 0 ? (
                                <span className="text-amber-800">
                                  {" "}
                                  · not linked to a TC: {thc.standardCountNotUnderTcs}
                                </span>
                              ) : null}
                            </>
                          ) : null}
                        </span>
                        <span className="rounded-xl border border-gray-200 bg-white px-2 py-1">Pending verifications: {pending}</span>
                      </div>
                      {(thc.standardCountUnderTcs ?? 0) > 0 &&
                      tcs.reduce((s, tc) => s + tc.standardCount, 0) !== (thc.standardCountUnderTcs ?? 0) ? (
                        <div className="mt-1 text-[11px] text-amber-800">
                          TC rows sum to {tcs.reduce((s, tc) => s + tc.standardCount, 0)} standards; “under TCs” is{" "}
                          {thc.standardCountUnderTcs}. If this differs, some standards may reference a TC outside this SHS.
                        </div>
                      ) : null}
                      <div className="mt-2">
                        <div className="text-[11px] font-semibold text-gray-600">Verification progress</div>
                        <div className="mt-1 h-2 w-full max-w-md overflow-hidden rounded-full bg-gray-200">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(0, Math.min(100, thc.verificationProgress.percent))}%` }} />
                        </div>
                        <div className="mt-1 text-[11px] text-gray-500">
                          {thc.verificationProgress.verifiedStandards}/{thc.verificationProgress.totalStandards} verified ({thc.verificationProgress.percent}%)
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => setThcEditId(thc.id)}
                        className={cn(
                          "rounded-xl border px-3 py-2 text-xs font-semibold",
                          canEdit ? "border-gray-200 bg-white text-gray-700 hover:bg-gray-100" : "border-gray-200 bg-white text-gray-400 cursor-not-allowed",
                        )}
                      >
                        Edit
                      </button>
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => setDeleteThcId(thc.id)}
                          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                        >
                          Delete
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setExpanded((p) => ({ ...p, [thc.id]: true }));
                          setThcEditId(canEdit ? thc.id : null);
                        }}
                        className="rounded-xl border border-slate-600 bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-600"
                      >
                        Manage Managers
                      </button>
                    </div>
                  </div>

                  {isOpen ? (
                    <div className="border-t border-gray-200 p-4">
                      <div className="rounded-2xl border border-gray-200 bg-white p-4">
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <div className="text-sm font-semibold text-gray-900">Technical Committees</div>
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => setTcModal({ open: true, tcId: null, thcId: thc.id })}
                            className={cn(
                              "rounded-xl border px-3 py-2 text-xs font-semibold",
                              canEdit ? "border-gray-200 bg-white text-gray-700 hover:bg-gray-100" : "border-gray-200 bg-white text-gray-400 cursor-not-allowed",
                            )}
                          >
                            Add new TC
                          </button>
                        </div>
                        <div className="space-y-2">
                          {tcs.length === 0 ? (
                            <div className="text-sm text-gray-600">No technical committees under this SHS.</div>
                          ) : (
                            tcs.map((tc) => (
                              <div key={tc.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-gray-900">
                                    {tc.code} - {tc.name}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="rounded-xl border border-gray-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700">
                                    {tc.standardCount} standards
                                  </span>
                                  <button
                                    type="button"
                                    disabled={!canEdit}
                                    onClick={() => setTcModal({ open: true, tcId: tc.id, thcId: tc.thcId })}
                                    className={cn(
                                      "rounded-xl border px-2 py-1 text-xs font-semibold",
                                      canEdit ? "border-gray-200 bg-white text-gray-700 hover:bg-gray-100" : "border-gray-200 bg-white text-gray-400 cursor-not-allowed",
                                    )}
                                  >
                                    Edit
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="mt-3 rounded-2xl border border-gray-200 bg-white p-4">
                        <div className="mb-3 text-sm font-semibold text-gray-900">Assigned Managers</div>
                        <div className="space-y-2">
                          {managers.length === 0 ? (
                            <div className="text-sm text-gray-600">No managers assigned.</div>
                          ) : (
                            managers.map((m) => {
                              const managerName = displayName(m.adminUser);
                              const pendingForManager = managerDetailById.get(m.adminUser.id)?.verificationStats?.verificationsInReview ?? 0;
                              const isDragSource = dragManagerId === m.adminUser.id && dragThcId === thc.id;
                              return (
                                <div
                                  key={m.adminUser.id}
                                  draggable={canEdit}
                                  onDragStart={() => {
                                    setDragManagerId(m.adminUser.id);
                                    setDragThcId(thc.id);
                                  }}
                                  onDragEnd={() => {
                                    setDragManagerId(null);
                                    setDragThcId(null);
                                  }}
                                  className={cn(
                                    "flex items-center justify-between gap-3 rounded-xl border px-3 py-2",
                                    m.isLead ? "border-emerald-200 bg-emerald-50" : "border-gray-200 bg-gray-50",
                                    isDragSource ? "opacity-60" : "",
                                  )}
                                >
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold text-gray-900">
                                      {managerName} {m.isLead ? <span className="ml-1 rounded-lg border border-emerald-300 bg-emerald-100 px-1.5 py-0.5 text-[10px]">Lead</span> : null}
                                    </div>
                                    <div className="text-xs text-gray-600">{m.adminUser.email}</div>
                                    <div className="mt-1 text-[11px] text-gray-500">
                                      Pending verifications: {pendingForManager} • Assigned: {formatIso(m.assignedAt)}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    {canEdit ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (m.isLead) return;
                                          assignManagerMutation.mutate({ thcId: thc.id, adminUserId: m.adminUser.id, isLead: true });
                                        }}
                                        className={cn(
                                          "rounded-xl border px-2 py-1 text-xs font-semibold",
                                          m.isLead ? "border-emerald-200 bg-emerald-50 text-emerald-800 cursor-default" : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100",
                                        )}
                                      >
                                        {m.isLead ? "Lead" : "Set Lead"}
                                      </button>
                                    ) : null}
                                    {canEdit ? (
                                      <button
                                        type="button"
                                        onClick={() => removeManagerMutation.mutate({ thcId: thc.id, adminUserId: m.adminUser.id })}
                                        className="rounded-xl border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                                      >
                                        Remove
                                      </button>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>

                        {canEdit ? (
                          <div
                            className={cn(
                              "mt-3 rounded-xl border border-dashed p-3 text-xs",
                              dragManagerId && dragThcId === thc.id ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-gray-300 bg-gray-50 text-gray-600",
                            )}
                            onDragOver={(e) => {
                              e.preventDefault();
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (!dragManagerId || dragThcId !== thc.id) return;
                              assignManagerMutation.mutate({ thcId: thc.id, adminUserId: dragManagerId, isLead: true });
                            }}
                          >
                            Drag a manager row here to make them lead.
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        </div>
      </div>

      <Modal
        open={!!thcEditId}
        title="Edit SHS"
        onClose={() => setThcEditId(null)}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setThcEditId(null)}
              className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canEdit || !editingTHC || thcUpdateMutation.isPending}
              onClick={() => {
                if (!editingTHC) return;
                thcUpdateMutation.mutate({
                  id: editingTHC.id,
                  code: thcForm.code.trim(),
                  name: thcForm.name.trim(),
                  color: hexColorOrNull(thcForm.color),
                  description: thcForm.description,
                  tcCode: thcForm.tcCode.trim() ? thcForm.tcCode.trim() : null,
                  tcName: thcForm.tcName.trim() ? thcForm.tcName.trim() : null,
                });
              }}
              className={cn(
                "rounded-xl px-3 py-2 text-sm font-semibold",
                !canEdit ? "border border-gray-200 bg-white text-gray-400 cursor-not-allowed" : "bg-slate-700 text-white hover:bg-slate-600",
              )}
            >
              {thcUpdateMutation.isPending ? "Saving…" : "Save SHS"}
            </button>
          </div>
        }
      >
        {!editingTHC ? (
          <div className="text-sm text-gray-700">Loading SHS…</div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="thc-code">
                  Code
                </label>
                <input
                  id="thc-code"
                  value={thcForm.code}
                  onChange={(e) => setThcForm((p) => ({ ...p, code: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="thc-name">
                  Name
                </label>
                <input
                  id="thc-name"
                  value={thcForm.name}
                  onChange={(e) => setThcForm((p) => ({ ...p, name: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="thc-color">
                  Color
                </label>
                <input
                  id="thc-color"
                  value={thcForm.color}
                  onChange={(e) => setThcForm((p) => ({ ...p, color: e.target.value }))}
                  placeholder="#0EA5E9"
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-end">
                <div className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600">
                  Preview:{" "}
                  <span
                    className="ml-1 inline-block h-4 w-4 rounded-full border border-gray-300 align-middle"
                    style={{ background: hexColorOrNull(thcForm.color) ?? "#ffffff" }}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="thc-description">
                Description
              </label>
              <textarea
                id="thc-description"
                value={thcForm.description}
                onChange={(e) => setThcForm((p) => ({ ...p, description: e.target.value }))}
                className="mt-1 min-h-[88px] w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="thc-tc-code">
                  TC code (metadata)
                </label>
                <input
                  id="thc-tc-code"
                  value={thcForm.tcCode}
                  onChange={(e) => setThcForm((p) => ({ ...p, tcCode: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="thc-tc-name">
                  TC name (metadata)
                </label>
                <input
                  id="thc-tc-name"
                  value={thcForm.tcName}
                  onChange={(e) => setThcForm((p) => ({ ...p, tcName: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {thcUpdateMutation.error ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{thcUpdateMutation.error.message}</div>
            ) : null}
          </div>
        )}
      </Modal>

      <Modal
        open={tcModal.open}
        title={tcModal.tcId ? "Edit Technical Committee" : "Create Technical Committee"}
        onClose={() => setTcModal({ open: false, tcId: null, thcId: null })}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTcModal({ open: false, tcId: null, thcId: null })}
              className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canEdit || tcDuplicateCode || !tcForm.code.trim() || !tcForm.name.trim() || !tcForm.thcId}
              onClick={() => {
                const payload = {
                  code: tcForm.code.trim(),
                  name: tcForm.name.trim(),
                  description: tcForm.description,
                  thcId: tcForm.thcId,
                };
                if (tcModal.tcId) {
                  tcUpdateMutation.mutate(
                    { ...payload, id: tcModal.tcId },
                    {
                      onSuccess: () => setTcModal({ open: false, tcId: null, thcId: null }),
                    },
                  );
                } else {
                  tcCreateMutation.mutate(payload, {
                    onSuccess: () => setTcModal({ open: false, tcId: null, thcId: null }),
                  });
                }
              }}
              className={cn(
                "rounded-xl px-3 py-2 text-sm font-semibold",
                !canEdit || tcDuplicateCode || !tcForm.code.trim() || !tcForm.name.trim() || !tcForm.thcId
                  ? "border border-gray-200 bg-white text-gray-400 cursor-not-allowed"
                  : "bg-slate-700 text-white hover:bg-slate-600",
              )}
            >
              {tcModal.tcId ? "Save TC" : "Create TC"}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="tc-code">
                TC Code
              </label>
              <input
                id="tc-code"
                value={tcForm.code}
                onChange={(e) => setTcForm((p) => ({ ...p, code: e.target.value }))}
                className={cn("mt-1 w-full rounded-xl border bg-gray-50 px-3 py-2 text-sm", tcDuplicateCode ? "border-red-300" : "border-gray-200")}
              />
              {tcDuplicateCode ? <div className="mt-1 text-xs text-red-700">A TC with this code already exists.</div> : null}
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="tc-name">
                TC Name
              </label>
              <input
                id="tc-name"
                value={tcForm.name}
                onChange={(e) => setTcForm((p) => ({ ...p, name: e.target.value }))}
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
              value={tcForm.thcId}
              onChange={(e) => setTcForm((p) => ({ ...p, thcId: e.target.value }))}
              disabled={!!tcModal.tcId}
              className={cn(
                "mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm",
                tcModal.tcId ? "text-gray-500" : "text-gray-900",
              )}
            >
              <option value="">Select SHS…</option>
              {thcs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} - {t.name}
                </option>
              ))}
            </select>
            {tcModal.tcId ? <div className="mt-1 text-[11px] text-gray-500">SHS cannot be changed in this edit flow (unless backend update route includes thcId).</div> : null}
          </div>

          <div>
            <label className="text-xs font-semibold text-gray-600" htmlFor="tc-description">
              Description
            </label>
            <textarea
              id="tc-description"
              value={tcForm.description}
              onChange={(e) => setTcForm((p) => ({ ...p, description: e.target.value }))}
              className="mt-1 min-h-[88px] w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
            />
          </div>

          {tcCreateMutation.error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{tcCreateMutation.error.message}</div>
          ) : null}
          {tcUpdateMutation.error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{tcUpdateMutation.error.message}</div>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={createThcOpen}
        title="Create SHS"
        onClose={() => setCreateThcOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateThcOpen(false)}
              className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={thcCreateMutation.isPending || thcDuplicateCreateCode || !createThcForm.code.trim() || !createThcForm.name.trim()}
              onClick={() => {
                thcCreateMutation.mutate({
                  code: createThcForm.code.trim(),
                  name: createThcForm.name.trim(),
                  color: hexColorOrNull(createThcForm.color),
                  description: createThcForm.description,
                  tcCode: createThcForm.tcCode.trim() ? createThcForm.tcCode.trim() : null,
                  tcName: createThcForm.tcName.trim() ? createThcForm.tcName.trim() : null,
                });
              }}
              className={cn(
                "rounded-xl px-3 py-2 text-sm font-semibold",
                thcDuplicateCreateCode || !createThcForm.code.trim() || !createThcForm.name.trim()
                  ? "border border-gray-200 bg-white text-gray-400 cursor-not-allowed"
                  : "bg-slate-700 text-white hover:bg-slate-600",
              )}
            >
              {thcCreateMutation.isPending ? "Creating…" : "Create SHS"}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="create-thc-code">
                Code
              </label>
              <input
                id="create-thc-code"
                value={createThcForm.code}
                onChange={(e) => setCreateThcForm((p) => ({ ...p, code: e.target.value }))}
                className={cn("mt-1 w-full rounded-xl border bg-gray-50 px-3 py-2 text-sm", thcDuplicateCreateCode ? "border-red-300" : "border-gray-200")}
              />
              {thcDuplicateCreateCode ? <div className="mt-1 text-xs text-red-700">An SHS with this code already exists.</div> : null}
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="create-thc-name">
                Name
              </label>
              <input
                id="create-thc-name"
                value={createThcForm.name}
                onChange={(e) => setCreateThcForm((p) => ({ ...p, name: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="create-thc-color">
                Color
              </label>
              <input
                id="create-thc-color"
                value={createThcForm.color}
                onChange={(e) => setCreateThcForm((p) => ({ ...p, color: e.target.value }))}
                placeholder="#0EA5E9"
                className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
              />
            </div>
            <div />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="create-thc-tc-code">
                TC code (metadata)
              </label>
              <input
                id="create-thc-tc-code"
                value={createThcForm.tcCode}
                onChange={(e) => setCreateThcForm((p) => ({ ...p, tcCode: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="create-thc-tc-name">
                TC name (metadata)
              </label>
              <input
                id="create-thc-tc-name"
                value={createThcForm.tcName}
                onChange={(e) => setCreateThcForm((p) => ({ ...p, tcName: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-600" htmlFor="create-thc-description">
              Description
            </label>
            <textarea
              id="create-thc-description"
              value={createThcForm.description}
              onChange={(e) => setCreateThcForm((p) => ({ ...p, description: e.target.value }))}
              className="mt-1 min-h-[88px] w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
            />
          </div>
          {thcCreateMutation.error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{thcCreateMutation.error.message}</div>
          ) : null}
        </div>
      </Modal>

      {deleteThcId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Confirm delete SHS">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-lg">
            <h2 className="text-lg font-semibold text-gray-900">Delete SHS?</h2>
            <p className="mt-2 text-sm text-gray-600">
              This only works when the SHS has no technical committees and no standards. Remove or reassign those first if deletion is blocked.
            </p>
            {deleteThcId ? (
              <p className="mt-2 text-xs text-gray-500">
                Target: {(thcsQuery.data ?? []).find((t) => t.id === deleteThcId)?.code ?? deleteThcId}
              </p>
            ) : null}
            {thcDeleteMutation.error ? (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{thcDeleteMutation.error.message}</div>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteThcId(null);
                  thcDeleteMutation.reset();
                }}
                className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={thcDeleteMutation.isPending}
                onClick={() => {
                  if (deleteThcId) thcDeleteMutation.mutate({ id: deleteThcId });
                }}
                className="rounded-xl border border-rose-600 bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-600 disabled:opacity-60"
              >
                {thcDeleteMutation.isPending ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

