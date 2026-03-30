"use client";

import * as React from "react";

import type { Standard, StandardCategory, StandardHSMapping, TariffLine, THC, TechnicalCommittee } from "@/lib/api";

export type ResultsTableProps = {
  standards: Standard[];
  thcs: THC[];
  tcs: TechnicalCommittee[];
  selectedStandards: string[];
  onSelectStandard: (id: string) => void;
  onRefresh: () => void;
};

type SortKey = "arsNumber" | "titleEn" | "category" | "year";
type SortDir = "asc" | "desc";

type ColumnKey =
  | "select"
  | "arsNumber"
  | "titleEn"
  | "category"
  | "year"
  | "thc"
  | "tariffs"
  | "actions";

type Column = {
  key: ColumnKey;
  label: string;
  sortable?: boolean;
  responsiveClassName?: string;
};

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function normalizeText(s: string) {
  return s.trim().toLowerCase();
}

function compareText(a: string, b: string) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function categoryLabel(cat: StandardCategory) {
  switch (cat) {
    case "Products_Goods":
      return "Products / Goods";
    case "Services":
      return "Services";
    case "Tests_Analysis_Sampling":
      return "Tests / Analysis";
    case "Codes_Glossaries_Units":
      return "Codes / Glossaries";
    default:
      return cat;
  }
}

function categoryStyles(cat: StandardCategory) {
  switch (cat) {
    case "Products_Goods":
      return { bg: "bg-blue-50", border: "border-blue-200", text: "text-blue-700" };
    case "Services":
      return { bg: "bg-emerald-50", border: "border-emerald-200", text: "text-emerald-700" };
    case "Tests_Analysis_Sampling":
      return { bg: "bg-amber-50", border: "border-amber-200", text: "text-amber-800" };
    case "Codes_Glossaries_Units":
      return { bg: "bg-fuchsia-50", border: "border-fuchsia-200", text: "text-fuchsia-700" };
    default:
      return { bg: "bg-gray-50", border: "border-gray-200", text: "text-gray-600" };
  }
}

function isTailwindBgClass(value: string) {
  return value.startsWith("bg-");
}

const THC_FALLBACK_PALETTE = [
  "bg-sky-100",
  "bg-indigo-100",
  "bg-violet-100",
  "bg-cyan-100",
  "bg-teal-100",
  "bg-emerald-100",
  "bg-lime-100",
  "bg-amber-100",
  "bg-rose-100",
  "bg-orange-100",
] as const;

function hashCode(input: string) {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h << 5) - h + input.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

function safeThcChipStyle(color?: string | null, thcCode?: string | null): { className?: string; style?: React.CSSProperties } {
  if (!color) {
    const seed = thcCode?.trim() || "default";
    return { className: THC_FALLBACK_PALETTE[hashCode(seed) % THC_FALLBACK_PALETTE.length] };
  }
  if (isTailwindBgClass(color)) return { className: color };
  // Assume it's a CSS color.
  return { style: { background: color } };
}

