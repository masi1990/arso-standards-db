"use client";

import * as React from "react";
import { useParams, useSearchParams } from "next/navigation";

import { AuthProvider } from "@/hooks/useAuth";

type UserRole = "SUPER_ADMIN" | "STANDARD_MANAGER" | "TC_MANAGER" | "VIEWER";
type ChangeRequestStatus = "PENDING" | "APPROVED" | "REJECTED";

type VerificationInfo = {
  isVerified: boolean;
  verifiedBy?: string;
  verifiedAt?: string;
  comment?: string;
};

type Mapping = {
  id: string;
  hsCode: string;
  heading: string;
  description: string;
  isPrimary: boolean;
  validFrom: string;
  validTo?: string | null;
  verification: VerificationInfo;
};

type TimelineEntry = {
  id: string;
  type: "VERIFICATION" | "CHANGE_REQUEST";
  actor: string;
  at: string;
  comment: string;
  status?: ChangeRequestStatus;
  mappingId?: string;
};

type StandardDetailsData = {
  id: string;
  arsNumber: string;
  titleEn: string;
  category: string;
  year: number;
  thcCode: string;
  thcName: string;
  tcId: string | null;
  tcCode: string | null;
  tcName: string | null;
  tcDescription: string | null;
  overallVerification: VerificationInfo;
  hasPendingVerification: boolean;
  mappings: Mapping[];
  timeline: TimelineEntry[];
};

type HsOption = {
  code: string;
  description: string;
};

const hsOptions: HsOption[] = [
  { code: "0714.10.00", description: "Fresh cassava roots" },
  { code: "1106.20.00", description: "Cassava flour and meal" },
  { code: "0409.00.00", description: "Natural honey" },
  { code: "0901.21.00", description: "Roasted coffee, not decaffeinated" },
  { code: "1801.00.00", description: "Cocoa beans, whole or broken" },
];

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function formatDate(iso: string | undefined) {
  if (!iso) return "-";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Date(ts).toLocaleString();
}

function badgeForStatus(status: ChangeRequestStatus) {
  if (status === "APPROVED") return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (status === "REJECTED") return "border-red-200 bg-red-50 text-red-800";
  return "border-amber-200 bg-amber-50 text-amber-800";
}

function VerificationBadge({ verification }: { verification: VerificationInfo }) {
  if (verification.isVerified) {
    return (
      <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
        <span aria-hidden>✅</span>
        Verified by {verification.verifiedBy ?? "Unknown"} on {formatDate(verification.verifiedAt)}
      </div>
    );
  }
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
      <span aria-hidden>🕒</span>
      Not verified
    </div>
  );
}

function mockStandard(id: string): StandardDetailsData {
  return {
    id,
    arsNumber: "ARS 835:2016",
    titleEn: "Fresh cassava",
    category: "Products_Goods",
    year: 2016,
    thcCode: "THC 02",
    thcName: "Agriculture and Food Products",
    tcId: "tc-12",
    tcCode: "ARSO/TC 12",
    tcName: "Cereals, Pulses and Derived Products",
    tcDescription: "Technical committee for cereals, pulses and derived products.",
    overallVerification: {
      isVerified: false,
    },
    hasPendingVerification: true,
    mappings: [
      {
        id: "m-1",
        hsCode: "0714.10.00",
        heading: "Roots and tubers",
        description: "Fresh cassava roots",
        isPrimary: true,
        validFrom: "2024-01-01",
        verification: {
          isVerified: false,
        },
      },
      {
        id: "m-2",
        hsCode: "1106.20.00",
        heading: "Flour and meals",
        description: "Cassava flour and meal",
        isPrimary: false,
        validFrom: "2024-01-01",
        verification: {
          isVerified: true,
          verifiedBy: "Manager Peter",
          verifiedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 2).toISOString(),
          comment: "Aligned with updated tariff guidance.",
        },
      },
    ],
    timeline: [
      {
        id: "t-1",
        type: "VERIFICATION",
        actor: "Manager Peter",
        at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 2).toISOString(),
        comment: "Verified mapping 1106.20.00",
        mappingId: "m-2",
      },
      {
        id: "t-2",
        type: "CHANGE_REQUEST",
        actor: "Manager Rose",
        at: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(),
        comment: "Requested alignment to latest tariff schedule.",
        status: "PENDING",
        mappingId: "m-1",
      },
    ],
  };
}

