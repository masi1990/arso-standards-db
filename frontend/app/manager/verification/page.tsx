"use client";

import * as React from "react";
import { THCTreeView } from "@/components/technical/THCTreeView";

type Priority = "Urgent" | "High" | "Medium" | "Low";
type VerificationStatus = "PENDING" | "VERIFIED";

type VerificationItem = {
  id: string;
  arsCode: string;
  title: string;
  hsCode: string;
  hsDescription: string;
  daysPending: number;
  priority: Priority;
  status: VerificationStatus;
};

type TcGroup = {
  id: string;
  code: string;
  name: string;
  items: VerificationItem[];
};

type ThcGroup = {
  id: string;
  code: string;
  name: string;
  tcs: TcGroup[];
};

type VerifiedRecord = {
  id: string;
  itemLabel: string;
  verifiedBy: string;
  verifiedAt: string;
  comment: string;
};

type HsOption = {
  code: string;
  description: string;
};

const managerName = "Manager Jane N.";

const hsOptions: HsOption[] = [
  { code: "0714.10.00", description: "Fresh cassava roots" },
  { code: "1106.20.00", description: "Cassava flour and meal" },
  { code: "0409.00.00", description: "Natural honey" },
  { code: "0901.21.00", description: "Roasted coffee, not decaffeinated" },
  { code: "1801.00.00", description: "Cocoa beans, whole or broken" },
  { code: "1905.90.90", description: "Other baked products" },
];

const initialGroups: ThcGroup[] = [
  {
    id: "thc-02",
    code: "THC 02",
    name: "Agriculture and Food Products",
    tcs: [
      {
        id: "tc-12",
        code: "ARSO/TC 12",
        name: "Cereals, Pulses and Derived Products",
        items: [
          {
            id: "v-1",
            arsCode: "ARS 835:2016",
            title: "Fresh cassava",
            hsCode: "0714.10.00",
            hsDescription: "Fresh cassava roots",
            daysPending: 3,
            priority: "High",
            status: "PENDING",
          },
          {
            id: "v-2",
            arsCode: "ARS 838:2016",
            title: "Cassava flour",
            hsCode: "1106.20.00",
            hsDescription: "Cassava flour and meal",
            daysPending: 1,
            priority: "Medium",
            status: "PENDING",
          },
          {
            id: "v-3",
            arsCode: "ARS 841:2019",
            title: "Composite cereal flour",
            hsCode: "1905.90.90",
            hsDescription: "Other baked products",
            daysPending: 2,
            priority: "Low",
            status: "PENDING",
          },
        ],
      },
      {
        id: "tc-06",
        code: "ARSO/TC 06",
        name: "Coffee, Cocoa, Tea",
        items: [
          {
            id: "v-4",
            arsCode: "ARS 1403:2018",
            title: "Extracted honey",
            hsCode: "0409.00.00",
            hsDescription: "Natural honey",
            daysPending: 5,
            priority: "Urgent",
            status: "PENDING",
          },
          {
            id: "v-5",
            arsCode: "ARS 1404:2018",
            title: "Roasted coffee beans",
            hsCode: "0901.21.00",
            hsDescription: "Roasted coffee, not decaffeinated",
            daysPending: 2,
            priority: "High",
            status: "PENDING",
          },
        ],
      },
      {
        id: "tc-18",
        code: "ARSO/TC 18",
        name: "Fruit and Vegetable Products",
        items: [
          {
            id: "v-6",
            arsCode: "ARS 917:2015",
            title: "Dried mango slices",
            hsCode: "0714.10.00",
            hsDescription: "Fresh cassava roots",
            daysPending: 4,
            priority: "High",
            status: "PENDING",
          },
          {
            id: "v-7",
            arsCode: "ARS 918:2015",
            title: "Tomato paste concentrate",
            hsCode: "1905.90.90",
            hsDescription: "Other baked products",
            daysPending: 2,
            priority: "Medium",
            status: "PENDING",
          },
          {
            id: "v-8",
            arsCode: "ARS 919:2015",
            title: "Dried cassava chips",
            hsCode: "1106.20.00",
            hsDescription: "Cassava flour and meal",
            daysPending: 1,
            priority: "Low",
            status: "PENDING",
          },
        ],
      },
    ],
  },
];