function downloadText(filename: string, text: string, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function csvEscape(value: string) {
  const v = value ?? "";
  if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

function mappingToHsCode(m: StandardHSMapping) {
  return m.hsCode;
}

function SortIcon(props: { dir?: SortDir; active?: boolean; className?: string; "aria-hidden"?: boolean }) {
  const { dir, active, className } = props;
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className={cn("h-4 w-4", active ? "opacity-90" : "opacity-40", className)}
      aria-hidden={props["aria-hidden"]}
    >
      {dir === "asc" ? (
        <path d="M10 4l4 5H6l4-5zM6 11h8l-4 5-4-5z" />
      ) : dir === "desc" ? (
        <path d="M6 9h8l-4 5-4-5zM10 4l4 5H6l4-5z" />
      ) : (
        <path d="M10 4l4 5H6l4-5zm0 12l-4-5h8l-4 5z" />
      )}
    </svg>
  );
}

function ChevronIcon(props: { open: boolean; className?: string; "aria-hidden"?: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className={cn("h-4 w-4 transition-transform", props.open ? "rotate-180" : "rotate-0", props.className)}
      aria-hidden={props["aria-hidden"]}
    >
      <path
        fillRule="evenodd"
        d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function XIcon(props: { className?: string; "aria-hidden"?: boolean }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className={props.className} aria-hidden={props["aria-hidden"]}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l8 8M14 6l-8 8" />
    </svg>
  );
}

const ALL_COLUMNS: Column[] = [
  { key: "select", label: "Select" },
  { key: "arsNumber", label: "ARS #", sortable: true },
  { key: "titleEn", label: "Title", sortable: true },
  { key: "category", label: "Category", sortable: true, responsiveClassName: "hidden md:table-cell" },
  { key: "year", label: "Year", sortable: true, responsiveClassName: "hidden sm:table-cell" },
  { key: "thc", label: "THC", responsiveClassName: "hidden lg:table-cell" },
  { key: "tariffs", label: "Tariff mappings", responsiveClassName: "hidden md:table-cell" },
  { key: "actions", label: "Actions" },
];

type DashboardTab = "standards" | "catalog";
type CatalogTab = "thc" | "tc" | "standards" | "tariffLines";

export function ResultsTable({ standards, thcs, tcs, selectedStandards, onSelectStandard, onRefresh }: ResultsTableProps) {
  const [sortKey, setSortKey] = React.useState<SortKey>("arsNumber");
  const [sortDir, setSortDir] = React.useState<SortDir>("asc");
  const [activeTab, setActiveTab] = React.useState<DashboardTab>("standards");
  const [catalogTab, setCatalogTab] = React.useState<CatalogTab>("thc");
  const [thcFilters, setThcFilters] = React.useState({ code: "", name: "", tcCode: "" });
  const [tcFilters, setTcFilters] = React.useState({ code: "", name: "", thcCode: "" });
  const [standardsFilters, setStandardsFilters] = React.useState({ ars: "", title: "", thcCode: "", tcCode: "" });
  const [tariffFilters, setTariffFilters] = React.useState({ hsCode: "", heading: "", description: "" });

  const [pageSize, setPageSize] = React.useState<10 | 25 | 50 | 100>(25);
  const [page, setPage] = React.useState(1);

  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const [quickViewId, setQuickViewId] = React.useState<string | null>(null);

  const [columnsOpen, setColumnsOpen] = React.useState(false);
  const [visibleCols, setVisibleCols] = React.useState<Record<ColumnKey, boolean>>(() => ({
    select: true,
    arsNumber: true,
    titleEn: true,
    category: true,
    year: true,
    thc: true,
    tariffs: true,
    actions: true,
  }));

  const selectedSet = React.useMemo(() => new Set(selectedStandards), [selectedStandards]);

  const sorted = React.useMemo(() => {
    const arr = standards.slice();
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "arsNumber":
          cmp = compareText(a.arsNumber, b.arsNumber);
          break;
        case "titleEn":
          cmp = compareText(a.titleEn, b.titleEn);
          break;
        case "category":
          cmp = compareText(categoryLabel(a.category), categoryLabel(b.category));
          break;
        case "year":
          cmp = a.year - b.year;
          break;
        default:
          cmp = 0;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return arr;
  }, [sortDir, sortKey, standards]);

  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  React.useEffect(() => {
    setPage((p) => clamp(p, 1, totalPages));
  }, [totalPages]);

  const pageItems = React.useMemo(() => {
    const start = (page - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }, [page, pageSize, sorted]);

  const visibleColumns = React.useMemo(() => {
    const enabled = new Set<ColumnKey>(Object.entries(visibleCols).filter(([, v]) => v).map(([k]) => k as ColumnKey));
    return ALL_COLUMNS.filter((c) => enabled.has(c.key));
  }, [visibleCols]);

  const allVisibleSelected = React.useMemo(() => {
    if (pageItems.length === 0) return false;
    return pageItems.every((s) => selectedSet.has(s.id));
  }, [pageItems, selectedSet]);

  const someVisibleSelected = React.useMemo(() => {
    return pageItems.some((s) => selectedSet.has(s.id));
  }, [pageItems, selectedSet]);

  const toggleSort = React.useCallback(
    (key: SortKey) => {
      setSortKey((prev) => {
        if (prev !== key) {
          setSortDir("asc");
          return key;
        }
        setSortDir((d) => (d === "asc" ? "desc" : "asc"));
        return prev;
      });
    },
    [],
  );

  const setAllVisible = React.useCallback(
    (shouldSelect: boolean) => {
      const ids = pageItems.map((s) => s.id);
      for (const id of ids) {
        const isSel = selectedSet.has(id);
        if (shouldSelect && !isSel) onSelectStandard(id);
        if (!shouldSelect && isSel) onSelectStandard(id);
      }
    },
    [onSelectStandard, pageItems, selectedSet],
  );

  const clearSelections = React.useCallback(() => {
    for (const id of selectedStandards) onSelectStandard(id);
  }, [onSelectStandard, selectedStandards]);

  const exportSelectedCsv = React.useCallback(
    (mode: "quick" | "detailed") => {
      const selected = standards.filter((s) => selectedSet.has(s.id));
      if (selected.length === 0) return;

      const headers =
        mode === "detailed"
          ? ["id", "arsNumber", "titleEn", "category", "year", "thcCode", "thcName", "hsCodes", "primaryHsCodes"]
          : ["id", "arsNumber", "titleEn", "category", "year", "thcCode", "hsCodes"];

      const rows = selected.map((s) => {
        const maps = s.hsMappings ?? [];
        const hsCodes = maps.map(mappingToHsCode).join(" | ");
        const primaryHs = maps.filter((m) => m.isPrimary).map(mappingToHsCode).join(" | ");
        const base = [
          s.id,
          s.arsNumber,
          s.titleEn,
          categoryLabel(s.category),
          String(s.year),
          s.thc?.code ?? "",
        ];
        if (mode === "detailed") {
          return [
            ...base,
            s.thc?.name ?? "",
            hsCodes,
            primaryHs,
          ];
        }
        return [...base, hsCodes];
      });

      const csv = [headers.map(csvEscape).join(","), ...rows.map((r) => r.map(csvEscape).join(","))].join("\n");
      downloadText(
        mode === "detailed" ? "arso-standards-report.csv" : "arso-standards-selected.csv",
        csv,
        "text/csv;charset=utf-8",
      );
    },
    [selectedSet, standards],
  );

  const quickView = React.useMemo(() => standards.find((s) => s.id === quickViewId) ?? null, [quickViewId, standards]);
  const quickViewDialogRef = React.useRef<HTMLDivElement | null>(null);
  const lastActiveRef = React.useRef<HTMLElement | null>(null);

  // Close modal on Escape
  React.useEffect(() => {
    if (!quickView) return;
    lastActiveRef.current = (document.activeElement as HTMLElement | null) ?? null;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setQuickViewId(null);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [quickView]);

  // Focus trap + restore for quick view modal
  React.useEffect(() => {
    if (!quickView) return;
    const root = quickViewDialogRef.current;
    const focusFirst = () => {
      const el = root?.querySelector<HTMLElement>(
        'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
      );
      el?.focus?.();
    };
    queueMicrotask(focusFirst);

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.tabIndex !== -1 && el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      lastActiveRef.current?.focus?.();
    };
  }, [quickView]);

  // Close column menu on outside click
  const colMenuRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (!columnsOpen) return;
      const el = colMenuRef.current;
      if (!el) return;
      if (e.target instanceof Node && el.contains(e.target)) return;
      setColumnsOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [columnsOpen]);

  const selectionCount = selectedStandards.length;
  const tcRows = React.useMemo(() => {
    const unique = new Map<string, { tcCode: string; tcName: string; thcCount: number }>();

    // Primary source: dashboard payload now includes all technical committees.
    for (const tc of tcs) {
      const tcCode = tc.code?.trim();
      if (!tcCode) continue;
      const tcName = tc.name?.trim() || "Unspecified";
      const key = `${tcCode}::${tcName}`;
      if (!unique.has(key)) unique.set(key, { tcCode, tcName, thcCount: 0 });
    }

    // Fallback for datasets with standards but without TC list payload.
    if (unique.size === 0) {
      for (const s of standards) {
        const tcCode = s.tc?.code?.trim();
        if (!tcCode) continue;
        const tcName = s.tc?.name?.trim() || "Unspecified";
        const key = `${tcCode}::${tcName}`;
        const prev = unique.get(key);
        if (prev) prev.thcCount += 1;
        else unique.set(key, { tcCode, tcName, thcCount: 1 });
      }
    }

    // Legacy fallback for datasets that still expose TC info directly on THC.
    if (unique.size === 0) {
      for (const thc of thcs) {
        const tcCode = thc.tcCode?.trim();
        if (!tcCode) continue;
        const tcName = thc.tcName?.trim() || "Unspecified";
        const key = `${tcCode}::${tcName}`;
        const prev = unique.get(key);
        if (prev) prev.thcCount += 1;
        else unique.set(key, { tcCode, tcName, thcCount: 1 });
      }
    }

    return [...unique.values()].sort((a, b) => compareText(a.tcCode, b.tcCode));
  }, [standards, tcs, thcs]);

  const tariffRows = React.useMemo(() => {
    const unique = new Map<
      string,
      { hsCode: string; heading: string; description: string; baseRate: string; unit: string; standardCount: number }
    >();
    for (const s of standards) {
      for (const m of s.hsMappings ?? []) {
        const line = m.tariffLine;
        const hsCode = line?.hsCode || m.hsCode;
        const heading = line?.heading?.trim() || "-";
        const description = line?.description?.trim() || "-";
        const baseRate = line?.baseRate != null ? String(line.baseRate) : "-";
        const unit = line?.unit?.trim() || "-";
        const key = `${hsCode}::${heading}::${description}::${baseRate}::${unit}`;
        const prev = unique.get(key);
        if (prev) prev.standardCount += 1;
        else unique.set(key, { hsCode, heading, description, baseRate, unit, standardCount: 1 });
      }
    }
    return [...unique.values()].sort((a, b) => compareText(a.hsCode, b.hsCode));
  }, [standards]);

  const filteredThcs = React.useMemo(() => {
    const codeQ = normalizeText(thcFilters.code);
    const nameQ = normalizeText(thcFilters.name);
    const tcCodeQ = normalizeText(thcFilters.tcCode);
    return thcs.filter((thc) => {
      const codeOk = !codeQ || normalizeText(thc.code).includes(codeQ);
      const nameOk = !nameQ || normalizeText(thc.name).includes(nameQ);
      const tcCodeOk = !tcCodeQ || normalizeText(thc.tcCode ?? "").includes(tcCodeQ);
      return codeOk && nameOk && tcCodeOk;
    });
  }, [thcFilters.code, thcFilters.name, thcFilters.tcCode, thcs]);

  const filteredTcRows = React.useMemo(() => {
    const codeQ = normalizeText(tcFilters.code);
    const nameQ = normalizeText(tcFilters.name);
    const thcCodeQ = normalizeText(tcFilters.thcCode);
    return tcRows.filter((tc) => {
      const codeOk = !codeQ || normalizeText(tc.tcCode).includes(codeQ);
      const nameOk = !nameQ || normalizeText(tc.tcName).includes(nameQ);
      const match = tcs.find((x) => x.code === tc.tcCode);
      const thcCodeOk = !thcCodeQ || normalizeText(match?.thcCode ?? "").includes(thcCodeQ);
      return codeOk && nameOk && thcCodeOk;
    });
  }, [tcFilters.code, tcFilters.name, tcFilters.thcCode, tcRows, tcs]);

  const filteredStandards = React.useMemo(() => {
    const arsQ = normalizeText(standardsFilters.ars);
    const titleQ = normalizeText(standardsFilters.title);
    const thcCodeQ = normalizeText(standardsFilters.thcCode);
    const tcCodeQ = normalizeText(standardsFilters.tcCode);
    return standards.filter((s) => {
      const arsOk = !arsQ || normalizeText(s.arsNumber).includes(arsQ);
      const titleOk = !titleQ || normalizeText(s.titleEn).includes(titleQ);
      const thcCodeOk = !thcCodeQ || normalizeText(s.thc?.code ?? "").includes(thcCodeQ);
      const tcCodeOk = !tcCodeQ || normalizeText(s.tc?.code ?? "").includes(tcCodeQ);
      return arsOk && titleOk && thcCodeOk && tcCodeOk;
    });
  }, [standards, standardsFilters.ars, standardsFilters.tcCode, standardsFilters.thcCode, standardsFilters.title]);

  const filteredTariffRows = React.useMemo(() => {
    const hsCodeQ = normalizeText(tariffFilters.hsCode);
    const headingQ = normalizeText(tariffFilters.heading);
    const descQ = normalizeText(tariffFilters.description);
    return tariffRows.filter((line) => {
      const hsCodeOk = !hsCodeQ || normalizeText(line.hsCode).includes(hsCodeQ);
      const headingOk = !headingQ || normalizeText(line.heading).includes(headingQ);
      const descOk = !descQ || normalizeText(line.description).includes(descQ);
      return hsCodeOk && headingOk && descOk;
    });
  }, [tariffFilters.description, tariffFilters.heading, tariffFilters.hsCode, tariffRows]);

  return (
    <section className="w-full">
      <div className="mb-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("standards")}
          className={cn(
            "rounded-xl px-3 py-2 text-xs font-semibold",
            activeTab === "standards"
              ? "bg-slate-700 border border-slate-600 text-white"
              : "border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 hover:border-gray-300",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
          )}
          aria-pressed={activeTab === "standards"}
          aria-label="Show standards table"
        >
          Standards
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("catalog")}
          className={cn(
            "rounded-xl px-3 py-2 text-xs font-semibold",
            activeTab === "catalog"
              ? "bg-slate-700 border border-slate-600 text-white"
              : "border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 hover:border-gray-300",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
          )}
          aria-pressed={activeTab === "catalog"}
          aria-label="Show THC, TC, standards, and tariff lines tab"
        >
          Sectors / Technical Committees / ARS Standards / EAC Tariff Lines
        </button>
      </div>

      {activeTab === "standards" ? (
      <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className={cn(
              "rounded-xl px-3 py-2 text-xs font-semibold",
              "border border-gray-200 bg-gray-50 text-gray-800",
              "hover:bg-gray-100 hover:border-gray-300",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
            )}
            aria-label="Refresh results"
          >
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setAllVisible(!allVisibleSelected)}
            className={cn(
              "rounded-xl px-3 py-2 text-xs font-semibold",
              "border border-gray-200 bg-gray-50 text-gray-800",
              "hover:bg-gray-100 hover:border-gray-300",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
            )}
            aria-label={allVisibleSelected ? "Deselect all on page" : "Select all on page"}
          >
            {allVisibleSelected ? "Deselect page" : "Select page"}
          </button>

          <button
            type="button"
            onClick={clearSelections}
            disabled={selectionCount === 0}
            className={cn(
              "rounded-xl px-3 py-2 text-xs font-semibold",
              "border border-gray-200 bg-gray-50 text-gray-800",
              "hover:bg-gray-100 hover:border-gray-300",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              "disabled:opacity-50 disabled:cursor-not-allowed",
            )}
            aria-label="Clear selections"
          >
            Clear selections ({selectionCount})
          </button>

          <button
            type="button"
            onClick={() => exportSelectedCsv("quick")}
            disabled={selectionCount === 0}
            className={cn(
              "rounded-xl px-3 py-2 text-xs font-semibold",
              "border border-gray-200 bg-gray-50 text-gray-800",
              "hover:bg-gray-100 hover:border-gray-300",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              "disabled:opacity-50 disabled:cursor-not-allowed",
            )}
            aria-label="Export selected as CSV"
          >
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => exportSelectedCsv("detailed")}
            disabled={selectionCount === 0}
            className={cn(
              "rounded-xl px-3 py-2 text-xs font-semibold",
              selectionCount > 0 ? "bg-slate-700 border-slate-600 text-white" : "border-gray-200 bg-gray-50 text-gray-800",
              "border hover:bg-gray-100 hover:border-gray-300",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              "disabled:opacity-50 disabled:cursor-not-allowed",
            )}
            aria-label="Generate report for selected items"
          >
            Generate report
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <div className="text-xs text-gray-600">
            {total === 0 ? "No results" : `${total} results`}
            {someVisibleSelected ? <span className="ml-2 text-gray-500">(page selection active)</span> : null}
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-gray-600">
              <span className="sr-only">Rows per page</span>
              <select
                className="rounded-xl border border-gray-200 bg-gray-50 px-2 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                value={pageSize}
                onChange={(e) => {
                  const next = Number(e.target.value) as 10 | 25 | 50 | 100;
                  setPageSize(next);
                  setPage(1);
                }}
                aria-label="Rows per page"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>

            <div className="relative" ref={colMenuRef}>
              <button
                type="button"
                onClick={() => setColumnsOpen((v) => !v)}
                className={cn(
                  "rounded-xl px-3 py-2 text-xs font-semibold",
                  "border border-gray-200 bg-gray-50 text-gray-800",
                  "hover:bg-gray-100 hover:border-gray-300",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                )}
                aria-haspopup="menu"
                aria-expanded={columnsOpen}
                aria-label="Toggle column visibility"
              >
                Columns
              </button>

              {columnsOpen ? (
                <div
                  role="menu"
                  aria-label="Column visibility"
                  className="absolute right-0 z-20 mt-2 w-64 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl"
                >
                  <div className="px-3 py-2 text-[11px] font-semibold tracking-wide text-gray-500">
                    Show columns
                  </div>
                  <div className="max-h-72 overflow-auto p-2">
                    {ALL_COLUMNS.filter((c) => c.key !== "select" && c.key !== "actions").map((c) => (
                      <label
                        key={c.key}
                        className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-2 text-xs text-gray-800 hover:bg-gray-100"
                      >
                        <input
                          type="checkbox"
                          checked={visibleCols[c.key]}
                          onChange={(e) => setVisibleCols((prev) => ({ ...prev, [c.key]: e.target.checked }))}
                          className="h-4 w-4 accent-slate-600"
                          aria-label={`Toggle ${c.label} column`}
                        />
                        <span>{c.label}</span>
                      </label>
                    ))}
                  </div>
                  <div className="border-t border-gray-200 p-2">
                    <button
                      type="button"
                      className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                      onClick={() =>
                        setVisibleCols({
                          select: true,
                          arsNumber: true,
                          titleEn: true,
                          category: true,
                          year: true,
                          thc: true,
                          tariffs: true,
                          actions: true,
                        })
                      }
                      aria-label="Reset column visibility"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 overflow-hidden rounded-2xl border border-gray-200 bg-gray-50">
        <div className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-0">
            <thead className="bg-gray-50">
              <tr>
                {visibleColumns.map((col) => {
                  const sortable = col.sortable && (col.key === "arsNumber" || col.key === "titleEn" || col.key === "category" || col.key === "year");
                  const active = sortable && (sortKey === col.key);
                  const label = col.label;
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      className={cn(
                        "sticky top-0 z-10 border-b border-gray-200 px-3 py-3 text-left text-[11px] font-semibold tracking-wide text-gray-600",
                        col.responsiveClassName,
                      )}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key as SortKey)}
                          className="inline-flex items-center gap-1 rounded-md px-1 py-1 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                          aria-label={`Sort by ${label}${active ? ` (${sortDir})` : ""}`}
                        >
                          <span>{label}</span>
                          <SortIcon active={active} dir={active ? sortDir : undefined} aria-hidden />
                        </button>
                      ) : (
                        <span>{label}</span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={visibleColumns.length} className="px-3 py-6 text-center text-sm text-gray-500">
                    No standards found.
                  </td>
                </tr>
              ) : (
                pageItems.map((s) => {
                  const isSelected = selectedSet.has(s.id);
                  const isExpanded = Boolean(expanded[s.id]);
                  const maps = s.hsMappings ?? [];
                  const cat = categoryStyles(s.category);
                  const thcChip = safeThcChipStyle(s.thc?.color, s.thc?.code);

                  return (
                    <React.Fragment key={s.id}>
                      <tr className={cn("border-b border-gray-200", isSelected ? "bg-slate-50" : "hover:bg-gray-100")}>
                        {visibleCols.select ? (
                          <td className="px-3 py-3 align-top">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => onSelectStandard(s.id)}
                              className="mt-0.5 h-4 w-4 accent-slate-600"
                              aria-label={`Select ${s.arsNumber}`}
                            />
                          </td>
                        ) : null}

                        {visibleCols.arsNumber ? (
                          <td className="px-3 py-3 align-top">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setExpanded((prev) => ({ ...prev, [s.id]: !prev[s.id] }))}
                                className={cn(
                                  "inline-flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-gray-700",
                                  "hover:bg-gray-100 hover:border-gray-300",
                                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                                )}
                                aria-label={isExpanded ? "Collapse tariff mappings" : "Expand tariff mappings"}
                              >
                                <ChevronIcon open={isExpanded} aria-hidden />
                              </button>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-gray-900">{s.arsNumber}</div>
                                <div className="text-[11px] text-gray-500">{s.version ? `v${s.version}` : `ID ${s.id}`}</div>
                              </div>
                            </div>
                          </td>
                        ) : null}

                        {visibleCols.titleEn ? (
                          <td className="px-3 py-3 align-top">
                            <div className="min-w-[240px]">
                              <div className="text-sm font-semibold text-gray-900 line-clamp-2">{s.titleEn}</div>
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold", cat.bg, cat.border, cat.text)}>
                                  {categoryLabel(s.category)}
                                </span>
                                <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-600">
                                  Year {s.year}
                                </span>
                              </div>
                            </div>
                          </td>
                        ) : null}

                        {visibleCols.category ? (
                          <td className={cn("px-3 py-3 align-top hidden md:table-cell")}>
                            <span className={cn("inline-flex items-center rounded-full border px-2 py-1 text-[11px] font-semibold", cat.bg, cat.border, cat.text)}>
                              {categoryLabel(s.category)}
                            </span>
                          </td>
                        ) : null}

                        {visibleCols.year ? (
                          <td className={cn("px-3 py-3 align-top hidden sm:table-cell")}>
                            <span className="text-sm text-gray-800">{s.year}</span>
                          </td>
                        ) : null}

                        {visibleCols.thc ? (
                          <td className={cn("px-3 py-3 align-top hidden lg:table-cell")}>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-2 rounded-full border border-gray-200 px-2 py-1 text-[11px] font-semibold text-gray-800",
                                  thcChip.className,
                                )}
                                style={thcChip.style}
                                aria-label={`Sector ${s.thc?.code ?? ""}`}
                              >
                                <span className="inline-block h-2 w-2 rounded-full bg-gray-300" aria-hidden />
                                <span className="truncate">{s.thc?.code ?? "Sector"}</span>
                              </span>
                              <span className="text-[11px] text-gray-500 line-clamp-1">{s.thc?.name ?? ""}</span>
                            </div>
                          </td>
                        ) : null}

                        {visibleCols.tariffs ? (
                          <td className={cn("px-3 py-3 align-top hidden md:table-cell")}>
                            {maps.length === 0 ? (
                              <span className="text-xs text-gray-500">No mappings</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {maps.slice(0, 3).map((m) => (
                                  <span
                                    key={m.id}
                                    className={cn(
                                      "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                                      m.isPrimary ? "border-slate-300 bg-slate-100 text-slate-800" : "border-gray-200 bg-gray-50 text-gray-600",
                                    )}
                                  >
                                    {m.hsCode}
                                  </span>
                                ))}
                                {maps.length > 3 ? (
                                  <span className="text-[10px] font-semibold text-gray-500">+{maps.length - 3} more</span>
                                ) : null}
                              </div>
                            )}
                          </td>
                        ) : null}

                        {visibleCols.actions ? (
                          <td className="px-3 py-3 align-top">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setQuickViewId(s.id)}
                                className={cn(
                                  "rounded-xl px-3 py-2 text-xs font-semibold",
                                  "border border-gray-200 bg-gray-50 text-gray-800",
                                  "hover:bg-gray-100 hover:border-gray-300",
                                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                                )}
                                aria-label={`Quick view ${s.arsNumber}`}
                              >
                                Quick view
                              </button>
                            </div>
                          </td>
                        ) : null}
                      </tr>

                      {isExpanded ? (
                        <tr className="border-b border-gray-200">
                          <td colSpan={visibleColumns.length} className="px-3 pb-4 pt-0">
                            <div className="mt-2 rounded-2xl border border-gray-200 bg-gray-50 p-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-xs font-semibold text-gray-700">Tariff mappings</div>
                                <div className="text-[11px] text-gray-500">
                                  {maps.length} mapping{maps.length === 1 ? "" : "s"}
                                </div>
                              </div>

                              {maps.length === 0 ? (
                                <div className="mt-2 text-sm text-gray-500">No tariff mappings available.</div>
                              ) : (
                                <div className="mt-2 overflow-hidden rounded-xl border border-gray-200 bg-white">
                                  <div className="overflow-x-auto">
                                    <table className="min-w-full text-left">
                                      <thead className="bg-gray-50">
                                        <tr>
                                          <th className="min-w-[420px] px-3 py-2 text-[11px] font-semibold text-gray-600">Heading / Tariff line</th>
                                          <th className="px-3 py-2 text-[11px] font-semibold text-gray-600">Rate</th>
                                          <th className="px-3 py-2 text-[11px] font-semibold text-gray-600">Active</th>
                                          <th className="px-3 py-2 text-[11px] font-semibold text-gray-600">Map</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {maps.map((m) => {
                                          const tariffLine = m.tariffLine as TariffLine | undefined;
                                          const normalizedHeadingDigits =
                                            tariffLine?.headingDigits?.replace(/\D/g, "").slice(0, 4) ||
                                            tariffLine?.heading?.replace(/\D/g, "").slice(0, 4) ||
                                            m.hsCode.replace(/\D/g, "").slice(0, 4);
                                          const headingDisplay = normalizedHeadingDigits || "—";
                                          const headingDesc = tariffLine?.headingDescription?.trim() || "—";
                                          const lineDesc = m.tariffLine?.description ?? "—";
                                          const rate = m.tariffLine?.baseRate != null ? String(m.tariffLine.baseRate) : "—";
                                          const isActive = m.tariffLine?.isActive;
                                          return (
                                            <tr key={m.id} className={cn("border-t border-gray-100", m.isPrimary ? "bg-slate-50/70" : "bg-white")}>
                                              <td className="px-3 py-2 text-xs text-gray-700">
                                                <div className="space-y-1">
                                                  <div className="flex flex-wrap items-start gap-2">
                                                    <span className="font-mono font-semibold text-gray-900">{headingDisplay}</span>
                                                    <span className="whitespace-normal break-words text-gray-700">{headingDesc}</span>
                                                  </div>
                                                  <div className="pl-4">
                                                    <div className="flex flex-wrap items-start gap-2">
                                                      <span className="font-mono text-gray-800">{m.hsCode}</span>
                                                      <span className="whitespace-normal break-words text-gray-700">{lineDesc}</span>
                                                    </div>
                                                  </div>
                                                </div>
                                              </td>
                                              <td className="px-3 py-2 font-mono text-xs text-gray-700">{rate}</td>
                                              <td className="px-3 py-2 text-xs text-gray-700">
                                                {isActive == null ? "—" : isActive ? "Yes" : "No"}
                                              </td>
                                              <td className="px-3 py-2 text-xs">
                                                <span
                                                  className={cn(
                                                    "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                                                    m.isPrimary ? "border-slate-300 bg-slate-100 text-slate-800" : "border-gray-200 bg-gray-50 text-gray-600",
                                                  )}
                                                >
                                                  {m.isPrimary ? "Primary" : "Secondary"}
                                                </span>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-2 border-t border-gray-200 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-gray-500">
            Page <span className="font-semibold text-gray-700">{page}</span> of{" "}
            <span className="font-semibold text-gray-700">{totalPages}</span>
          </div>

          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <button
              type="button"
              onClick={() => setPage(1)}
              disabled={page <= 1}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                "border border-gray-200 bg-gray-50 text-gray-800",
                "hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                "disabled:opacity-50 disabled:cursor-not-allowed",
              )}
              aria-label="First page"
            >
              First
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                "border border-gray-200 bg-gray-50 text-gray-800",
                "hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                "disabled:opacity-50 disabled:cursor-not-allowed",
              )}
              aria-label="Previous page"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                "border border-gray-200 bg-gray-50 text-gray-800",
                "hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                "disabled:opacity-50 disabled:cursor-not-allowed",
              )}
              aria-label="Next page"
            >
              Next
            </button>
            <button
              type="button"
              onClick={() => setPage(totalPages)}
              disabled={page >= totalPages}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                "border border-gray-200 bg-gray-50 text-gray-800",
                "hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                "disabled:opacity-50 disabled:cursor-not-allowed",
              )}
              aria-label="Last page"
            >
              Last
            </button>
          </div>
        </div>
      </div>
      </>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCatalogTab("thc")}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                catalogTab === "thc"
                  ? "bg-slate-700 border border-slate-600 text-white"
                  : "border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-pressed={catalogTab === "thc"}
              aria-label="Show Sectors list"
            >
              Sectors
            </button>
            <button
              type="button"
              onClick={() => setCatalogTab("tc")}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                catalogTab === "tc"
                  ? "bg-slate-700 border border-slate-600 text-white"
                  : "border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-pressed={catalogTab === "tc"}
              aria-label="Show TC list"
            >
              TC
            </button>
            <button
              type="button"
              onClick={() => setCatalogTab("standards")}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                catalogTab === "standards"
                  ? "bg-slate-700 border border-slate-600 text-white"
                  : "border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-pressed={catalogTab === "standards"}
              aria-label="Show standards list"
            >
              Standards
            </button>
            <button
              type="button"
              onClick={() => setCatalogTab("tariffLines")}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold",
                catalogTab === "tariffLines"
                  ? "bg-slate-700 border border-slate-600 text-white"
                  : "border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 hover:border-gray-300",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-pressed={catalogTab === "tariffLines"}
              aria-label="Show tariff lines list"
            >
              Tariff Lines
            </button>
          </div>

          {catalogTab === "thc" ? (
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-gray-200 bg-gray-50 p-3 md:grid-cols-4">
              <input
                type="text"
                value={thcFilters.code}
                onChange={(e) => setThcFilters((prev) => ({ ...prev, code: e.target.value }))}
                placeholder="Filter THC code"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter THC code"
              />
              <input
                type="text"
                value={thcFilters.name}
                onChange={(e) => setThcFilters((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Filter THC name"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter THC name"
              />
              <input
                type="text"
                value={thcFilters.tcCode}
                onChange={(e) => setThcFilters((prev) => ({ ...prev, tcCode: e.target.value }))}
                placeholder="Filter TC code"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter THC TC code"
              />
              <button
                type="button"
                onClick={() => setThcFilters({ code: "", name: "", tcCode: "" })}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                aria-label="Clear THC filters"
              >
                Clear filters
              </button>
            </div>
          ) : null}

          {catalogTab === "tc" ? (
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-gray-200 bg-gray-50 p-3 md:grid-cols-4">
              <input
                type="text"
                value={tcFilters.code}
                onChange={(e) => setTcFilters((prev) => ({ ...prev, code: e.target.value }))}
                placeholder="Filter TC code"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter TC code"
              />
              <input
                type="text"
                value={tcFilters.name}
                onChange={(e) => setTcFilters((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Filter TC name"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter TC name"
              />
              <input
                type="text"
                value={tcFilters.thcCode}
                onChange={(e) => setTcFilters((prev) => ({ ...prev, thcCode: e.target.value }))}
                placeholder="Filter THC code"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter TC THC code"
              />
              <button
                type="button"
                onClick={() => setTcFilters({ code: "", name: "", thcCode: "" })}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                aria-label="Clear TC filters"
              >
                Clear filters
              </button>
            </div>
          ) : null}

          {catalogTab === "standards" ? (
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-gray-200 bg-gray-50 p-3 md:grid-cols-5">
              <input
                type="text"
                value={standardsFilters.ars}
                onChange={(e) => setStandardsFilters((prev) => ({ ...prev, ars: e.target.value }))}
                placeholder="Filter ARS #"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter standards ARS number"
              />
              <input
                type="text"
                value={standardsFilters.title}
                onChange={(e) => setStandardsFilters((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="Filter title"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter standards title"
              />
              <input
                type="text"
                value={standardsFilters.thcCode}
                onChange={(e) => setStandardsFilters((prev) => ({ ...prev, thcCode: e.target.value }))}
                placeholder="Filter THC code"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter standards THC code"
              />
              <input
                type="text"
                value={standardsFilters.tcCode}
                onChange={(e) => setStandardsFilters((prev) => ({ ...prev, tcCode: e.target.value }))}
                placeholder="Filter TC code"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter standards TC code"
              />
              <button
                type="button"
                onClick={() => setStandardsFilters({ ars: "", title: "", thcCode: "", tcCode: "" })}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                aria-label="Clear standards filters"
              >
                Clear filters
              </button>
            </div>
          ) : null}

          {catalogTab === "tariffLines" ? (
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-gray-200 bg-gray-50 p-3 md:grid-cols-4">
              <input
                type="text"
                value={tariffFilters.hsCode}
                onChange={(e) => setTariffFilters((prev) => ({ ...prev, hsCode: e.target.value }))}
                placeholder="Filter HS code"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter tariff lines HS code"
              />
              <input
                type="text"
                value={tariffFilters.heading}
                onChange={(e) => setTariffFilters((prev) => ({ ...prev, heading: e.target.value }))}
                placeholder="Filter heading"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter tariff lines heading"
              />
              <input
                type="text"
                value={tariffFilters.description}
                onChange={(e) => setTariffFilters((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Filter description"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-slate-400"
                aria-label="Filter tariff lines description"
              />
              <button
                type="button"
                onClick={() => setTariffFilters({ hsCode: "", heading: "", description: "" })}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                aria-label="Clear tariff filters"
              >
                Clear filters
              </button>
            </div>
          ) : null}

          {catalogTab === "thc" ? (
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-50">
              <div className="border-b border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700">
                THC ({filteredThcs.length})
              </div>
              <div className="max-h-[420px] overflow-auto">
                <table className="min-w-full border-separate border-spacing-0">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">Code</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">Name</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">TC</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredThcs.map((thc) => (
                      <tr key={thc.id} className="hover:bg-gray-100">
                        <td className="border-b border-gray-200 px-3 py-2 text-xs font-semibold text-gray-800">
                          {(() => {
                            const thcTone = safeThcChipStyle(thc.color, thc.code);
                            return (
                              <span
                                className={cn(
                                  "inline-flex items-center rounded-full border border-gray-200 px-2 py-0.5",
                                  thcTone.className,
                                )}
                                style={thcTone.style}
                              >
                                {thc.code}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-700">{thc.name}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-600">{thc.tcCode ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {catalogTab === "tc" ? (
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-50">
              <div className="border-b border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700">
                TC ({filteredTcRows.length})
              </div>
              <div className="max-h-[420px] overflow-auto">
                <table className="min-w-full border-separate border-spacing-0">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">TC Code</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">TC Name</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">THC</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">THC Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTcRows.map((tc) => {
                      const match = tcs.find((x) => x.code === tc.tcCode);
                      const thcLabel = [match?.thcCode, match?.thcName].filter(Boolean).join(" - ") || "-";
                      return (
                      <tr key={`${tc.tcCode}-${tc.tcName}`} className="hover:bg-gray-100">
                        <td className="border-b border-gray-200 px-3 py-2 text-xs font-semibold text-gray-800">{tc.tcCode}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-700">{tc.tcName}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-600">{thcLabel}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-600">{tc.thcCount}</td>
                      </tr>
                    )})}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {catalogTab === "standards" ? (
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-50">
              <div className="border-b border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700">
                Standards ({filteredStandards.length})
              </div>
              <div className="max-h-[420px] overflow-auto">
                <table className="min-w-full border-separate border-spacing-0">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">ARS #</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">Title</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">THC Code</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">THC Name</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">TC Code</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">TC Name</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStandards.map((s) => (
                      <tr key={s.id} className="hover:bg-gray-100">
                        <td className="border-b border-gray-200 px-3 py-2 text-xs font-semibold text-gray-800">{s.arsNumber}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-700">{s.titleEn}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-600">
                          {s.thc?.code ? (
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full border border-gray-200 px-2 py-0.5 text-[11px] font-semibold text-gray-700",
                                safeThcChipStyle(s.thc.color, s.thc.code).className,
                              )}
                              style={safeThcChipStyle(s.thc.color, s.thc.code).style}
                            >
                              {s.thc.code}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-700">{s.thc?.name ?? "-"}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-700">{s.tc?.code ?? "-"}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-700">{s.tc?.name ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {catalogTab === "tariffLines" ? (
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-50">
              <div className="border-b border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700">
                Tariff Lines ({filteredTariffRows.length})
              </div>
              <div className="max-h-[420px] overflow-auto">
                <table className="min-w-full border-separate border-spacing-0">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">HS Code</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">Heading</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">Description</th>
                      <th className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold text-gray-600">Base Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTariffRows.map((line) => (
                      <tr key={`${line.hsCode}-${line.heading}-${line.description}`} className="hover:bg-gray-100">
                        <td className="border-b border-gray-200 px-3 py-2 text-xs font-semibold text-gray-800">{line.hsCode}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-700">{line.heading}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-700">{line.description}</td>
                        <td className="border-b border-gray-200 px-3 py-2 text-xs text-gray-600">{line.baseRate}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {quickView ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Details for ${quickView.arsNumber}`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setQuickViewId(null);
          }}
        >
          <div
            ref={quickViewDialogRef}
            className="w-full max-w-3xl overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-200 p-4">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-gray-600">{quickView.arsNumber}</div>
                <div className="mt-1 text-base font-semibold text-gray-900">{quickView.titleEn}</div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {(() => {
                    const cat = categoryStyles(quickView.category);
                    return (
                      <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold", cat.bg, cat.border, cat.text)}>
                        {categoryLabel(quickView.category)}
                      </span>
                    );
                  })()}
                  <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-600">
                    Year {quickView.year}
                  </span>
                  {quickView.version ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-600">
                      v{quickView.version}
                    </span>
                  ) : null}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setQuickViewId(null)}
                className={cn(
                  "inline-flex h-9 w-9 items-center justify-center rounded-xl border border-gray-200 bg-gray-50 text-gray-700",
                  "hover:bg-gray-100 hover:border-gray-300",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                )}
                aria-label="Close quick view"
              >
                <XIcon className="h-5 w-5" aria-hidden />
              </button>
            </div>

            <div className="max-h-[70vh] overflow-auto p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
                  <div className="text-[11px] font-semibold text-gray-500">THC</div>
                  <div className="mt-1 text-sm font-semibold text-gray-800">
                    {quickView.thc?.code ?? "—"}{" "}
                    <span className="text-sm font-normal text-gray-500">{quickView.thc?.name ?? ""}</span>
                  </div>
                </div>
                <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
                  <div className="text-[11px] font-semibold text-gray-500">Titles</div>
                  <div className="mt-1 text-xs text-gray-700">
                    {quickView.titleFr ? <div>FR: {quickView.titleFr}</div> : null}
                    {quickView.titleAr ? <div>AR: {quickView.titleAr}</div> : null}
                    {quickView.titlePt ? <div>PT: {quickView.titlePt}</div> : null}
                    {!quickView.titleFr && !quickView.titleAr && !quickView.titlePt ? <div>—</div> : null}
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-gray-200 bg-gray-50 p-3">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-semibold text-gray-500">Tariff mappings</div>
                  <div className="text-[11px] text-gray-500">{(quickView.hsMappings ?? []).length} total</div>
                </div>
                {(quickView.hsMappings ?? []).length === 0 ? (
                  <div className="mt-2 text-sm text-gray-500">No mappings.</div>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {(quickView.hsMappings ?? []).map((m) => (
                      <span
                        key={m.id}
                        className={cn(
                          "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          m.isPrimary ? "border-slate-300 bg-slate-100 text-slate-800" : "border-gray-200 bg-gray-50 text-gray-600",
                        )}
                      >
                        {m.hsCode}
                        {m.isPrimary ? <span className="ml-1 text-[10px] text-slate-600">(P)</span> : null}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t border-gray-200 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-gray-500">Tip: press Esc to close.</div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!selectedSet.has(quickView.id)) onSelectStandard(quickView.id);
                    exportSelectedCsv("quick");
                  }}
                  className={cn(
                    "rounded-xl px-3 py-2 text-xs font-semibold",
                    "border border-gray-200 bg-gray-50 text-gray-800",
                    "hover:bg-gray-100 hover:border-gray-300",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  )}
                  aria-label="Export this standard as CSV"
                >
                  Export this
                </button>
                <button
                  type="button"
                  onClick={() => setQuickViewId(null)}
                  className={cn(
                    "rounded-xl px-3 py-2 text-xs font-semibold",
                    "bg-slate-700 border border-slate-600 text-white",
                    "hover:bg-slate-600 hover:border-slate-500",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  )}
                  aria-label="Close quick view"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

