"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { StandardForm } from "@/components/standards/StandardForm";

type FormState = {
  arsNumber: string;
  titleEn: string;
  thcId: string;
  tcId: string | null;
  category: string;
  status: "APPROVED_PUBLISHED" | "UNDER_DEVELOPMENT";
  year: number;
  version: string;
  isVerified: boolean;
};

async function createStandard(input: FormState) {
  const res = await fetch("/api/admin/standards", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? json?.message ?? `Failed (${res.status})`);
  return json as { id: string };
}

export default function AdminNewStandardPage() {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [form, setForm] = React.useState<FormState>({
    arsNumber: "",
    titleEn: "",
    thcId: "",
    tcId: null,
    category: "Products_Goods",
    status: "UNDER_DEVELOPMENT",
    year: new Date().getUTCFullYear(),
    version: "",
    isVerified: false,
  });

  return (
    <main className="min-h-screen">
      <div className="mx-auto w-full max-w-3xl px-4 py-8">
        <header className="mb-4">
          <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
          <h1 className="mt-1 text-2xl font-semibold text-gray-900">Create Standard</h1>
        </header>

        <div className="rounded-3xl border border-gray-200 bg-white p-5">
          <StandardForm value={form} onChange={(next) => setForm((prev) => ({ ...prev, ...next }))} fetchMode="admin" />

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="text-xs text-gray-600">
              Category
              <select
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Products_Goods">Products / Goods</option>
                <option value="Services">Services</option>
                <option value="Tests_Analysis_Sampling">Tests / Analysis</option>
                <option value="Codes_Glossaries_Units">Codes / Glossaries</option>
              </select>
            </label>
            <label className="text-xs text-gray-600">
              Status
              <select
                value={form.status}
                onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as FormState["status"] }))}
                className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
              >
                <option value="UNDER_DEVELOPMENT">Under development</option>
                <option value="APPROVED_PUBLISHED">Approved &amp; published</option>
              </select>
            </label>
            <label className="text-xs text-gray-600">
              Year
              <input
                type="number"
                value={form.year}
                onChange={(e) => setForm((p) => ({ ...p, year: Number(e.target.value) }))}
                className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs text-gray-600">
              Version
              <input
                value={form.version}
                onChange={(e) => setForm((p) => ({ ...p, version: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs text-gray-700">
            <input
              type="checkbox"
              checked={form.isVerified}
              onChange={(e) => setForm((p) => ({ ...p, isVerified: e.target.checked }))}
              className="h-4 w-4 rounded border-gray-300"
            />
            Verified badge (HS mapping verified for heading, description, unit and time frame)
          </label>

          {error ? <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => router.push("/admin/dashboard")}
              className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                setError(null);
                try {
                  const created = await createStandard(form);
                  router.push(`/admin/standards/${created.id}/edit`);
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Failed to create standard");
                } finally {
                  setSaving(false);
                }
              }}
              className="rounded-xl border border-slate-600 bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600 disabled:opacity-60"
            >
              {saving ? "Creating..." : "Create Standard"}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

