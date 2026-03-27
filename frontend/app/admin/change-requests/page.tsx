"use client";

import * as React from "react";

type Status = "PENDING" | "APPROVED" | "REJECTED";
type Req = {
  id: string;
  standard: string;
  title: string;
  thc: string;
  tc: string;
  currentHs: string;
  proposedHs: string;
  requestor: string;
  reason: string;
  justification: string;
  status: Status;
  date: string;
  reviewedAt?: string;
  reviewerComment?: string;
  hours?: number;
  attachments: string[];
  related: string[];
  audit: Array<{ id: string; at: string; actor: string; action: string; note?: string }>;
};

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function fmt(iso: string) {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t).toLocaleString();
}

function statusCls(s: Status) {
  if (s === "APPROVED") return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (s === "REJECTED") return "border-red-200 bg-red-50 text-red-800";
  return "border-amber-200 bg-amber-50 text-amber-800";
}

function data(): Req[] {
  const now = Date.now();
  return [
    {
      id: "r1",
      standard: "ARS 835:2016",
      title: "Fresh cassava",
      thc: "THC 02",
      tc: "ARSO/TC 12",
      currentHs: "0714.10.00",
      proposedHs: "0714.20.00",
      requestor: "Manager Jane",
      reason: "Tariff update",
      justification: "Latest tariff schedule revised subheading.",
      status: "PENDING",
      date: new Date(now - 1000 * 60 * 60 * 8).toISOString(),
      attachments: ["tariff-update-q1.pdf"],
      related: ["ARS 838:2016 - Cassava flour"],
      audit: [{ id: "a1", at: new Date(now - 1000 * 60 * 60 * 8).toISOString(), actor: "Manager Jane", action: "Submitted" }],
    },
    {
      id: "r2",
      standard: "ARS 1403:2018",
      title: "Extracted honey",
      thc: "THC 02",
      tc: "ARSO/TC 06",
      currentHs: "0409.00.00",
      proposedHs: "0409.00.10",
      requestor: "Manager Rose",
      reason: "Incorrect mapping",
      justification: "Current line is too broad for this standard.",
      status: "PENDING",
      date: new Date(now - 1000 * 60 * 60 * 30).toISOString(),
      attachments: ["mapping-review.xlsx"],
      related: ["ARS 1404:2018 - Roasted coffee beans"],
      audit: [{ id: "a2", at: new Date(now - 1000 * 60 * 60 * 30).toISOString(), actor: "Manager Rose", action: "Submitted" }],
    },
    {
      id: "r3",
      standard: "ARS 917:2015",
      title: "Dried mango slices",
      thc: "THC 02",
      tc: "ARSO/TC 18",
      currentHs: "0804.50.00",
      proposedHs: "0804.50.10",
      requestor: "Manager Peter",
      reason: "Committee recommendation",
      justification: "Committee recommendation memo.",
      status: "APPROVED",
      date: new Date(now - 1000 * 60 * 60 * 72).toISOString(),
      reviewedAt: new Date(now - 1000 * 60 * 60 * 48).toISOString(),
      reviewerComment: "Approved with evidence.",
      hours: 24,
      attachments: ["tc18-memo.pdf"],
      related: ["ARS 918:2015 - Tomato paste concentrate"],
      audit: [
        { id: "a3", at: new Date(now - 1000 * 60 * 60 * 72).toISOString(), actor: "Manager Peter", action: "Submitted" },
        { id: "a4", at: new Date(now - 1000 * 60 * 60 * 48).toISOString(), actor: "Admin", action: "Approved" },
      ],
    },
    {
      id: "r4",
      standard: "ARS 1021:2019",
      title: "Cement performance requirements",
      thc: "THC 05",
      tc: "ARSO/TC 22",
      currentHs: "2523.29.00",
      proposedHs: "2523.21.00",
      requestor: "Manager Alex",
      reason: "Incorrect mapping",
      justification: "Needs additional legal evidence.",
      status: "REJECTED",
      date: new Date(now - 1000 * 60 * 60 * 96).toISOString(),
      reviewedAt: new Date(now - 1000 * 60 * 60 * 80).toISOString(),
      reviewerComment: "Rejected pending stronger evidence.",
      hours: 16,
      attachments: [],
      related: ["ARS 1022:2019 - Cement test methods"],
      audit: [
        { id: "a5", at: new Date(now - 1000 * 60 * 60 * 96).toISOString(), actor: "Manager Alex", action: "Submitted" },
        { id: "a6", at: new Date(now - 1000 * 60 * 60 * 80).toISOString(), actor: "Admin", action: "Rejected" },
      ],
    },
  ];
}

