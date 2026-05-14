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

async function adminFetch(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; raw: unknown }> {
  const maxAttempts = 15;
  let attempt = 0;
  while (attempt < maxAttempts) {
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
    if (res.status === 429 && attempt < maxAttempts - 1) {
      const ra = res.headers.get("Retry-After");
      let waitMs = Math.min(8000, 400 + attempt * 350);
      if (ra) {
        const sec = Number.parseInt(ra, 10);
        if (Number.isFinite(sec) && sec >= 0) waitMs = Math.min(60_000, Math.max(200, sec * 1000));
      }
      attempt++;
      await new Promise((r) => window.setTimeout(r, waitMs));
      continue;
    }
    const raw = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, raw };
  }
  return { ok: false, status: 429, raw: { error: "Too many requests (rate limit); try again in a minute." } };
}

function errMsgFromAdminRaw(raw: unknown, status: number): string {
  if (raw && typeof raw === "object" && ("message" in raw || "error" in raw)) {
    return String((raw as { message?: string; error?: string }).message ?? (raw as { error?: string }).error);
  }
  return `Request failed (${status})`;
}

const CSV_IMPORT_SKIP_LOG_CAP = 80;

function capCsvSkipLog(rows: string[]): string[] {
  if (rows.length <= CSV_IMPORT_SKIP_LOG_CAP) return rows;
  const n = rows.length - CSV_IMPORT_SKIP_LOG_CAP;
  return [...rows.slice(0, CSV_IMPORT_SKIP_LOG_CAP), `… and ${n} more skipped row(s) not listed.`];
}

function csvEscapeCell(cell: string): string {
  const s = String(cell ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function rowsToCsv(rows: string[][]): string {
  return rows.map((r) => r.map(csvEscapeCell).join(",")).join("\r\n") + "\r\n";
}

/** RFC-style CSV rows; handles quoted fields and doubled quotes. */
function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let i = 0;
  let inQuotes = false;
  while (i < t.length) {
    const c = t[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          cur += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      cur += c;
      i++;
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (c === ",") {
      row.push(cur);
      cur = "";
      i++;
      continue;
    }
    if (c === "\r") {
      i++;
      continue;
    }
    if (c === "\n") {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
      i++;
      continue;
    }
    cur += c;
    i++;
  }
  row.push(cur);
  if (row.length > 1 || row[0] !== "") rows.push(row);
  return rows;
}

function normalizeCsvHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, "");
}

function colIndex(headers: string[], ...aliases: string[]): number {
  const norm = headers.map(normalizeCsvHeader);
  for (const a of aliases) {
    const want = normalizeCsvHeader(a);
    const idx = norm.indexOf(want);
    if (idx >= 0) return idx;
  }
  return -1;
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function parseBoolCell(v: string): boolean | undefined {
  const s = v.trim().toLowerCase();
  if (!s) return undefined;
  if (s === "true" || s === "1" || s === "yes" || s === "y") return true;
  if (s === "false" || s === "0" || s === "no" || s === "n") return false;
  return undefined;
}

/** Undo Excel text formula in CSV cells, e.g. ="0409" or ="48""02" */
function unwrapExcelTextCell(raw: string): string {
  const s = raw.trim();
  const m = /^="((?:[^"]|"")*)"\s*$/.exec(s);
  if (m) return m[1]!.replace(/""/g, '"');
  return s;
}

/** 4-digit heading: pad leading zeros when Excel dropped them (409 → 0409); trim if longer. */
function normalizeHeadingDigitsImport(rawCell: string): string {
  const d = unwrapExcelTextCell(rawCell).replace(/\D/g, "");
  if (d.length === 0) return "";
  if (d.length >= 4) return d.slice(0, 4);
  return d.padStart(4, "0");
}

/** 8-digit tariff line: pad when Excel dropped leading zeros; trim if longer. */
function normalizeHsDigitsImport(rawCell: string): string {
  const d = unwrapExcelTextCell(rawCell).replace(/\D/g, "");
  if (d.length === 0) return "";
  if (d.length >= 8) return d.slice(0, 8);
  return d.padStart(8, "0");
}

/** Same rule as backend formatHeadingDisplay: XX.XX */
function formatHeadingDisplayFromDigits(digits4: string): string {
  const d = digits4.replace(/\D/g, "").slice(0, 4);
  if (d.length !== 4) return "";
  return `${d.slice(0, 2)}.${d.slice(2, 4)}`;
}

/**
 * Excel opens this as text so leading zeros are kept. Pass digits only (e.g. "0409", "48021000").
 * Becomes a cell like ="0409" in the CSV stream (csvEscapeCell adds outer quoting).
 */