const initialRecentlyVerified: VerifiedRecord[] = [
  { id: "rv-1", itemLabel: "ARS 801:2014 - Maize grain", verifiedBy: "Manager Peter", verifiedAt: new Date(Date.now() - 1000 * 60 * 10).toISOString(), comment: "Confirmed against latest tariff notes." },
  { id: "rv-2", itemLabel: "ARS 802:2014 - Millet grain", verifiedBy: "Manager Rose", verifiedAt: new Date(Date.now() - 1000 * 60 * 40).toISOString(), comment: "No change required." },
  { id: "rv-3", itemLabel: "ARS 803:2014 - Sorghum grain", verifiedBy: "Manager Jane N.", verifiedAt: new Date(Date.now() - 1000 * 60 * 90).toISOString(), comment: "Verified with committee recommendation." },
];

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function priorityClass(priority: Priority) {
  if (priority === "Urgent") return "bg-red-50 text-red-800 border-red-200";
  if (priority === "High") return "bg-amber-50 text-amber-800 border-amber-200";
  if (priority === "Medium") return "bg-sky-50 text-sky-800 border-sky-200";
  return "bg-gray-100 text-gray-700 border-gray-200";
}

function pendingFlag(days: number) {
  if (days >= 5) return "🔴";
  if (days >= 3) return "⚠️";
  return "";
}

function flattenPending(groups: ThcGroup[]) {
  return groups.flatMap((thc) => thc.tcs.flatMap((tc) => tc.items.filter((i) => i.status === "PENDING")));
}

function updateItemInGroups(groups: ThcGroup[], itemId: string, updater: (item: VerificationItem) => VerificationItem): ThcGroup[] {
  return groups.map((thc) => ({
    ...thc,
    tcs: thc.tcs.map((tc) => ({
      ...tc,
      items: tc.items.map((item) => (item.id === itemId ? updater(item) : item)),
    })),
  }));
}

function countThcPending(thc: ThcGroup) {
  return thc.tcs.reduce((sum, tc) => sum + tc.items.filter((i) => i.status === "PENDING").length, 0);
}

function countTcPending(tc: TcGroup) {
  return tc.items.filter((i) => i.status === "PENDING").length;
}

function StatCard({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <div className="text-xs font-semibold tracking-wide text-gray-600">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-gray-900">{value}</div>
      {sub ? <div className="mt-1 text-xs text-gray-500">{sub}</div> : null}
    </div>
  );
}