function Card({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <div className="text-xs font-semibold tracking-wide text-gray-600">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-gray-900">{value}</div>
      {sub ? <div className="mt-1 text-xs text-gray-500">{sub}</div> : null}
    </div>
  );
}

export default function AdminChangeRequestsPage() {
  const [rows, setRows] = React.useState<Req[]>(() => data());
  const [status, setStatus] = React.useState<Status | "ALL">("PENDING");
  const [thc, setThc] = React.useState("ALL");
  const [tc, setTc] = React.useState("ALL");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [search, setSearch] = React.useState("");

  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [approveId, setApproveId] = React.useState<string | null>(null);
  const [rejectId, setRejectId] = React.useState<string | null>(null);
  const [approveComment, setApproveComment] = React.useState("");
  const [expireOld, setExpireOld] = React.useState(true);
  const [rejectReason, setRejectReason] = React.useState("Insufficient evidence");
  const [rejectFeedback, setRejectFeedback] = React.useState("");

  const thcOptions = React.useMemo(() => ["ALL", ...Array.from(new Set(rows.map((r) => r.thc)))], [rows]);
  const tcOptions = React.useMemo(() => ["ALL", ...Array.from(new Set(rows.map((r) => r.tc)))], [rows]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (status !== "ALL" && r.status !== status) return false;
      if (thc !== "ALL" && r.thc !== thc) return false;
      if (tc !== "ALL" && r.tc !== tc) return false;
      if (q && !`${r.standard} ${r.title}`.toLowerCase().includes(q)) return false;
      const ts = Date.parse(r.date);
      if (from) {
        const f = Date.parse(`${from}T00:00:00`);
        if (!Number.isNaN(f) && ts < f) return false;
      }
      if (to) {
        const t = Date.parse(`${to}T23:59:59`);
        if (!Number.isNaN(t) && ts > t) return false;
      }
      return true;
    });
  }, [rows, status, thc, tc, search, from, to]);

  const detail = rows.find((r) => r.id === detailId) ?? null;
  const toApprove = rows.find((r) => r.id === approveId) ?? null;
  const toReject = rows.find((r) => r.id === rejectId) ?? null;

  const stats = React.useMemo(() => {
    const processed = rows.filter((r) => r.status !== "PENDING");
    const approved = processed.filter((r) => r.status === "APPROVED").length;
    const rate = processed.length ? (approved / processed.length) * 100 : 0;
    const avg = processed.length ? processed.reduce((s, r) => s + (r.hours ?? 0), 0) / processed.length : 0;
    const reasonCounts = rows.reduce<Record<string, number>>((a, r) => {
      a[r.reason] = (a[r.reason] ?? 0) + 1;
      return a;
    }, {});
    const top = Object.entries(reasonCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return { rate, avg, top };
  }, [rows]);

  const approve = () => {
    if (!toApprove) return;
    const now = new Date().toISOString();
    const h = Math.max(1, Math.round((Date.parse(now) - Date.parse(toApprove.date)) / 36e5));
    setRows((prev) =>
      prev.map((r) =>
        r.id !== toApprove.id
          ? r
          : {
              ...r,
              status: "APPROVED",
              reviewedAt: now,
              reviewerComment: approveComment.trim() || "Approved.",
              hours: h,
              audit: [
                ...r.audit,
                {
                  id: `a-${Date.now()}`,
                  at: now,
                  actor: "Admin Reviewer",
                  action: "Approved",
                  note: expireOld ? "Old mapping expired." : "Old mapping retained.",
                },
              ],
            },
      ),
    );
    setApproveId(null);
  };

  const reject = () => {
    if (!toReject) return;
    const now = new Date().toISOString();
    const h = Math.max(1, Math.round((Date.parse(now) - Date.parse(toReject.date)) / 36e5));
    const msg = `${rejectReason}${rejectFeedback ? ` - ${rejectFeedback}` : ""}`;
    setRows((prev) =>
      prev.map((r) =>
        r.id !== toReject.id
          ? r
          : {
              ...r,
              status: "REJECTED",
              reviewedAt: now,
              reviewerComment: msg,
              hours: h,
              audit: [...r.audit, { id: `a-${Date.now()}`, at: now, actor: "Admin Reviewer", action: "Rejected", note: msg }],
            },
      ),
    );
    setRejectId(null);
  };

  return (
    <main className="min-h-screen">
      <div className="mx-auto w-full max-w-[1600px] px-4 py-8">
        <header className="mb-5 rounded-3xl border border-gray-200 bg-gray-50 p-5">
          <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
          <h1 className="mt-2 text-2xl font-semibold text-gray-900">Change Requests</h1>
        </header>

        <section className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <Card label="Approval rate" value={`${stats.rate.toFixed(1)}%`} />
          <Card label="Average processing time" value={`${stats.avg.toFixed(1)}h`} />
          <Card label="Most common reasons" value={stats.top[0]?.[0] ?? "-"} sub={stats.top.map(([k, v]) => `${k} (${v})`).join(" · ")} />
        </section>

        <section className="mb-5 rounded-3xl border border-gray-200 bg-gray-50 p-5">
          <div className="mb-3 text-sm font-semibold text-gray-900">Filters</div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <select value={status} onChange={(e) => setStatus(e.target.value as Status | "ALL")} className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm">
              <option value="ALL">ALL</option>
              <option value="PENDING">PENDING</option>
              <option value="APPROVED">APPROVED</option>
              <option value="REJECTED">REJECTED</option>
            </select>
            <select value={thc} onChange={(e) => setThc(e.target.value)} className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm">
              {thcOptions.map((x) => <option key={x}>{x}</option>)}
            </select>
            <select value={tc} onChange={(e) => setTc(e.target.value)} className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm">
              {tcOptions.map((x) => <option key={x}>{x}</option>)}
            </select>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm" />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search standard number/title" className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm" />
          </div>
        </section>

        <section className="rounded-3xl border border-gray-200 bg-gray-50 p-5">
          <div className="mb-3 text-sm font-semibold text-gray-900">Pending Requests View (default)</div>
          <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
            <table className="min-w-full border-separate border-spacing-0">
              <thead className="bg-gray-50">
                <tr>
                  {["Standard", "Current HS", "Proposed HS", "Requestor", "Reason", "Status", "Date", "Actions"].map((h) => (
                    <th key={h} className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={8} className="px-3 py-8 text-center text-sm text-gray-500">No requests found.</td></tr>
                ) : filtered.map((r) => (
                  <tr key={r.id} className="border-b border-gray-200 last:border-b-0">
                    <td className="px-3 py-3 text-sm"><div className="font-semibold text-gray-900">{r.standard}</div><div className="text-xs text-gray-600">{r.title}</div></td>
                    <td className="px-3 py-3 text-sm text-gray-700">{r.currentHs}</td>
                    <td className="px-3 py-3 text-sm text-gray-700">{r.proposedHs}</td>
                    <td className="px-3 py-3 text-sm text-gray-700">{r.requestor}</td>
                    <td className="px-3 py-3 text-sm text-gray-700">{r.reason}</td>
                    <td className="px-3 py-3 text-sm"><span className={cn("rounded-full border px-2 py-1 text-[11px] font-semibold", statusCls(r.status))}>{r.status}</span></td>
                    <td className="px-3 py-3 text-sm text-gray-600">{fmt(r.date)}</td>
                    <td className="px-3 py-3 text-sm">
                      <div className="flex flex-wrap justify-end gap-2">
                        <button onClick={() => setDetailId(r.id)} className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100">Details</button>
                        {r.status === "PENDING" ? (
                          <>
                            <button onClick={() => { setApproveId(r.id); setApproveComment(""); setExpireOld(true); }} className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">Approve</button>
                            <button onClick={() => { setRejectId(r.id); setRejectReason("Insufficient evidence"); setRejectFeedback(""); }} className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100">Reject</button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {toApprove ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-gray-200 bg-white p-5">
            <div className="text-lg font-semibold text-gray-900">Approval Modal</div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3"><div className="text-xs font-semibold text-gray-500">Current</div><div className="mt-1 text-sm font-semibold text-gray-900">{toApprove.currentHs}</div></div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><div className="text-xs font-semibold text-emerald-700">Proposed</div><div className="mt-1 text-sm font-semibold text-emerald-800">{toApprove.proposedHs}</div></div>
            </div>
            <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
              <div className="text-xs font-semibold text-gray-500">Justification</div>
              <div className="mt-1">{toApprove.justification}</div>
              <div className="mt-2 text-xs text-gray-500">Attachments: {toApprove.attachments.length ? toApprove.attachments.join(", ") : "None"}</div>
            </div>
            <textarea value={approveComment} onChange={(e) => setApproveComment(e.target.value)} rows={3} placeholder="Reviewer comments" className="mt-3 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm" />
            <label className="mt-3 flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={expireOld} onChange={(e) => setExpireOld(e.target.checked)} />
              Expire old mapping
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setApproveId(null)} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700">Cancel</button>
              <button onClick={approve} className="rounded-lg border border-slate-600 bg-slate-700 px-3 py-2 text-sm font-semibold text-white">Confirm</button>
            </div>
          </div>
        </div>
      ) : null}

      {toReject ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-5">
            <div className="text-lg font-semibold text-gray-900">Rejection Modal</div>
            <select value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} className="mt-3 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm">
              <option>Insufficient evidence</option>
              <option>Incorrect proposed HS code</option>
              <option>Policy mismatch</option>
              <option>Duplicate request</option>
            </select>
            <textarea value={rejectFeedback} onChange={(e) => setRejectFeedback(e.target.value)} rows={3} placeholder="Optional feedback to requestor" className="mt-3 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm" />
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setRejectId(null)} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700">Cancel</button>
              <button onClick={reject} className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">Confirm Reject</button>
            </div>
          </div>
        </div>
      ) : null}

      {detail ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4">
          <div className="w-full max-w-3xl rounded-2xl border border-gray-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-lg font-semibold text-gray-900">Request Detail View</div>
                <div className="text-sm text-gray-600">{detail.standard} - {detail.title}</div>
              </div>
              <button onClick={() => setDetailId(null)} className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700">Close</button>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm">
                <div><span className="font-semibold">Current HS:</span> {detail.currentHs}</div>
                <div><span className="font-semibold">Proposed HS:</span> {detail.proposedHs}</div>
                <div><span className="font-semibold">Reason:</span> {detail.reason}</div>
                <div><span className="font-semibold">Requestor:</span> {detail.requestor}</div>
              </div>
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm">
                <div className="font-semibold">Related standards</div>
                <ul className="mt-1 list-disc pl-5 text-gray-700">
                  {detail.related.map((x) => <li key={x}>{x}</li>)}
                </ul>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3">
              <div className="text-sm font-semibold text-gray-900">Audit trail</div>
              <div className="mt-2 space-y-2">
                {detail.audit.map((a) => (
                  <div key={a.id} className="rounded-lg border border-gray-200 bg-white p-2 text-sm text-gray-700">
                    <div className="font-semibold">{a.action}</div>
                    <div className="text-xs text-gray-500">{a.actor} · {fmt(a.at)}</div>
                    {a.note ? <div className="mt-1 text-xs text-gray-600">{a.note}</div> : null}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