function csvCellExcelTextLiteral(value: string): string {
  const inner = String(value).replace(/"/g, '""');
  return `="${inner}"`;
}

/**
 * Force spreadsheet apps to treat arbitrary text as text, especially when it
 * starts with characters like =, +, -, or @.
 */
function csvCellExcelSafeText(value: string): string {
  return csvCellExcelTextLiteral(String(value ?? ""));
}

function isCsvRowBlank(row: string[]): boolean {
  return row.every((c) => !(c ?? "").trim());
}

function truncatePreviewText(s: string, max: number): string {
  const t = s.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}…`;
}

const CSV_PREVIEW_ROW_LIMIT = 25;

type CsvHeadingsPreviewRow = {
  sheetRow: number;
  digits: string;
  displayCode: string;
  /** True when displayCode was derived from padded digits (no column / empty in file). */
  displayIsAuto: boolean;
  description: string;
  issue?: string;
};

type CsvLinesPreviewRow = {
  sheetRow: number;
  hsCode: string;
  headingDigits: string;
  description: string;
  baseRate: string;
  unit: string;
  isActive: string;
  yearlyRates: string;
  yearlyRatesTitle?: string;
  issue?: string;
};

type CsvHeadingsPreview = {
  totalDataRows: number;
  invalidRowCount: number;
  sample: CsvHeadingsPreviewRow[];
};

type CsvLinesPreview = {
  totalDataRows: number;
  invalidRowCount: number;
  sample: CsvLinesPreviewRow[];
};

function buildHeadingsImportPreview(matrix: string[][]): { ok: false; error: string } | { ok: true; data: CsvHeadingsPreview } {
  if (matrix.length < 2) return { ok: false, error: "File is empty or has no data rows." };
  const headers = matrix[0]!.map((h) => h.trim());
  const dIdx = colIndex(headers, "digits", "digit");
  const dcIdx = colIndex(headers, "displayCode", "display", "displayco", "displaycode");
  const descIdx = colIndex(headers, "description", "headingDescription", "descriptio", "descripto");
  if (dIdx < 0) return { ok: false, error: 'Missing required column "digits" (4-digit heading).' };

  const sample: CsvHeadingsPreviewRow[] = [];
  let totalDataRows = 0;
  let invalidRowCount = 0;

  for (let ri = 1; ri < matrix.length; ri++) {
    const row = matrix[ri]!;
    if (isCsvRowBlank(row)) continue;
    totalDataRows++;
    const digitsNorm = normalizeHeadingDigitsImport(row[dIdx] ?? "");
    const displayFromFile = dcIdx >= 0 ? unwrapExcelTextCell(row[dcIdx] ?? "").trim() : "";
    const description = descIdx >= 0 ? unwrapExcelTextCell(row[descIdx] ?? "").trim() : "";
    const displayIsAuto = !displayFromFile;
    const displayCode = displayFromFile || (digitsNorm.length === 4 ? formatHeadingDisplayFromDigits(digitsNorm) : "");
    const issue = digitsNorm.length !== 4 ? "Need 1–4 numeric digits in the digits column (leading zeros are restored)." : undefined;
    if (issue) invalidRowCount++;

    if (sample.length < CSV_PREVIEW_ROW_LIMIT) {
      sample.push({
        sheetRow: ri + 1,
        digits: digitsNorm || "—",
        displayCode: truncatePreviewText(displayCode, 24),
        displayIsAuto,
        description: truncatePreviewText(description, 80),
        issue,
      });
    }
  }

  if (totalDataRows === 0) return { ok: false, error: "No data rows found (only blank lines after the header?)." };
  return { ok: true, data: { totalDataRows, invalidRowCount, sample } };
}

function buildLinesImportPreview(matrix: string[][]): { ok: false; error: string } | { ok: true; data: CsvLinesPreview } {
  if (matrix.length < 2) return { ok: false, error: "File is empty or has no data rows." };
  const headers = matrix[0]!.map((h) => h.trim());
  const hsIdx = colIndex(headers, "hsCode", "hscode", "hs_code");
  const hdIdx = colIndex(headers, "headingDigits", "heading_digits", "heading");
  const descIdx = colIndex(headers, "description", "lineDescription", "linedescription", "descriptio", "descripto");
  const brIdx = colIndex(headers, "baseRate", "baserate", "rate");
  const uIdx = colIndex(headers, "unit");
  const efIdx = colIndex(headers, "effectiveFrom", "effective_from");
  const actIdx = colIndex(headers, "isActive", "active");
  const yrIdx = colIndex(headers, "yearlyRates", "yearly_rates");
  if (hsIdx < 0) return { ok: false, error: 'Missing required column "hsCode".' };

  const sample: CsvLinesPreviewRow[] = [];
  let totalDataRows = 0;
  let invalidRowCount = 0;

  for (let ri = 1; ri < matrix.length; ri++) {
    const row = matrix[ri]!;
    if (isCsvRowBlank(row)) continue;
    totalDataRows++;

    const hsRaw = unwrapExcelTextCell(row[hsIdx] ?? "");
    const d8 = normalizeHsDigitsImport(hsRaw);
    const headingDigitsCell =
      hdIdx >= 0 ? normalizeHeadingDigitsImport(row[hdIdx] ?? "") : "";
    const description = descIdx >= 0 ? unwrapExcelTextCell(row[descIdx] ?? "").trim() : "";
    const baseRate = brIdx >= 0 ? (row[brIdx] ?? "").trim() : "";
    const unit = uIdx >= 0 ? (row[uIdx] ?? "").trim() : "";
    const effectiveFromCell = efIdx >= 0 ? (row[efIdx] ?? "").trim() : "";
    const activeCell = actIdx >= 0 ? (row[actIdx] ?? "").trim() : "";
    const yearlyCell = yrIdx >= 0 ? (row[yrIdx] ?? "").trim() : "";

    let issue: string | undefined;
    if (d8.length !== 8) issue = "HS code must resolve to 8 digits.";
    else if (activeCell) {
      const p = parseBoolCell(activeCell);
      if (p === undefined) issue = `Invalid isActive value "${truncatePreviewText(activeCell, 20)}".`;
    }
    if (!issue && effectiveFromCell) {
      const d = new Date(effectiveFromCell);
      if (Number.isNaN(d.getTime())) issue = "Invalid effectiveFrom date.";
    }
    if (!issue && yearlyCell) {
      try {
        JSON.parse(yearlyCell) as unknown;
      } catch {
        issue = "yearlyRates is not valid JSON.";
      }
    }
    if (issue) invalidRowCount++;

    const hsFormatted =
      d8.length === 8 ? `${d8.slice(0, 4)}.${d8.slice(4, 6)}.${d8.slice(6, 8)}` : truncatePreviewText(hsRaw, 16) || "—";

    if (sample.length < CSV_PREVIEW_ROW_LIMIT) {
      let isActiveLabel = "true";
      if (activeCell) {
        const p = parseBoolCell(activeCell);
        isActiveLabel = p === undefined ? "?" : p ? "true" : "false";
      }
      sample.push({
        sheetRow: ri + 1,
        hsCode: hsFormatted,
        headingDigits: headingDigitsCell.length === 4 ? headingDigitsCell : "—",
        description: truncatePreviewText(description, 64),
        baseRate: truncatePreviewText(baseRate, 12),
        unit: truncatePreviewText(unit, 12),
        isActive: isActiveLabel,
        yearlyRates: yearlyCell ? truncatePreviewText(yearlyCell, 40) : "—",
        yearlyRatesTitle: yearlyCell || undefined,
        issue,
      });
    }
  }

  if (totalDataRows === 0) return { ok: false, error: "No data rows found (only blank lines after the header?)." };
  return { ok: true, data: { totalDataRows, invalidRowCount, sample } };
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
  wide,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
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
      <div className={cn("w-full rounded-3xl border border-gray-200 bg-white shadow-lg", wide ? "max-w-5xl" : "max-w-xl")}>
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

  const csvFileRef = React.useRef<HTMLInputElement>(null);
  const csvImportKindRef = React.useRef<"headings" | "lines" | "lines-update" | null>(null);
  const [csvBusy, setCsvBusy] = React.useState(false);
  const [csvImportResult, setCsvImportResult] = React.useState<{
    title: string;
    ok: number;
    errors: string[];
    skipped?: string[];
  } | null>(null);
  const [csvPreview, setCsvPreview] = React.useState<
    | { kind: "headings"; fileName: string; text: string; preview: CsvHeadingsPreview }
    | { kind: "lines"; fileName: string; text: string; preview: CsvLinesPreview }
    | { kind: "lines-update"; fileName: string; text: string; preview: CsvLinesPreview }
    | null
  >(null);

  const fetchAllHeadings = React.useCallback(async () => {
    const limit = 200;
    const all: HeadingsResponse["items"] = [];
    let page = 1;
    while (true) {
      const u = new URL("/api/admin/tariff-catalog/headings", window.location.origin);
      u.searchParams.set("page", String(page));
      u.searchParams.set("limit", String(limit));
      const data = await fetchJson<HeadingsResponse>(u.toString());
      all.push(...data.items);
      if (data.items.length < limit || all.length >= data.total) break;
      page++;
    }
    return all;
  }, []);

  const fetchAllLines = React.useCallback(async () => {
    const limit = 200;
    const all: LinesResponse["items"] = [];
    let page = 1;
    while (true) {
      const u = new URL("/api/admin/tariff-catalog/lines", window.location.origin);
      u.searchParams.set("page", String(page));
      u.searchParams.set("limit", String(limit));
      const data = await fetchJson<LinesResponse>(u.toString());
      all.push(...data.items);
      if (data.items.length < limit || all.length >= data.total) break;
      page++;
    }
    return all;
  }, []);

  const downloadHeadingsImportTemplate = () => {
    const rows: string[][] = [
      ["digits", "description"],
      [csvCellExcelTextLiteral("0409"), csvCellExcelSafeText("Example heading (digits use Excel text so 0 is not dropped)")],
      [csvCellExcelTextLiteral("4802"), csvCellExcelSafeText("")],
    ];
    downloadCsv("tariff-headings-import-template.csv", rowsToCsv(rows));
  };

  const downloadLinesImportTemplate = () => {
    const rows: string[][] = [
      ["hsCode", "description"],
      [csvCellExcelTextLiteral("48021000"), csvCellExcelSafeText("Example tariff line (8 digits; display like 4802.10.00 is computed on import)")],
    ];
    downloadCsv("tariff-lines-import-template.csv", rowsToCsv(rows));
  };

  const exportHeadingsCsv = async () => {
    setCsvBusy(true);
    try {
      const items = await fetchAllHeadings();
      const rows: string[][] = [["digits", "description"]];
      for (const h of items) {
        rows.push([csvCellExcelTextLiteral(h.digits), csvCellExcelSafeText(h.description ?? "")]);
      }
      downloadCsv(`tariff-headings-${new Date().toISOString().slice(0, 10)}.csv`, rowsToCsv(rows));
    } catch (e) {
      setCsvImportResult({
        title: "Export headings",
        ok: 0,
        errors: [(e as Error).message ?? "Unknown error"],
      });
    } finally {
      setCsvBusy(false);
    }
  };

  const exportHeadingsCsvWithStats = async () => {
    setCsvBusy(true);
    try {
      const items = await fetchAllHeadings();
      const rows: string[][] = [["digits", "description", "displayCode", "lineCount"]];
      for (const h of items) {
        rows.push([
          csvCellExcelTextLiteral(h.digits),
          csvCellExcelSafeText(h.description ?? ""),
          csvCellExcelTextLiteral(h.displayCode),
          String(h.lineCount),
        ]);
      }
      downloadCsv(`tariff-headings-with-stats-${new Date().toISOString().slice(0, 10)}.csv`, rowsToCsv(rows));
    } catch (e) {
      setCsvImportResult({
        title: "Export headings (with stats)",
        ok: 0,
        errors: [(e as Error).message ?? "Unknown error"],
      });
    } finally {
      setCsvBusy(false);
    }
  };

  const exportLinesCsv = async () => {
    setCsvBusy(true);
    try {
      const items = await fetchAllLines();
      const rows: string[][] = [
        ["hsCode", "headingDigits", "description", "baseRate", "unit", "effectiveFrom", "isActive", "yearlyRates"],
      ];
      for (const r of items) {
        const yr =
          r.yearlyRates != null && typeof r.yearlyRates === "object"
            ? JSON.stringify(r.yearlyRates)
            : r.yearlyRates != null
              ? String(r.yearlyRates)
              : "";
        const eff = r.effectiveFrom ? new Date(r.effectiveFrom).toISOString() : "";
        const d8 = r.hsCode.replace(/\D/g, "").slice(0, 8);
        const hd4 = (r.headingDigits ?? "").replace(/\D/g, "").slice(0, 4);
        rows.push([
          d8.length === 8 ? csvCellExcelTextLiteral(d8) : r.hsCode,
          hd4.length === 4 ? csvCellExcelTextLiteral(hd4) : (r.headingDigits ?? ""),
          csvCellExcelSafeText(r.lineDescription ?? r.description ?? ""),
          r.baseRate ?? "",
          r.unit ?? "",
          eff,
          r.isActive ? "true" : "false",
          yr,
        ]);
      }
      downloadCsv(`tariff-lines-${new Date().toISOString().slice(0, 10)}.csv`, rowsToCsv(rows));
    } catch (e) {
      setCsvImportResult({
        title: "Export tariff lines",
        ok: 0,
        errors: [(e as Error).message ?? "Unknown error"],
      });
    } finally {
      setCsvBusy(false);
    }
  };

  const runHeadingsImport = async (text: string) => {
    const matrix = parseCsv(text);
    if (matrix.length < 2) {
      setCsvImportResult({ title: "Import headings", ok: 0, errors: ["File is empty or has no data rows."] });
      return;
    }
    const headers = matrix[0]!.map((h) => h.trim());
    const dIdx = colIndex(headers, "digits", "digit");
    const dcIdx = colIndex(headers, "displayCode", "display", "displayco", "displaycode");
    const descIdx = colIndex(headers, "description", "headingDescription", "descriptio", "descripto");
    if (dIdx < 0) {
      setCsvImportResult({
        title: "Import headings",
        ok: 0,
        errors: ['Missing required column "digits" (4-digit heading).'],
      });
      return;
    }

    let existingDigits: Set<string>;
    try {
      const existingRows = await fetchAllHeadings();
      existingDigits = new Set(existingRows.map((h) => h.digits));
    } catch (e) {
      setCsvImportResult({
        title: "Import headings",
        ok: 0,
        errors: [`Could not load existing headings: ${(e as Error).message}`],
      });
      return;
    }

    const seenInFile = new Set<string>();
    const skipped: string[] = [];
    const errors: string[] = [];
    let ok = 0;

    for (let ri = 1; ri < matrix.length; ri++) {
      const row = matrix[ri]!;
      if (isCsvRowBlank(row)) continue;
      const digitsRaw = normalizeHeadingDigitsImport(row[dIdx] ?? "");
      if (digitsRaw.length !== 4) {
        errors.push(`Row ${ri + 1}: invalid digits (need 1–4 digits; leading zeros are restored).`);
        continue;
      }

      if (seenInFile.has(digitsRaw)) {
        skipped.push(`Row ${ri + 1} (${digitsRaw}): duplicate digits column in this file — skipped.`);
        continue;
      }
      seenInFile.add(digitsRaw);

      if (existingDigits.has(digitsRaw)) {
        skipped.push(`Row ${ri + 1} (${digitsRaw}): heading already in catalog — skipped.`);
        continue;
      }

      const displayCode = dcIdx >= 0 ? unwrapExcelTextCell(row[dcIdx] ?? "").trim() : "";
      const description = descIdx >= 0 ? unwrapExcelTextCell(row[descIdx] ?? "").trim() : "";

      const createBody: Record<string, unknown> = {
        digits: digitsRaw,
        description: description || null,
      };
      if (displayCode) createBody.displayCode = displayCode;

      const r = await adminFetch("/api/admin/tariff-catalog/headings", {
        method: "POST",
        body: JSON.stringify(createBody),
      });
      if (r.ok) {
        ok++;
        existingDigits.add(digitsRaw);
        continue;
      }
      if (r.status === 409) {
        skipped.push(`Row ${ri + 1} (${digitsRaw}): already exists — skipped.`);
        existingDigits.add(digitsRaw);
        continue;
      }
      errors.push(`Row ${ri + 1} (${digitsRaw}): ${errMsgFromAdminRaw(r.raw, r.status)}`);
    }
    void queryClient.invalidateQueries({ queryKey: ["tariff-catalog-headings"] });
    invalidateTariffPickers();
    setCsvImportResult({ title: "Import headings", ok, errors, skipped: capCsvSkipLog(skipped) });
  };

  const runLinesImport = async (text: string) => {
    const matrix = parseCsv(text);
    if (matrix.length < 2) {
      setCsvImportResult({ title: "Import tariff lines", ok: 0, errors: ["File is empty or has no data rows."] });
      return;
    }
    const headers = matrix[0]!.map((h) => h.trim());
    const hsIdx = colIndex(headers, "hsCode", "hscode", "hs_code");
    const hdIdx = colIndex(headers, "headingDigits", "heading_digits", "heading");
    const descIdx = colIndex(headers, "description", "lineDescription", "linedescription", "descriptio", "descripto");
    const brIdx = colIndex(headers, "baseRate", "baserate", "rate");
    const uIdx = colIndex(headers, "unit");
    const efIdx = colIndex(headers, "effectiveFrom", "effective_from");
    const actIdx = colIndex(headers, "isActive", "active");
    const yrIdx = colIndex(headers, "yearlyRates", "yearly_rates");
    if (hsIdx < 0) {
      setCsvImportResult({
        title: "Import tariff lines",
        ok: 0,
        errors: ['Missing required column "hsCode".'],
      });
      return;
    }

    let existingHs: Set<string>;
    try {
      const existingLines = await fetchAllLines();
      existingHs = new Set(existingLines.map((r) => r.hsCode));
    } catch (e) {
      setCsvImportResult({
        title: "Import tariff lines",
        ok: 0,
        errors: [`Could not load existing lines: ${(e as Error).message}`],
      });
      return;
    }

    const seenInFile = new Set<string>();
    const skipped: string[] = [];
    const errors: string[] = [];
    let ok = 0;

    for (let ri = 1; ri < matrix.length; ri++) {
      const row = matrix[ri]!;
      if (isCsvRowBlank(row)) continue;
      const hsRaw = unwrapExcelTextCell(row[hsIdx] ?? "");
      const d8 = normalizeHsDigitsImport(hsRaw);
      if (d8.length !== 8) {
        errors.push(`Row ${ri + 1}: hsCode must resolve to 8 digits (got "${hsRaw.trim() || "empty"}").`);
        continue;
      }

      if (seenInFile.has(d8)) {
        const previewHs = `${d8.slice(0, 4)}.${d8.slice(4, 6)}.${d8.slice(6, 8)}`;
        skipped.push(`Row ${ri + 1} (${previewHs}): duplicate HS code in this file — skipped.`);
        continue;
      }
      seenInFile.add(d8);

      const hsFormatted = `${d8.slice(0, 4)}.${d8.slice(4, 6)}.${d8.slice(6, 8)}`;
      if (existingHs.has(hsFormatted)) {
        skipped.push(`Row ${ri + 1} (${hsFormatted}): tariff line already in catalog — skipped.`);
        continue;
      }

      const headingDigitsCell = hdIdx >= 0 ? normalizeHeadingDigitsImport(row[hdIdx] ?? "") : "";
      const description = descIdx >= 0 ? unwrapExcelTextCell(row[descIdx] ?? "").trim() : "";
      const baseRate = brIdx >= 0 ? (row[brIdx] ?? "").trim() : "";
      const unit = uIdx >= 0 ? (row[uIdx] ?? "").trim() : "";
      const effectiveFromCell = efIdx >= 0 ? (row[efIdx] ?? "").trim() : "";
      const activeCell = actIdx >= 0 ? (row[actIdx] ?? "").trim() : "";
      const yearlyCell = yrIdx >= 0 ? (row[yrIdx] ?? "").trim() : "";

      let isActive = true;
      if (activeCell) {
        const p = parseBoolCell(activeCell);
        if (p === undefined) {
          errors.push(`Row ${ri + 1}: invalid isActive "${activeCell}".`);
          continue;
        }
        isActive = p;
      }

      let effectiveFrom: string | null = null;
      if (effectiveFromCell) {
        const d = new Date(effectiveFromCell);
        if (Number.isNaN(d.getTime())) {
          errors.push(`Row ${ri + 1}: invalid effectiveFrom.`);
          continue;
        }
        effectiveFrom = d.toISOString();
      }

      let yearlyRates: unknown | undefined;
      if (yearlyCell) {
        try {
          yearlyRates = JSON.parse(yearlyCell) as unknown;
        } catch {
          errors.push(`Row ${ri + 1}: yearlyRates is not valid JSON.`);
          continue;
        }
      }

      const postPayload: Record<string, unknown> = {
        hsCode: hsFormatted,
        description: description || null,
        headingDigits: headingDigitsCell.length === 4 ? headingDigitsCell : undefined,
        baseRate: baseRate === "" ? null : baseRate,
        unit: unit || null,
        effectiveFrom,
        isActive,
      };
      if (yearlyRates !== undefined) postPayload.yearlyRates = yearlyRates;

      const r = await adminFetch("/api/admin/tariff-catalog/lines", {
        method: "POST",
        body: JSON.stringify(postPayload),
      });
      if (r.ok) {
        ok++;
        existingHs.add(hsFormatted);
        continue;
      }
      if (r.status === 409) {
        skipped.push(`Row ${ri + 1} (${hsFormatted}): already exists — skipped.`);
        existingHs.add(hsFormatted);
        continue;
      }
      errors.push(`Row ${ri + 1} (${hsFormatted}): ${errMsgFromAdminRaw(r.raw, r.status)}`);
    }
    void queryClient.invalidateQueries({ queryKey: ["tariff-catalog-lines"] });
    invalidateTariffPickers();
    setCsvImportResult({ title: "Import tariff lines", ok, errors, skipped: capCsvSkipLog(skipped) });
  };

  const runLinesDescriptionUpdate = async (text: string) => {
    const matrix = parseCsv(text);
    if (matrix.length < 2) {
      setCsvImportResult({ title: "Update tariff line descriptions", ok: 0, errors: ["File is empty or has no data rows."] });
      return;
    }
    const headers = matrix[0]!.map((h) => h.trim());
    const hsIdx = colIndex(headers, "hsCode", "hscode", "hs_code");
    const descIdx = colIndex(headers, "description", "lineDescription", "linedescription", "descriptio", "descripto");
    if (hsIdx < 0) {
      setCsvImportResult({
        title: "Update tariff line descriptions",
        ok: 0,
        errors: ['Missing required column "hsCode".'],
      });
      return;
    }
    if (descIdx < 0) {
      setCsvImportResult({
        title: "Update tariff line descriptions",
        ok: 0,
        errors: ['Missing required column "description".'],
      });
      return;
    }

    let existingLines: Map<string, LinesResponse["items"][number]>;
    try {
      const rows = await fetchAllLines();
      existingLines = new Map(rows.map((r) => [r.hsCode, r]));
    } catch (e) {
      setCsvImportResult({
        title: "Update tariff line descriptions",
        ok: 0,
        errors: [`Could not load existing lines: ${(e as Error).message}`],
      });
      return;
    }

    const seenInFile = new Set<string>();
    const skipped: string[] = [];
    const errors: string[] = [];
    let ok = 0;

    for (let ri = 1; ri < matrix.length; ri++) {
      const row = matrix[ri]!;
      if (isCsvRowBlank(row)) continue;
      const hsRaw = unwrapExcelTextCell(row[hsIdx] ?? "");
      const d8 = normalizeHsDigitsImport(hsRaw);
      if (d8.length !== 8) {
        errors.push(`Row ${ri + 1}: hsCode must resolve to 8 digits (got "${hsRaw.trim() || "empty"}").`);
        continue;
      }

      if (seenInFile.has(d8)) {
        const previewHs = `${d8.slice(0, 4)}.${d8.slice(4, 6)}.${d8.slice(6, 8)}`;
        skipped.push(`Row ${ri + 1} (${previewHs}): duplicate HS code in this file - skipped.`);
        continue;
      }
      seenInFile.add(d8);

      const hsFormatted = `${d8.slice(0, 4)}.${d8.slice(4, 6)}.${d8.slice(6, 8)}`;
      const existing = existingLines.get(hsFormatted);
      if (!existing) {
        skipped.push(`Row ${ri + 1} (${hsFormatted}): tariff line not found in catalog - skipped.`);
        continue;
      }

      const description = (row[descIdx] ?? "").trim();
      const currentDescription = existing.lineDescription ?? existing.description ?? "";
      if (description === currentDescription) {
        skipped.push(`Row ${ri + 1} (${hsFormatted}): description is unchanged - skipped.`);
        continue;
      }

      const payload: Record<string, unknown> = {
        description: description || null,
      };
      const r = await adminFetch(`/api/admin/tariff-catalog/lines/${encodeURIComponent(hsFormatted)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      if (r.ok) {
        ok++;
        existingLines.set(hsFormatted, {
          ...existing,
          lineDescription: description || null,
          description: description || null,
        });
        continue;
      }
      errors.push(`Row ${ri + 1} (${hsFormatted}): ${errMsgFromAdminRaw(r.raw, r.status)}`);
    }

    void queryClient.invalidateQueries({ queryKey: ["tariff-catalog-lines"] });
    invalidateTariffPickers();
    setCsvImportResult({ title: "Update tariff line descriptions", ok, errors, skipped: capCsvSkipLog(skipped) });
  };

  const onCsvFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const kind = csvImportKindRef.current;
    csvImportKindRef.current = null;
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !kind) return;
    setCsvBusy(true);
    try {
      const text = await file.text();
      const matrix = parseCsv(text);
      if (kind === "headings") {
        const built = buildHeadingsImportPreview(matrix);
        if (!built.ok) {
          setCsvImportResult({ title: "Import headings", ok: 0, errors: [built.error] });
          return;
        }
        setCsvPreview({ kind: "headings", fileName: file.name, text, preview: built.data });
      } else {
        const built = buildLinesImportPreview(matrix);
        if (!built.ok) {
          setCsvImportResult({ title: kind === "lines-update" ? "Update tariff line descriptions" : "Import tariff lines", ok: 0, errors: [built.error] });
          return;
        }
        setCsvPreview({ kind, fileName: file.name, text, preview: built.data });
      }
    } catch (err) {
      setCsvImportResult({
        title: kind === "headings" ? "Import headings" : kind === "lines-update" ? "Update tariff line descriptions" : "Import tariff lines",
        ok: 0,
        errors: [(err as Error).message ?? "Could not read file"],
      });
    } finally {
      setCsvBusy(false);
    }
  };

  const confirmCsvImport = async () => {
    if (!csvPreview) return;
    const { kind, text } = csvPreview;
    setCsvPreview(null);
    setCsvBusy(true);
    try {
      if (kind === "headings") await runHeadingsImport(text);
      else if (kind === "lines") await runLinesImport(text);
      else await runLinesDescriptionUpdate(text);
    } catch (err) {
      setCsvImportResult({
        title: kind === "headings" ? "Import headings" : kind === "lines-update" ? "Update tariff line descriptions" : "Import tariff lines",
        ok: 0,
        errors: [(err as Error).message ?? "Import failed"],
      });
    } finally {
      setCsvBusy(false);
    }
  };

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
      {/* Visible in DOM for all builds; avoids relying on sr-only for the file picker. */}
      <input
        ref={csvFileRef}
        type="file"
        accept=".csv,text/csv"
        aria-hidden="true"
        tabIndex={-1}
        className="fixed left-0 top-0 h-px w-px overflow-hidden border-0 p-0 opacity-0"
        onChange={onCsvFilePicked}
      />

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-gray-900">HS headings &amp; tariff lines</h1>
          <p className="mt-1 text-sm text-gray-600">
            <span className="font-medium text-gray-800">Heading description</span> applies to the 4-digit HS row (chapter/heading).{" "}
            <span className="font-medium text-gray-800">Line description</span> is specific to each tariff line / HS code (8-digit identification). Lines should exist here before mapping standards.
          </p>
        </div>
        <div className="flex flex-col gap-2 rounded-2xl border border-gray-200 bg-gray-50/80 px-4 py-3 lg:max-w-lg lg:flex-shrink-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">CSV export / import</div>
          <p className="text-xs text-gray-600">
            Applies to the <span className="font-medium text-gray-800">{tab === "headings" ? "HS headings" : "tariff lines"}</span> tab. Templates
            and exports use Excel-safe <span className="font-mono text-[11px]">{"=\"…\""}</span> cells so leading zeros are not stripped. Import
            recovers
            zeros by left-padding digits (e.g. 409 → 0409). Display codes like <span className="font-mono text-[11px]">04.09</span> are set by the
            server from the 4-digit heading unless you add an optional <span className="font-mono text-[11px]">displayCode</span> column.
          </p>
          <div className="flex flex-wrap gap-2">
            {tab === "headings" ? (
              <>
                <button
                  type="button"
                  disabled={csvBusy}
                  onClick={downloadHeadingsImportTemplate}
                  className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-gray-50 disabled:opacity-50"
                >
                  Download template
                </button>
                <button
                  type="button"
                  disabled={csvBusy}
                  onClick={() => void exportHeadingsCsv()}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-white disabled:opacity-50"
                >
                  Export all
                </button>
                <button
                  type="button"
                  disabled={csvBusy}
                  onClick={() => void exportHeadingsCsvWithStats()}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-white disabled:opacity-50"
                  title="Includes displayCode and lineCount for reporting; import skips rows that already exist"
                >
                  Export + stats
                </button>
                {canEdit ? (
                  <button
                    type="button"
                    disabled={csvBusy}
                    onClick={() => {
                      csvImportKindRef.current = "headings";
                      csvFileRef.current?.click();
                    }}
                    className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-white disabled:opacity-50"
                  >
                    Import headings
                  </button>
                ) : null}
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={csvBusy}
                  onClick={downloadLinesImportTemplate}
                  className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-gray-50 disabled:opacity-50"
                >
                  Download template
                </button>
                <button
                  type="button"
                  disabled={csvBusy}
                  onClick={() => void exportLinesCsv()}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-white disabled:opacity-50"
                >
                  Export lines
                </button>
                {canEdit ? (
                  <>
                    <button
                      type="button"
                      disabled={csvBusy}
                      onClick={() => {
                        csvImportKindRef.current = "lines";
                        csvFileRef.current?.click();
                      }}
                      className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-white disabled:opacity-50"
                    >
                      Import lines
                    </button>
                    <button
                      type="button"
                      disabled={csvBusy}
                      onClick={() => {
                        csvImportKindRef.current = "lines-update";
                        csvFileRef.current?.click();
                      }}
                      className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900 shadow-sm hover:bg-amber-100 disabled:opacity-50"
                      title="Update only the description on existing tariff lines using hsCode + description columns"
                    >
                      Update descriptions
                    </button>
                  </>
                ) : null}
              </>
            )}
          </div>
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

      <Modal
        open={!!csvPreview}
        wide
        title={
          csvPreview?.kind === "headings"
            ? "Preview CSV import — HS headings"
            : csvPreview?.kind === "lines"
              ? "Preview CSV import — tariff lines"
              : csvPreview?.kind === "lines-update"
                ? "Preview CSV update — tariff line descriptions"
                : "Preview CSV import"
        }
        onClose={() => {
          if (!csvBusy) setCsvPreview(null);
        }}
        footer={
          csvPreview ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={csvBusy}
                className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                onClick={() => setCsvPreview(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  csvBusy ||
                  (csvPreview.preview.totalDataRows > 0 &&
                    csvPreview.preview.invalidRowCount >= csvPreview.preview.totalDataRows)
                }
                className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                onClick={() => void confirmCsvImport()}
              >
                {csvPreview.kind === "lines-update" ? "Update" : "Import"} {csvPreview.preview.totalDataRows} row
                {csvPreview.preview.totalDataRows === 1 ? "" : "s"}
              </button>
            </div>
          ) : null
        }
      >
        {csvPreview ? (
          <div className="space-y-4 text-sm text-gray-700">
            <div>
              <p>
                File{" "}
                <span className="rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-gray-900">{csvPreview.fileName}</span>
              </p>
              <p className="mt-2">
                <span className="font-semibold text-gray-900">{csvPreview.preview.totalDataRows}</span> non-empty data row(s) will be sent to the
                server.{" "}
                {csvPreview.kind === "lines-update"
                  ? "Rows update the description of existing tariff lines only. Missing HS codes, duplicate rows in the file, and unchanged descriptions are skipped."
                  : "Rows whose digits or HS code already exist in the catalog (or are duplicated in the file) are skipped - no overwrites."}
              </p>
              {csvPreview.preview.invalidRowCount > 0 ? (
                <p className="mt-2 text-amber-800">
                  <span className="font-semibold">{csvPreview.preview.invalidRowCount}</span> row(s) have validation issues (highlighted). They will
                  fail during import unless you fix the file.
                </p>
              ) : null}
              {csvPreview.preview.totalDataRows > 0 &&
              csvPreview.preview.invalidRowCount >= csvPreview.preview.totalDataRows ? (
                <p className="mt-2 text-sm text-rose-700">Every data row failed validation — adjust the CSV or column headers, then try again.</p>
              ) : null}
            </div>

            {csvPreview.preview.sample.length < csvPreview.preview.totalDataRows ? (
              <p className="text-xs text-gray-500">
                Showing the first {csvPreview.preview.sample.length} data rows (spreadsheet row numbers in the first column).
              </p>
            ) : (
              <p className="text-xs text-gray-500">Spreadsheet row numbers are shown in the first column (header is row 1).</p>
            )}

            {csvPreview.kind === "headings" ? (
              <div className="overflow-x-auto rounded-xl border border-gray-200">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-gray-50 font-semibold uppercase tracking-wide text-gray-600">
                    <tr>
                      <th className="whitespace-nowrap px-3 py-2">Row</th>
                      <th className="px-3 py-2">Digits</th>
                      <th className="px-3 py-2">Display code</th>
                      <th className="min-w-[12rem] px-3 py-2">Description</th>
                      <th className="min-w-[10rem] px-3 py-2">Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {csvPreview.preview.sample.map((r) => (
                      <tr key={r.sheetRow} className={r.issue ? "bg-amber-50/90" : "hover:bg-gray-50/80"}>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-gray-600">{r.sheetRow}</td>
                        <td className="px-3 py-2 font-mono">{r.digits}</td>
                        <td className="px-3 py-2 font-mono text-gray-800">
                          {r.displayCode || "—"}
                          {r.displayIsAuto && r.displayCode ? (
                            <span className="ml-1 font-sans text-[10px] font-normal text-gray-500">(auto)</span>
                          ) : null}
                        </td>
                        <td className="max-w-xs whitespace-normal break-words px-3 py-2 text-gray-800">{r.description || "—"}</td>
                        <td className="px-3 py-2 text-gray-800">{r.issue ? <span className="text-amber-900">{r.issue}</span> : "OK"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-gray-200">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-gray-50 font-semibold uppercase tracking-wide text-gray-600">
                    <tr>
                      <th className="whitespace-nowrap px-3 py-2">Row</th>
                      <th className="px-3 py-2">HS code</th>
                      <th className="px-3 py-2">Heading</th>
                      <th className="min-w-[10rem] px-3 py-2">Description</th>
                      <th className="px-3 py-2">Rate</th>
                      <th className="px-3 py-2">Unit</th>
                      <th className="px-3 py-2">Active</th>
                      <th className="min-w-[6rem] px-3 py-2">Yearly</th>
                      <th className="min-w-[9rem] px-3 py-2">Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {csvPreview.preview.sample.map((r) => (
                      <tr key={r.sheetRow} className={r.issue ? "bg-amber-50/90" : "hover:bg-gray-50/80"}>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-gray-600">{r.sheetRow}</td>
                        <td className="px-3 py-2 font-mono">{r.hsCode}</td>
                        <td className="px-3 py-2 font-mono">{r.headingDigits}</td>
                        <td className="max-w-[14rem] whitespace-normal break-words px-3 py-2 text-gray-800">{r.description || "—"}</td>
                        <td className="px-3 py-2 font-mono">{r.baseRate || "—"}</td>
                        <td className="px-3 py-2">{r.unit || "—"}</td>
                        <td className="px-3 py-2 font-mono">{r.isActive}</td>
                        <td
                          className="max-w-[8rem] truncate px-3 py-2 font-mono text-[10px] text-gray-600"
                          title={r.yearlyRatesTitle ?? r.yearlyRates}
                        >
                          {r.yearlyRates}
                        </td>
                        <td className="px-3 py-2 text-gray-800">{r.issue ? <span className="text-amber-900">{r.issue}</span> : "OK"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={!!csvImportResult}
        title={csvImportResult?.title ?? "CSV"}
        onClose={() => setCsvImportResult(null)}
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900"
              onClick={() => setCsvImportResult(null)}
            >
              OK
            </button>
          </div>
        }
      >
        {csvImportResult ? (
          <div className="space-y-3 text-sm text-gray-700">
            {csvImportResult.title.startsWith("Export") ? (
              csvImportResult.errors.length ? (
                <ul className="list-disc space-y-1 pl-5 text-rose-800">
                  {csvImportResult.errors.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : null
            ) : (
              <p>
                {csvImportResult.ok > 0 ? (
                  <>
                    Successfully {csvImportResult.title === "Update tariff line descriptions" ? "updated" : "added"}{" "}
                    <span className="font-semibold text-gray-900">{csvImportResult.ok}</span> row(s).
                  </>
                ) : (
                  <span className="text-rose-700">
                    No rows were {csvImportResult.title === "Update tariff line descriptions" ? "updated" : "added"}.
                  </span>
                )}
                {(csvImportResult.skipped?.length ?? 0) > 0 ? (
                  <span className="mt-1 block text-gray-600">
                    Skipped <span className="font-semibold">{csvImportResult.skipped?.length ?? 0}</span> row(s).
                  </span>
                ) : null}
                {csvImportResult.errors.length > 0 && csvImportResult.ok > 0 ? (
                  <span className="mt-1 block text-gray-600">{csvImportResult.errors.length} row(s) had errors (see below).</span>
                ) : null}
              </p>
            )}
            {(csvImportResult.skipped?.length ?? 0) > 0 && !csvImportResult.title.startsWith("Export") ? (
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Skipped rows</div>
                <ul className="max-h-40 list-disc space-y-1 overflow-auto pl-5 text-xs text-slate-700">
                  {(csvImportResult.skipped ?? []).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {csvImportResult.errors.length > 0 && !csvImportResult.title.startsWith("Export") ? (
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Row errors</div>
                <ul className="max-h-48 list-disc space-y-1 overflow-auto pl-5 text-xs text-rose-800">
                  {csvImportResult.errors.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {!csvImportResult.title.startsWith("Export") &&
            csvImportResult.errors.length === 0 &&
            csvImportResult.ok > 0 &&
            (csvImportResult.skipped?.length ?? 0) === 0 ? (
              <p className="text-xs text-gray-500">
                {csvImportResult.title === "Update tariff line descriptions"
                  ? "The CSV update only changes line descriptions; other tariff line fields stay unchanged."
                  : "Existing catalog keys are skipped on import; remove rows from the sheet or delete them in the app if you need to replace data."}
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </main>
  );
}