function StandardDetails({
  standard,
  role,
  managerThcCode,
}: {
  standard: StandardDetailsData;
  role: UserRole;
  managerThcCode: string;
}) {
  const [data, setData] = React.useState<StandardDetailsData>(standard);
  const [showHistory, setShowHistory] = React.useState(false);
  const [showChangeModal, setShowChangeModal] = React.useState(false);
  const [activeMappingId, setActiveMappingId] = React.useState<string | null>(null);
  const [changeReason, setChangeReason] = React.useState("Incorrect mapping");
  const [changeJustification, setChangeJustification] = React.useState("");
  const [selectedFileName, setSelectedFileName] = React.useState("");
  const [newHsQuery, setNewHsQuery] = React.useState("");
  const [selectedNewHsCode, setSelectedNewHsCode] = React.useState("");

  const canVerifyForStandard = role === "TC_MANAGER" && data.thcCode === managerThcCode;
  const activeMapping = data.mappings.find((m) => m.id === activeMappingId) ?? null;

  const filteredHsOptions = React.useMemo(() => {
    const q = newHsQuery.trim().toLowerCase();
    if (!q) return hsOptions;
    return hsOptions.filter((h) => `${h.code} ${h.description}`.toLowerCase().includes(q));
  }, [newHsQuery]);

  const verifyStandard = () => {
    const now = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      overallVerification: {
        isVerified: true,
        verifiedBy: "Current TC Manager",
        verifiedAt: now,
        comment: "Standard verified after mapping review.",
      },
      hasPendingVerification: false,
      timeline: [
        {
          id: `t-${Date.now()}`,
          type: "VERIFICATION",
          actor: "Current TC Manager",
          at: now,
          comment: "Verified standard details.",
        },
        ...prev.timeline,
      ],
    }));
  };

  const verifyMapping = (mappingId: string) => {
    const now = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      mappings: prev.mappings.map((m) =>
        m.id === mappingId
          ? {
              ...m,
              verification: {
                isVerified: true,
                verifiedBy: "Current TC Manager",
                verifiedAt: now,
                comment: "Mapping verified.",
              },
            }
          : m,
      ),
      timeline: [
        {
          id: `t-${Date.now()}-${mappingId}`,
          type: "VERIFICATION",
          actor: "Current TC Manager",
          at: now,
          comment: `Verified mapping ${prev.mappings.find((m) => m.id === mappingId)?.hsCode ?? mappingId}.`,
          mappingId,
        },
        ...prev.timeline,
      ],
    }));
  };

  const openChangeRequestModal = (mappingId: string) => {
    setActiveMappingId(mappingId);
    setShowChangeModal(true);
    setChangeReason("Incorrect mapping");
    setChangeJustification("");
    setSelectedFileName("");
    setNewHsQuery("");
    setSelectedNewHsCode("");
  };

  const submitChangeRequest = () => {
    if (!activeMapping) return;
    const now = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      timeline: [
        {
          id: `t-${Date.now()}-cr`,
          type: "CHANGE_REQUEST",
          actor: "Current TC Manager",
          at: now,
          comment: `Requested change for ${activeMapping.hsCode} to ${selectedNewHsCode || "new HS code"}: ${changeReason}. ${changeJustification}`.trim(),
          status: "PENDING",
          mappingId: activeMapping.id,
        },
        ...prev.timeline,
      ],
    }));
    setShowChangeModal(false);
  };

  return (
    <main className="min-h-screen">
      <div className="mx-auto w-full max-w-6xl px-4 py-8">
        <header className="mb-5 rounded-3xl border border-gray-200 bg-gray-50 p-5">
          <div className="text-xs font-semibold tracking-wide text-gray-500">{data.arsNumber}</div>
          <h1 className="mt-2 text-2xl font-semibold text-gray-900">{data.titleEn}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-600">
            <span>{data.thcCode}</span>
            <span>-</span>
            <span>{data.thcName}</span>
            {data.tcCode ? (
              <>
                <span>·</span>
                <span>{data.tcCode}</span>
                <span>-</span>
                <span>{data.tcName}</span>
              </>
            ) : null}
            <span>·</span>
            <span>{data.year}</span>
          </div>
          <div className="mt-2 text-xs text-gray-500">
            {data.tcCode
              ? `Breadcrumb: ${data.thcCode} > ${data.tcCode} > ${data.arsNumber}`
              : `Breadcrumb: ${data.thcCode} > ${data.arsNumber}`}
          </div>

          <div className="mt-4">
            <VerificationBadge verification={data.overallVerification} />
          </div>

          {canVerifyForStandard ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={verifyStandard}
                className="rounded-xl border border-slate-600 bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-600"
              >
                Verify Standard
              </button>
              {data.hasPendingVerification ? (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                  Pending verification
                </span>
              ) : (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
                  Verification complete
                </span>
              )}
            </div>
          ) : null}
        </header>

        <section className="mb-5 rounded-3xl border border-gray-200 bg-gray-50 p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-gray-900">Tariff Mappings</div>
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100"
            >
              {showHistory ? "Hide verification history" : "View verification history"}
            </button>
          </div>

          <div className="space-y-3">
            {data.mappings.map((mapping) => (
              <div key={mapping.id} className="rounded-2xl border border-gray-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-gray-900">
                      {mapping.hsCode} {mapping.isPrimary ? <span className="text-xs text-gray-500">(Primary)</span> : null}
                    </div>
                    <div className="mt-1 text-xs text-gray-600">
                      {mapping.heading} - {mapping.description}
                    </div>
                    <div className="mt-1 text-xs text-gray-500">
                      Valid {mapping.validFrom}
                      {mapping.validTo ? ` to ${mapping.validTo}` : ""}
                    </div>
                  </div>
                  <VerificationBadge verification={mapping.verification} />
                </div>

                {canVerifyForStandard ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => verifyMapping(mapping.id)}
                      className="rounded-lg border border-slate-600 bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-600"
                    >
                      Verify Mapping
                    </button>
                    <button
                      type="button"
                      onClick={() => openChangeRequestModal(mapping.id)}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Request Change
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        {showHistory ? (
          <section className="rounded-3xl border border-gray-200 bg-gray-50 p-5">
            <div className="mb-3 text-sm font-semibold text-gray-900">Verification History Timeline</div>
            <div className="space-y-3">
              {data.timeline.map((entry) => (
                <div key={entry.id} className="rounded-2xl border border-gray-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold tracking-wide text-gray-600">
                      {entry.type === "VERIFICATION" ? "Verification" : "Change Request"}
                    </div>
                    {entry.type === "CHANGE_REQUEST" && entry.status ? (
                      <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-semibold", badgeForStatus(entry.status))}>
                        {entry.status}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-2 text-sm text-gray-800">{entry.comment}</div>
                  <div className="mt-1 text-xs text-gray-500">
                    By {entry.actor} on {formatDate(entry.at)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      {showChangeModal && activeMapping ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-gray-200 bg-white p-5 shadow-lg">
            <div className="text-lg font-semibold text-gray-900">Change Request</div>
            <div className="mt-2 rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
              <div className="font-semibold">Current mapping</div>
              <div className="mt-1">
                {activeMapping.hsCode} - {activeMapping.description}
              </div>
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
              placeholder="Explain the requested change"
            />

            <label className="mt-3 block text-sm font-medium text-gray-700">Supporting document</label>
            <input
              type="file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                setSelectedFileName(file ? file.name : "");
              }}
              className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
            />
            {selectedFileName ? <div className="mt-1 text-xs text-gray-500">Selected: {selectedFileName}</div> : null}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowChangeModal(false)}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitChangeRequest}
                className="rounded-lg border border-slate-600 bg-slate-700 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-600"
              >
                Submit
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function StandardDetailsPageInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const id = params?.id ?? "unknown-standard";

  const roleParam = searchParams.get("role");
  const managerThcParam = searchParams.get("thc");
  const role: UserRole =
    roleParam === "SUPER_ADMIN" || roleParam === "STANDARD_MANAGER" || roleParam === "TC_MANAGER" || roleParam === "VIEWER"
      ? roleParam
      : "TC_MANAGER";
  const managerThcCode = managerThcParam || "THC 02";

  const standard = React.useMemo(() => mockStandard(id), [id]);

  return <StandardDetails standard={standard} role={role} managerThcCode={managerThcCode} />;
}

export default function StandardDetailsPage() {
  return (
    <AuthProvider redirectOnLogout={false}>
      <StandardDetailsPageInner />
    </AuthProvider>
  );
}