export default function ManagerVerificationPage() {
  const [groups, setGroups] = React.useState<ThcGroup[]>(initialGroups);
  const [recentlyVerified, setRecentlyVerified] = React.useState<VerifiedRecord[]>(initialRecentlyVerified);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [batchComment, setBatchComment] = React.useState("");
  const [activeVerifyItemId, setActiveVerifyItemId] = React.useState<string | null>(null);
  const [verifyComment, setVerifyComment] = React.useState("");
  const [activeChangeItemId, setActiveChangeItemId] = React.useState<string | null>(null);
  const [changeReason, setChangeReason] = React.useState("Incorrect mapping");
  const [changeJustification, setChangeJustification] = React.useState("");
  const [newHsQuery, setNewHsQuery] = React.useState("");
  const [selectedNewHsCode, setSelectedNewHsCode] = React.useState("");
  const [supportingFileName, setSupportingFileName] = React.useState("");
  const [liveUpdatesEnabled, setLiveUpdatesEnabled] = React.useState(false);
  const [liveStatus, setLiveStatus] = React.useState("Disconnected");

  const pendingItems = React.useMemo(() => flattenPending(groups), [groups]);
  const pendingCount = pendingItems.length;
  const verifiedThisWeek = recentlyVerified.length;
  const averageTimeDays = pendingItems.length > 0 ? (pendingItems.reduce((sum, i) => sum + i.daysPending, 0) / pendingItems.length).toFixed(1) : "0.0";
  const overdueCount = pendingItems.filter((i) => i.daysPending >= 4).length;
  const activeVerifyItem = pendingItems.find((i) => i.id === activeVerifyItemId) ?? null;
  const activeChangeItem = pendingItems.find((i) => i.id === activeChangeItemId) ?? null;

  const filteredHsOptions = React.useMemo(() => {
    const q = newHsQuery.trim().toLowerCase();
    if (!q) return hsOptions;
    return hsOptions.filter((o) => `${o.code} ${o.description}`.toLowerCase().includes(q));
  }, [newHsQuery]);

  React.useEffect(() => {
    if (!liveUpdatesEnabled) {
      setLiveStatus("Disconnected");
      return;
    }

    const wsUrl = process.env.NEXT_PUBLIC_MANAGER_WS_URL;
    if (wsUrl) {
      setLiveStatus("Connecting...");
      let ws: WebSocket | null = null;
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => setLiveStatus("Connected");
        ws.onclose = () => setLiveStatus("Disconnected");
        ws.onerror = () => setLiveStatus("Error");
      } catch {
        setLiveStatus("Error");
      }
      return () => {
        if (ws) ws.close();
      };
    }

    // Fallback mock updates when no WS URL is configured.
    setLiveStatus("Connected (mock)");
    const timer = window.setInterval(() => {
      setGroups((prev) =>
        prev.map((thc) => ({
          ...thc,
          tcs: thc.tcs.map((tc) => ({
            ...tc,
            items: tc.items.map((item) =>
              item.status === "PENDING" && item.daysPending > 1 ? { ...item, daysPending: item.daysPending - 1 } : item,
            ),
          })),
        })),
      );
    }, 30000);
    return () => window.clearInterval(timer);
  }, [liveUpdatesEnabled]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const verifySingle = (item: VerificationItem, comment: string) => {
    setGroups((prev) => updateItemInGroups(prev, item.id, (i) => ({ ...i, status: "VERIFIED" })));
    setSelectedIds((prev) => prev.filter((x) => x !== item.id));
    setRecentlyVerified((prev) => [
      {
        id: `rv-${Date.now()}-${item.id}`,
        itemLabel: `${item.arsCode} - ${item.title}`,
        verifiedBy: managerName,
        verifiedAt: new Date().toISOString(),
        comment: comment.trim() || "Verified by manager.",
      },
      ...prev,
    ].slice(0, 10));
  };

  const verifyBatch = () => {
    if (selectedIds.length === 0) return;
    const selectedSet = new Set(selectedIds);
    const selectedItems = pendingItems.filter((item) => selectedSet.has(item.id));

    setGroups((prev) =>
      prev.map((thc) => ({
        ...thc,
        tcs: thc.tcs.map((tc) => ({
          ...tc,
          items: tc.items.map((item) => (selectedSet.has(item.id) ? { ...item, status: "VERIFIED" } : item)),
        })),
      })),
    );

    const now = new Date().toISOString();
    const comment = batchComment.trim() || "Batch verification complete.";
    const newEntries = selectedItems.map((item, idx) => ({
      id: `rv-${Date.now()}-${idx}`,
      itemLabel: `${item.arsCode} - ${item.title}`,
      verifiedBy: managerName,
      verifiedAt: now,
      comment,
    }));
    setRecentlyVerified((prev) => [...newEntries, ...prev].slice(0, 10));
    setSelectedIds([]);
    setBatchComment("");
  };

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto w-full max-w-7xl px-4 py-8">
        <header className="mb-6 flex flex-col gap-3 rounded-3xl border border-gray-200 bg-gray-50 p-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-xs font-semibold tracking-wide text-gray-500">Manager Dashboard</div>
            <h1 className="mt-2 text-2xl font-semibold text-gray-900">Welcome, {managerName}</h1>
            <p className="mt-1 text-sm text-gray-600">Verification queue for standards-to-HS mapping approvals.</p>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700">
              <input type="checkbox" checked={liveUpdatesEnabled} onChange={(e) => setLiveUpdatesEnabled(e.target.checked)} />
              Real-time updates
            </label>
            <span className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600">{liveStatus}</span>
          </div>
        </header>

        <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Pending Verifications" value={pendingCount} />
          <StatCard label="Verified This Week" value={verifiedThisWeek} />
          <StatCard label="Average Time" value={`${averageTimeDays} days`} />
          <StatCard label="Overdue" value={overdueCount} sub="4+ days pending" />
        </section>

        <section className="mb-6">
          <THCTreeView
            managedThcCodes={["THC 02"]}
            onSelectTc={() => {
              // Hook point: bind TC selection to pending queue filtering.
            }}
          />
        </section>

        <section className="mb-6 rounded-3xl border border-gray-200 bg-gray-50 p-5">
          <div className="mb-3 text-sm font-semibold text-gray-900">Batch Verification</div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              value={batchComment}
              onChange={(e) => setBatchComment(e.target.value)}
              placeholder="Add one comment for all selected items"
              className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500"
            />
            <button
              type="button"
              onClick={verifyBatch}
              disabled={selectedIds.length === 0}
              className={cn(
                "rounded-xl border px-4 py-2 text-sm font-semibold",
                selectedIds.length > 0
                  ? "border-slate-600 bg-slate-700 text-white hover:bg-slate-600"
                  : "border-gray-200 bg-white text-gray-400",
              )}
            >
              Verify Selected ({selectedIds.length})
            </button>
          </div>
        </section>

        <section className="mb-6 rounded-3xl border border-gray-200 bg-gray-50 p-5">
          <div className="mb-4 text-sm font-semibold text-gray-900">Grouped Pending Verifications</div>
          <div className="space-y-3">
            {groups.map((thc) => {
              const thcPending = countThcPending(thc);
              return (
                <details key={thc.id} open className="rounded-2xl border border-gray-200 bg-white p-3">
                  <summary className="cursor-pointer list-none text-sm font-semibold text-gray-900">
                    {thc.code} - {thc.name} ({thcPending} pending)
                  </summary>
                  <div className="mt-3 space-y-2 pl-1">
                    {thc.tcs.map((tc) => {
                      const tcPending = countTcPending(tc);
                      return (
                        <details key={tc.id} open className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                          <summary className="cursor-pointer list-none text-sm font-medium text-gray-800">
                            {tc.code} - {tc.name} ({tcPending} pending)
                          </summary>
                          <div className="mt-3 space-y-2">
                            {tc.items.filter((item) => item.status === "PENDING").map((item) => (
                              <div key={item.id} className="rounded-xl border border-gray-200 bg-white p-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="text-sm font-semibold text-gray-900">
                                      {item.arsCode} - {item.title} {"\u2192"} {item.hsCode}
                                    </div>
                                    <div className="mt-1 text-xs text-gray-600">{item.hsDescription}</div>
                                  </div>
                                  <input
                                    type="checkbox"
                                    checked={selectedIds.includes(item.id)}
                                    onChange={() => toggleSelect(item.id)}
                                    aria-label={`Select ${item.arsCode}`}
                                  />
                                </div>
                                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-700">
                                  <span>
                                    Days pending: {item.daysPending} {pendingFlag(item.daysPending)}
                                  </span>
                                  <span>|</span>
                                  <span
                                    className={cn(
                                      "rounded-full border px-2 py-0.5 font-semibold",
                                      priorityClass(item.priority),
                                    )}
                                  >
                                    Priority: {item.priority}
                                  </span>
                                </div>
                                <div className="mt-3 flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setActiveVerifyItemId(item.id)}
                                    className="rounded-lg border border-slate-600 bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-600"
                                  >
                                    Verify
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setActiveChangeItemId(item.id)}
                                    className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                                  >
                                    Request Change
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setActiveVerifyItemId(item.id)}
                                    className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                                  >
                                    View Details
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </details>
                      );
                    })}
                  </div>
                </details>
              );
            })}
          </div>
        </section>

        <section className="rounded-3xl border border-gray-200 bg-gray-50 p-5">
          <div className="mb-3 text-sm font-semibold text-gray-900">Recently Verified</div>
          <div className="space-y-2">
            {recentlyVerified.slice(0, 10).map((entry) => (
              <div key={entry.id} className="rounded-xl border border-gray-200 bg-white px-3 py-2">
                <div className="text-sm font-medium text-gray-900">{entry.itemLabel}</div>
                <div className="mt-1 text-xs text-gray-600">
                  Verified by {entry.verifiedBy} at {new Date(entry.verifiedAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {activeVerifyItem ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-gray-200 bg-white p-5 shadow-lg">
            <div className="text-lg font-semibold text-gray-900">Verification</div>
            <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
              <div className="font-semibold">{activeVerifyItem.arsCode}</div>
              <div className="mt-1">{activeVerifyItem.title}</div>
              <div className="mt-1">
                Current mapping: {activeVerifyItem.hsCode} - {activeVerifyItem.hsDescription}
              </div>
            </div>
            <label className="mt-3 block text-sm font-medium text-gray-700">Comments</label>
            <textarea
              value={verifyComment}
              onChange={(e) => setVerifyComment(e.target.value)}
              rows={4}
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
              placeholder="Add verification comments"
            />
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveVerifyItemId(null);
                  setVerifyComment("");
                }}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  verifySingle(activeVerifyItem, verifyComment);
                  setActiveVerifyItemId(null);
                  setVerifyComment("");
                }}
                className="rounded-lg border border-slate-600 bg-slate-700 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-600"
              >
                Verify
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveVerifyItemId(null);
                  setVerifyComment("");
                  setActiveChangeItemId(activeVerifyItem.id);
                }}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100"
              >
                Request Change
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {activeChangeItem ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-gray-200 bg-white p-5 shadow-lg">
            <div className="text-lg font-semibold text-gray-900">Change Request</div>
            <div className="mt-1 text-sm text-gray-600">
              {activeChangeItem.arsCode} - {activeChangeItem.title}
            </div>

            <label className="mt-3 block text-sm font-medium text-gray-700">Search new HS code</label>
            <input
              value={newHsQuery}
              onChange={(e) => setNewHsQuery(e.target.value)}
              placeholder="Type code or description"
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
            />
            <div className="mt-2 max-h-28 overflow-auto rounded-xl border border-gray-200">
              {filteredHsOptions.map((option) => (
                <button
                  key={option.code}
                  type="button"
                  onClick={() => {
                    setSelectedNewHsCode(option.code);
                    setNewHsQuery(`${option.code} - ${option.description}`);
                  }}
                  className="block w-full border-b border-gray-100 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 last:border-b-0"
                >
                  {option.code} - {option.description}
                </button>
              ))}
            </div>

            <label className="mt-3 block text-sm font-medium text-gray-700">Reason</label>
            <select
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500"
            >
              <option>Tariff update</option>
              <option>Incorrect mapping</option>
              <option>Committee recommendation</option>
              <option>Other</option>
            </select>

            <label className="mt-3 block text-sm font-medium text-gray-700">Justification</label>
            <textarea
              value={changeJustification}
              onChange={(e) => setChangeJustification(e.target.value)}
              rows={4}
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
              placeholder="Describe why this mapping should change"
            />

            <label className="mt-3 block text-sm font-medium text-gray-700">Supporting document</label>
            <input
              type="file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                setSupportingFileName(file ? file.name : "");
              }}
              className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
            />
            {supportingFileName ? <div className="mt-1 text-xs text-gray-500">Selected: {supportingFileName}</div> : null}

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveChangeItemId(null);
                  setNewHsQuery("");
                  setSelectedNewHsCode("");
                  setChangeReason("Incorrect mapping");
                  setChangeJustification("");
                  setSupportingFileName("");
                }}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeChangeItem && selectedNewHsCode) {
                    setGroups((prev) =>
                      updateItemInGroups(prev, activeChangeItem.id, (item) => ({
                        ...item,
                        hsCode: selectedNewHsCode,
                        hsDescription:
                          hsOptions.find((h) => h.code === selectedNewHsCode)?.description ?? item.hsDescription,
                      })),
                    );
                  }
                  setActiveChangeItemId(null);
                  setNewHsQuery("");
                  setSelectedNewHsCode("");
                  setChangeReason("Incorrect mapping");
                  setChangeJustification("");
                  setSupportingFileName("");
                }}
                className="rounded-lg border border-slate-600 bg-slate-700 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-600"
              >
                Submit Change Request
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
