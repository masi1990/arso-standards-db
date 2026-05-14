"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";

import { apiGet, type TechnicalStructureResponse } from "@/lib/api";

type StandardFormValue = {
  arsNumber: string;
  titleEn: string;
  thcId: string;
  tcId: string | null;
};

type StandardFormProps = {
  value: StandardFormValue;
  onChange: (next: StandardFormValue) => void;
  fetchMode?: "public" | "admin";
};

async function fetchPublicTechnicalStructure(): Promise<TechnicalStructureResponse> {
  return apiGet<TechnicalStructureResponse>("/technical/structure");
}

async function fetchAdminTechnicalStructure(): Promise<TechnicalStructureResponse> {
  const [thcsRes, tcsRes] = await Promise.all([
    fetch("/api/admin/thcs?includeStats=true", { method: "GET", credentials: "include" }),
    fetch("/api/admin/tcs", { method: "GET", credentials: "include" }),
  ]);

  if (!thcsRes.ok || !tcsRes.ok) throw new Error("Failed to load admin technical structure");

  const thcsRaw = (await thcsRes.json().catch(() => [])) as Array<{
    id: string;
    code: string;
    name: string;
    color?: string | null;
  }>;
  const tcsRaw = (await tcsRes.json().catch(() => [])) as Array<{
    id: string;
    code: string;
    name: string;
    thcId: string;
    description?: string | null;
    standardCount?: number;
  }>;

  const tcByThc = new Map<string, TechnicalStructureResponse["items"][number]["technicalCommittees"]>();
  for (const tc of tcsRaw) {
    const rows = tcByThc.get(tc.thcId) ?? [];
    rows.push({
      id: tc.id,
      code: tc.code,
      name: tc.name,
      description: tc.description ?? null,
      standardCount: tc.standardCount ?? 0,
      pendingVerificationCount: 0,
      verifiedPercentage: 0,
    });
    tcByThc.set(tc.thcId, rows);
  }

  return {
    items: thcsRaw.map((thc) => ({
      id: thc.id,
      code: thc.code,
      name: thc.name,
      color: thc.color ?? null,
      technicalCommittees: tcByThc.get(thc.id) ?? [],
    })),
  };
}

export function StandardForm({ value, onChange, fetchMode = "public" }: StandardFormProps) {
  const queryFn = fetchMode === "admin" ? fetchAdminTechnicalStructure : fetchPublicTechnicalStructure;

  const { data } = useQuery({
    queryKey: ["technical-structure", fetchMode, "form"],
    queryFn,
    staleTime: 60_000,
  });

  const thcOptions = data?.items ?? [];
  const selectedThc = thcOptions.find((t) => t.id === value.thcId) ?? null;
  const tcOptions = selectedThc?.technicalCommittees ?? [];
  const selectedTc = tcOptions.find((t) => t.id === value.tcId) ?? null;

  return (
    <div className="space-y-3 rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <div className="text-sm font-semibold text-gray-900">Standard details</div>

      <label className="block text-xs text-gray-600">
        ARS Number
        <input
          value={value.arsNumber}
          onChange={(e) => onChange({ ...value, arsNumber: e.target.value })}
          className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800"
        />
      </label>

      <label className="block text-xs text-gray-600">
        Title
        <input
          value={value.titleEn}
          onChange={(e) => onChange({ ...value, titleEn: e.target.value })}
          className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800"
        />
      </label>

      <label className="block text-xs text-gray-600">
        SHS
        <select
          value={value.thcId}
          onChange={(e) => onChange({ ...value, thcId: e.target.value, tcId: null })}
          className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800"
        >
          <option value="">Select SHS</option>
          {thcOptions.map((thc) => (
            <option key={thc.id} value={thc.id}>
              {thc.code} - {thc.name}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-xs text-gray-600">
        Technical Committee
        <select
          value={value.tcId ?? ""}
          onChange={(e) => onChange({ ...value, tcId: e.target.value || null })}
          disabled={!selectedThc}
          className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 disabled:bg-gray-100"
        >
          <option value="">Select TC</option>
          {tcOptions.map((tc) => (
            <option key={tc.id} value={tc.id}>
              {tc.code} - {tc.name}
            </option>
          ))}
        </select>
      </label>

      {selectedTc?.description ? (
        <div className="rounded-xl border border-gray-200 bg-white p-3 text-xs text-gray-700">
          <span className="font-semibold">TC description: </span>
          {selectedTc.description}
        </div>
      ) : null}
    </div>
  );
}

