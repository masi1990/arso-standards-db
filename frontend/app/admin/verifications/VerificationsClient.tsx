"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

type AdminRole = "SUPER_ADMIN" | "STANDARD_MANAGER" | "TC_MANAGER";

type PendingItem = {
  mappingId: string;
  standardId: string;
  standard: {
    arsNumber: string;
    titleEn: string;
    year: number;
    thcId: string;
    tcId: string | null;
  };
  currentMapping: {
    hsCode: string;
    isPrimary: boolean;
    validFrom: string;
    validTo: string | null;
    isVerified: boolean;
    verificationStatus: string;
  };
  verification: {
    id: string | null;
    status: string | null;
    verifierId: string | null;
    createdAt: string | null;
    verifiedAt: string | null;
    comments: string | null;
  };
  daysPending: number;
};

type PendingGroup = {
  thcId: string;
  tcGroups: Array<{ tcId: string | null; items: PendingItem[] }>;
};

type VerificationStats = {
  byTHC: Array<{ thcId: string; total: number; verified: number; inReview: number; completionRate: number }>;
  byTC: Array<{ tcId: string | null; total: number; verified: number; inReview: number; completionRate: number }>;
  completionRate: number;
  avgTime: number | null;
};

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error((body as { error?: string })?.error ?? `Request failed (${res.status})`) as Error & {
      status: number;
      code?: string;
    };
    err.status = res.status;
    err.code = (body as { code?: string })?.code;
    throw err;
  }
  return body as T;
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

function statusBadge(status: string | null) {
  if (!status) return "border-gray-200 bg-gray-50 text-gray-700";
  if (status === "IN_REVIEW") return "border-amber-200 bg-amber-50 text-amber-900";
  if (status === "VERIFIED") return "border-emerald-200 bg-emerald-50 text-emerald-900";
  return "border-slate-200 bg-slate-50 text-slate-800";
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close dialog" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <button type="button" className="rounded-lg px-2 py-1 text-sm text-gray-500 hover:bg-gray-50" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="mt-4">{children}</div>
        {footer ? <div className="mt-6 flex justify-end gap-2 border-t border-gray-100 pt-4">{footer}</div> : null}
      </div>
    </div>
  );
}

export default function VerificationsClient({ adminId, role }: { adminId: string; role: AdminRole }) {
  const queryClient = useQueryClient();
  const [thcFilter, setThcFilter] = React.useState("");
  const [tcFilter, setTcFilter] = React.useState("");
  const [verifyOpen, setVerifyOpen] = React.useState<PendingItem | null>(null);
  const [verifyComments, setVerifyComments] = React.useState("");
  const [changeOpen, setChangeOpen] = React.useState<PendingItem | null>(null);
  const [changeForm, setChangeForm] = React.useState({ proposedHsCode: "", reason: "", justification: "" });
  const [actionError, setActionError] = React.useState<string | null>(null);

  const pendingUrl = React.useMemo(() => {
    const p = new URLSearchParams();
    if (thcFilter.trim()) p.set("thcId", thcFilter.trim());
    if (tcFilter.trim()) p.set("tcId", tcFilter.trim());
    const q = p.toString();
    return `/api/manager/verifications/pending${q ? `?${q}` : ""}`;
  }, [thcFilter, tcFilter]);

  const isTcManager = role === "TC_MANAGER";

  const pendingQuery = useQuery({
    queryKey: ["managerVerificationsPending", pendingUrl],
    queryFn: () => fetchJson<PendingGroup[]>(pendingUrl),
    enabled: isTcManager,
  });

  const statsQuery = useQuery({
    queryKey: ["managerVerificationsStatistics"],
    queryFn: () => fetchJson<VerificationStats>("/api/manager/verifications/statistics"),
    enabled: isTcManager,
  });

  const startMutation = useMutation({
    mutationFn: (mappingId: string) =>
      fetchJson<{ verificationId: string }>(`/api/manager/verifications/${encodeURIComponent(mappingId)}/start`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["managerVerificationsPending"] });
      void queryClient.invalidateQueries({ queryKey: ["managerVerificationsStatistics"] });
    },
    onError: (e: Error) => setActionError(e.message),
  });

  const verifyMutation = useMutation({
    mutationFn: ({ verificationId, comments }: { verificationId: string; comments: string }) =>
      fetchJson(`/api/manager/verifications/${encodeURIComponent(verificationId)}/verify`, {
        method: "POST",
        body: JSON.stringify({ comments }),
      }),
    onSuccess: () => {
      setActionError(null);
      setVerifyOpen(null);
      setVerifyComments("");
      void queryClient.invalidateQueries({ queryKey: ["managerVerificationsPending"] });
      void queryClient.invalidateQueries({ queryKey: ["managerVerificationsStatistics"] });
    },
    onError: (e: Error) => setActionError(e.message),
  });

  const changeMutation = useMutation({
    mutationFn: ({
      verificationId,
      payload,
    }: {
      verificationId: string;
      payload: { proposedHsCode: string; reason: string; justification: string };
    }) =>
      fetchJson(`/api/manager/verifications/${encodeURIComponent(verificationId)}/change`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setActionError(null);
      setChangeOpen(null);
      setChangeForm({ proposedHsCode: "", reason: "", justification: "" });
      void queryClient.invalidateQueries({ queryKey: ["managerVerificationsPending"] });
      void queryClient.invalidateQueries({ queryKey: ["managerVerificationsStatistics"] });
    },
    onError: (e: Error) => setActionError(e.message),
  });

  if (!isTcManager) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <h2 className="text-lg font-semibold text-gray-900">Pending verifications</h2>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">
          HS code mapping reviews are performed by <span className="font-semibold text-gray-800">TC managers</span> who are assigned to the
          relevant technical harmonization committee (THC). The manager API for this workflow is limited to that role.
        </p>
        <p className="mt-3 text-sm text-gray-600">
          If you are a standard manager and need a mapping verified, ensure the correct TC manager is assigned to the THC in user management,
          or contact a super admin.
        </p>
      </div>
    );
  }

  const pending = pendingQuery.data ?? [];
  const totalRows = pending.reduce(
    (sum, g) => sum + g.tcGroups.reduce((s, tg) => s + tg.items.length, 0),
    0,
  );

  return (
    <div className="space-y-6">
      {actionError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {actionError}
        </div>
      ) : null}

      {statsQuery.data ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Your completion rate</div>
            <div className="mt-1 text-2xl font-bold text-gray-900">{statsQuery.data.completionRate.toFixed(1)}%</div>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Avg. time to verify</div>
            <div className="mt-1 text-2xl font-bold text-gray-900">
              {statsQuery.data.avgTime != null ? `${Math.round(statsQuery.data.avgTime / 60000)} min` : "—"}
            </div>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Queue (this view)</div>
            <div className="mt-1 text-2xl font-bold text-gray-900">{totalRows}</div>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <div>
          <label className="block text-xs font-semibold text-gray-500" htmlFor="thc-filter">
            Filter by THC id
          </label>
          <input
            id="thc-filter"
            className="mt-1 w-56 rounded-xl border border-gray-200 px-3 py-2 text-sm"
            placeholder="e.g. thc_…"
            value={thcFilter}
            onChange={(e) => setThcFilter(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-500" htmlFor="tc-filter">
            Filter by TC id
          </label>
          <input
            id="tc-filter"
            className="mt-1 w-56 rounded-xl border border-gray-200 px-3 py-2 text-sm"
            placeholder="Optional"
            value={tcFilter}
            onChange={(e) => setTcFilter(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-100"
          onClick={() => {
            setThcFilter("");
            setTcFilter("");
          }}
        >
          Clear filters
        </button>
      </div>

      {pendingQuery.isLoading ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-sm text-gray-500">Loading pending items…</div>
      ) : pendingQuery.isError ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {(pendingQuery.error as Error).message}
        </div>
      ) : totalRows === 0 ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-sm text-gray-600">
          No pending mappings for your THC assignments
          {thcFilter || tcFilter ? " with the current filters" : ""}.
        </div>
      ) : (
        <div className="space-y-8">
          {pending.map((group) => (
            <section key={group.thcId} className="rounded-2xl border border-gray-200 bg-white shadow-sm">
              <div className="border-b border-gray-100 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">
                  THC <span className="font-mono text-xs">{group.thcId}</span>
                </h3>
              </div>
              <div className="divide-y divide-gray-100">
                {group.tcGroups.map((tg) => (
                  <div key={tg.tcId ?? "__none__"}>
                    <div className="bg-gray-50 px-4 py-2 text-xs font-semibold text-gray-600">
                      TC {tg.tcId ? <span className="font-mono">{tg.tcId}</span> : <span className="text-gray-400">—</span>}
                    </div>
                    <ul className="divide-y divide-gray-100">
                      {tg.items.map((item) => {
                        const v = item.verification;
                        const inReview = v.status === "IN_REVIEW";
                        const mine = inReview && v.verifierId === adminId;
                        const otherReviewer = inReview && v.verifierId && v.verifierId !== adminId;

                        return (
                          <li key={item.mappingId} className="px-4 py-4">
                            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-gray-900">
                                  {item.standard.arsNumber} ({item.standard.year}) — {item.standard.titleEn}
                                </div>
                                <div className="mt-1 flex flex-wrap gap-2 text-xs text-gray-600">
                                  <span>
                                    HS: <span className="font-mono font-semibold text-gray-800">{item.currentMapping.hsCode}</span>
                                  </span>
                                  <span>{item.currentMapping.isPrimary ? "Primary" : "Secondary"}</span>
                                  <span>{item.daysPending}d in queue</span>
                                  <span
                                    className={cn(
                                      "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                                      statusBadge(v.status),
                                    )}
                                  >
                                    {v.status ?? "no verification"}
                                  </span>
                                  {otherReviewer ? (
                                    <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-900">
                                      In review by another manager
                                    </span>
                                  ) : null}
                                </div>
                                {v.comments ? (
                                  <div className="mt-2 text-xs text-gray-500">
                                    <span className="font-semibold text-gray-600">Notes: </span>
                                    {v.comments}
                                  </div>
                                ) : null}
                                <div className="mt-2 text-[11px] text-gray-400">
                                  Mapping <span className="font-mono">{item.mappingId}</span>
                                  {v.createdAt ? (
                                    <>
                                      {" "}
                                      · started {formatIso(v.createdAt)}
                                    </>
                                  ) : null}
                                </div>
                              </div>
                              <div className="flex shrink-0 flex-wrap gap-2">
                                {!inReview ? (
                                  <button
                                    type="button"
                                    disabled={startMutation.isPending}
                                    className="rounded-xl bg-slate-800 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                                    onClick={() => startMutation.mutate(item.mappingId)}
                                  >
                                    Start review
                                  </button>
                                ) : null}
                                {mine && v.id ? (
                                  <>
                                    <button
                                      type="button"
                                      className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-100"
                                      onClick={() => {
                                        setVerifyComments(v.comments ?? "");
                                        setVerifyOpen(item);
                                      }}
                                    >
                                      Approve mapping
                                    </button>
                                    <button
                                      type="button"
                                      className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100"
                                      onClick={() => {
                                        setChangeForm({ proposedHsCode: "", reason: "", justification: "" });
                                        setChangeOpen(item);
                                      }}
                                    >
                                      Request HS change
                                    </button>
                                  </>
                                ) : null}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <Modal
        open={verifyOpen != null}
        title="Approve mapping"
        onClose={() => {
          setVerifyOpen(null);
          setVerifyComments("");
        }}
        footer={
          <>
            <button
              type="button"
              className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              onClick={() => {
                setVerifyOpen(null);
                setVerifyComments("");
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={verifyMutation.isPending || !verifyOpen?.verification.id}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              onClick={() => {
                const id = verifyOpen?.verification.id;
                if (!id) return;
                verifyMutation.mutate({ verificationId: id, comments: verifyComments });
              }}
            >
              {verifyMutation.isPending ? "Saving…" : "Confirm verification"}
            </button>
          </>
        }
      >
        <p className="text-sm text-gray-600">
          Confirm that the current HS mapping is correct. Optional comments are stored on the verification record.
        </p>
        <label className="mt-4 block text-xs font-semibold text-gray-500" htmlFor="verify-comments">
          Comments (optional)
        </label>
        <textarea
          id="verify-comments"
          className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
          rows={4}
          value={verifyComments}
          onChange={(e) => setVerifyComments(e.target.value)}
        />
      </Modal>

      <Modal
        open={changeOpen != null}
        title="Request HS code change"
        onClose={() => {
          setChangeOpen(null);
          setChangeForm({ proposedHsCode: "", reason: "", justification: "" });
        }}
        footer={
          <>
            <button
              type="button"
              className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              onClick={() => {
                setChangeOpen(null);
                setChangeForm({ proposedHsCode: "", reason: "", justification: "" });
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                changeMutation.isPending ||
                !changeOpen?.verification.id ||
                !changeForm.proposedHsCode.trim() ||
                !changeForm.reason.trim() ||
                !changeForm.justification.trim()
              }
              className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              onClick={() => {
                const id = changeOpen?.verification.id;
                if (!id) return;
                changeMutation.mutate({
                  verificationId: id,
                  payload: {
                    proposedHsCode: changeForm.proposedHsCode.trim(),
                    reason: changeForm.reason.trim(),
                    justification: changeForm.justification.trim(),
                  },
                });
              }}
            >
              {changeMutation.isPending ? "Submitting…" : "Submit change request"}
            </button>
          </>
        }
      >
        <p className="text-sm text-gray-600">
          This opens a change request for leads and super admins. The proposed HS code must exist and be active in the tariff table.
        </p>
        <label className="mt-4 block text-xs font-semibold text-gray-500" htmlFor="proposed-hs">
          Proposed HS code
        </label>
        <input
          id="proposed-hs"
          className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-mono"
          value={changeForm.proposedHsCode}
          onChange={(e) => setChangeForm((f) => ({ ...f, proposedHsCode: e.target.value }))}
        />
        <label className="mt-3 block text-xs font-semibold text-gray-500" htmlFor="reason">
          Reason
        </label>
        <input
          id="reason"
          className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
          value={changeForm.reason}
          onChange={(e) => setChangeForm((f) => ({ ...f, reason: e.target.value }))}
        />
        <label className="mt-3 block text-xs font-semibold text-gray-500" htmlFor="justification">
          Justification
        </label>
        <textarea
          id="justification"
          className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
          rows={3}
          value={changeForm.justification}
          onChange={(e) => setChangeForm((f) => ({ ...f, justification: e.target.value }))}
        />
      </Modal>
    </div>
  );
}
