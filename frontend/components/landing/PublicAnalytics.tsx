"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useAuth } from "@/hooks/useAuth";
import {
  fetchPublicAnalytics,
  isAxiosError,
  type PublicAnalyticsProductStandardsByTcCategory,
  type PublicAnalyticsMatrixTcRow,
  type PublicAnalyticsMatrixThcRow,
  type PublicAnalyticsResponse,
  type StandardCategory,
} from "@/lib/api";
import { HsMappingAnalyticsDashboard } from "@/components/landing/HsMappingAnalyticsDashboard";

const STORAGE_KEY = "arso.publicAnalytics.v4";

/** Dropped from UI and default customize order; still stripped from migrated localStorage. */
const RETIRED_WIDGET_IDS = new Set([
  "tariffLines",
  "supersessionHint",
  "mappingsDetail",
  "standardVerification",
]);

const CHART_COLORS = ["#0d9488", "#475569", "#d97706", "#7c3aed"];

const chartTooltipProps = {
  contentStyle: {
    backgroundColor: "#ffffff",
    border: "1px solid #e5e7eb",
    borderRadius: "8px",
    fontSize: "12px",
    boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.08)",
    padding: "10px 12px",
  },
  cursor: { fill: "rgba(13, 148, 136, 0.08)" },
} as const;

// Enhanced custom tooltip for better UX - shows percentages and context
function CustomBarTooltip({ active, payload, label }: any) {
  if (!active || !payload || !payload.length) return null;

  const row = payload[0]?.payload;
  if (!row) return null;

  const total = row.totalProduct || row.count || row.total || 0;
  const items = payload.filter((p: any) => p.value > 0);

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-xl text-xs min-w-[220px]">
      <div className="font-semibold text-gray-900 mb-2 flex items-center gap-2">
        {row.label || label}
        {row.fullName && <span className="font-normal text-gray-500">— {row.fullName}</span>}
      </div>
      {row.totalProduct !== undefined && (
        <div className="text-[10px] text-gray-500 mb-1.5">Total product standards: {total}</div>
      )}
      <div className="space-y-1.5">
        {items.map((entry: any, idx: number) => {
          const pct = total > 0 ? Math.round((entry.value / total) * 100) : 0;
          return (
            <div key={idx} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: entry.color || entry.fill }} />
                <span className="text-gray-700">{entry.name}</span>
              </div>
              <div className="font-mono tabular-nums text-gray-900">
                {entry.value}
                {total > 0 && <span className="ml-1 text-[10px] text-gray-500">({pct}%)</span>}
              </div>
            </div>
          );
        })}
      </div>
      {row.approvedWithHs !== undefined && (
        <div className="mt-2 pt-2 border-t border-gray-100 text-[10px] text-emerald-700">
          Approved with HS: {row.approvedWithHs + row.approvedWithoutHs > 0 
            ? Math.round(((row.approvedWithHs + row.approvedWithoutHs) / (row.approvedWithHs + row.approvedWithoutHs + row.approvedWithoutAnything || 1)) * 100) 
            : 0}%
        </div>
      )}
    </div>
  );
}

function CustomPieTooltip({ active, payload }: any) {
  if (!active || !payload || !payload.length) return null;
  const entry = payload[0];
  const total = payload.reduce((sum: number, p: any) => sum + p.value, 0);
  const pct = total > 0 ? Math.round((entry.value / total) * 100) : 0;
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-xl text-xs">
      <div className="font-semibold text-gray-900">{entry.name}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-xl font-semibold tabular-nums text-gray-900">{entry.value}</span>
        <span className="text-xs text-gray-500">({pct}%)</span>
      </div>
    </div>
  );
}

export const PUBLIC_ANALYTICS_WIDGET_IDS = [
  "totalStandards",
  "mappingCoverage",
  "thcCounts",
  "chartsCategoryAndLinkage",
  "standardsByCategory",
  "standardsByStatus",
  "standardsByYear",
  "committeesCount",
  "tcTop",
] as const;

export type PublicAnalyticsWidgetId = (typeof PUBLIC_ANALYTICS_WIDGET_IDS)[number];

type Prefs = {
  order: PublicAnalyticsWidgetId[];
  hidden: PublicAnalyticsWidgetId[];
};

const WIDGET_LABELS: Record<PublicAnalyticsWidgetId, { title: string; hint?: string }> = {
  totalStandards: { title: "Standards catalogue" },
  mappingCoverage: { title: "HS mapping coverage" },
  standardsByCategory: { title: "Standards by category" },
  standardsByStatus: { title: "Standards by status" },
  standardsByYear: { title: "Standards by year" },
  committeesCount: { title: "Committees (THC / TC)" },
  thcCounts: { title: "Standards per THC" },
  chartsCategoryAndLinkage: { title: "Category mix and HS-linked standards" },
  tcTop: { title: "Top technical committees" },
};

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function defaultPrefs(): Prefs {
  return { order: [...PUBLIC_ANALYTICS_WIDGET_IDS], hidden: [] };
}

function sanitizeWidgetList(ids: PublicAnalyticsWidgetId[]): PublicAnalyticsWidgetId[] {
  return ids.filter((id) => !RETIRED_WIDGET_IDS.has(id));
}

function loadPrefs(): Prefs {
  if (typeof window === "undefined") return defaultPrefs();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultPrefs();
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    const order = Array.isArray(parsed.order)
      ? sanitizeWidgetList(
          parsed.order.filter((id): id is PublicAnalyticsWidgetId =>
            (PUBLIC_ANALYTICS_WIDGET_IDS as readonly string[]).includes(id as string),
          ),
        )
      : [];
    const hidden = Array.isArray(parsed.hidden)
      ? sanitizeWidgetList(
          parsed.hidden.filter((id): id is PublicAnalyticsWidgetId =>
            (PUBLIC_ANALYTICS_WIDGET_IDS as readonly string[]).includes(id as string),
          ),
        )
      : [];
    const mergedOrder = sanitizeWidgetList(
      [...new Set([...order, ...PUBLIC_ANALYTICS_WIDGET_IDS])] as PublicAnalyticsWidgetId[],
    );
    return { order: mergedOrder, hidden };
  } catch {
    return defaultPrefs();
  }
}

function savePrefs(prefs: Prefs) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
}

const CATEGORY_ORDER: StandardCategory[] = [
  "Products_Goods",
  "Services",
  "Tests_Analysis_Sampling",
  "Codes_Glossaries_Units",
];

const EMPTY_MATRIX_TC_ROWS: PublicAnalyticsMatrixTcRow[] = [];
const EMPTY_MATRIX_THC_ROWS: PublicAnalyticsMatrixThcRow[] = [];
const EMPTY_PRODUCT_BY_STATUS: {
  approvedPublished: PublicAnalyticsProductStandardsByTcCategory[];
  underDevelopment: PublicAnalyticsProductStandardsByTcCategory[];
} = {
  approvedPublished: [],
  underDevelopment: [],
};
const EMPTY_CATEGORY_COUNTS: Record<StandardCategory, number> = {
  Products_Goods: 0,
  Services: 0,
  Tests_Analysis_Sampling: 0,
  Codes_Glossaries_Units: 0,
};

function categoryLabel(cat: StandardCategory) {
  switch (cat) {
    case "Products_Goods":
      return "Products / goods";
    case "Services":
      return "Services";
    case "Tests_Analysis_Sampling":
      return "Tests / analysis / sampling";
    case "Codes_Glossaries_Units":
      return "Codes / glossaries / units";
    default:
      return cat;
  }
}

const SECTION_NAV: Array<{ id: string; label: string }> = [
  { id: "pi-overview", label: "Overview" },
  { id: "pi-approved-shs", label: "Approved — SHS" },
  { id: "pi-approved-tc", label: "Approved — TC" },
  { id: "pi-dev-shs", label: "Under dev — SHS" },
  { id: "pi-dev-tc", label: "Under dev — TC" },
  { id: "pi-product-hs", label: "Product HS mapping" },
  { id: "pi-product-hs-tc", label: "Product HS by TC" },
  { id: "pi-more", label: "More metrics" },
];

const HOW_IT_WORKS_STEPS = [
  { emoji: "1️⃣", title: "Select Standards", desc: "Browse or search through ARSO standards catalogue" },
  { emoji: "2️⃣", title: "Map to HS Codes", desc: "Automatically match standards to EAC tariff lines" },
  { emoji: "3️⃣", title: "Generate Report", desc: "Create comprehensive mapping reports" },
  { emoji: "4️⃣", title: "Export & Share", desc: "Download results in multiple formats" },
] as const;

type TokenFormState = {
  name: string;
  email: string;
  phone: string;
  country: string;
  consent: boolean;
};

type TokenFormErrors = Partial<Record<keyof TokenFormState, string>>;

function isEmail(value: string) {
  const v = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = React.useState(false);
  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(Boolean(m.matches));
    onChange();
    m.addEventListener?.("change", onChange);
    return () => m.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

function useInView<T extends HTMLElement>(opts?: { rootMargin?: string; threshold?: number }) {
  const ref = React.useRef<T | null>(null);
  const [inView, setInView] = React.useState(false);
  const reduced = usePrefersReducedMotion();

  React.useEffect(() => {
    if (reduced) {
      setInView(true);
      return;
    }
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setInView(true);
      },
      { rootMargin: opts?.rootMargin ?? "0px 0px -10% 0px", threshold: opts?.threshold ?? 0.12 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [opts?.rootMargin, opts?.threshold, reduced]);

  return { ref, inView };
}

/** Same behaviour as the landing page token form; distinct field ids for use beside the hero copy. */
function InsightsTokenRequestForm({ idPrefix }: { idPrefix: string }) {
  const auth = useAuth();

  const [state, setState] = React.useState<TokenFormState>({
    name: "",
    email: "",
    phone: "",
    country: "",
    consent: false,
  });
  const [errors, setErrors] = React.useState<TokenFormErrors>({});
  const [submitted, setSubmitted] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [needsTokenNotice, setNeedsTokenNotice] = React.useState(false);

  const validate = React.useCallback((s: TokenFormState): TokenFormErrors => {
    const e: TokenFormErrors = {};
    if (s.name.trim().length < 2) e.name = "Please enter at least 2 characters.";
    if (!isEmail(s.email)) e.email = "Please enter a valid email address.";
    if (s.country.trim().length < 2) e.country = "Please enter your country.";
    if (!s.consent) e.consent = "Consent is required to request access.";
    return e;
  }, []);

  const canSubmit = React.useMemo(() => {
    const e = validate(state);
    return Object.keys(e).length === 0 && !auth.loading;
  }, [auth.loading, state, validate]);

  const onChange = <K extends keyof TokenFormState>(key: K, value: TokenFormState[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
    setSubmitted(false);
    setServerError(null);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    const nextErrors = validate(state);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    try {
      await auth.requestToken(state.name.trim(), state.email.trim(), state.country.trim());
      setSubmitted(true);
    } catch (err) {
      setSubmitted(false);
      setServerError(err instanceof Error ? err.message : "Failed to submit token request.");
    }
  };

  const { ref, inView } = useInView<HTMLDivElement>({ rootMargin: "0px 0px -8% 0px" });

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromHash = () => {
      setNeedsTokenNotice(window.location.hash === "#request");
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  return (
    <div
      ref={ref}
      className={cn(
        "rounded-3xl border bg-white p-6 sm:p-7 shadow-sm",
        needsTokenNotice ? "border-red-400 ring-2 ring-red-100" : "border-gray-200",
        "transition-all duration-700 ease-out",
        inView ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3",
      )}
      aria-label="Token request form"
    >
      {needsTokenNotice ? (
        <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          <div className="text-xs font-semibold uppercase tracking-wide text-red-700">Access required</div>
          <div className="mt-1">No valid token found. Please request one to continue to the dashboard.</div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-xs font-semibold tracking-wide text-gray-500">Request access</div>
          <h3 className="mt-2 text-lg font-semibold text-gray-900">Get a secure session token</h3>
          <p className="mt-1 text-sm text-gray-600">
            Submit the form with a valid email address. When email delivery is enabled on the server, we send a one-time{" "}
            <span className="font-medium text-gray-800">magic link</span> to that inbox. Opening the link in your browser
            establishes your session so you can search standards and build reports. The link is valid for{" "}
            <span className="font-medium text-gray-800">72 hours</span> from issuance.
          </p>
        </div>
        <div className="text-[11px] text-gray-500">Protected access • Session refresh</div>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50/80 px-4 py-3 text-sm text-gray-700">
        <div className="text-xs font-semibold uppercase tracking-wide text-gray-600">After you request access</div>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed">
          <li>Watch your inbox (and spam or junk folders) for an email from this portal.</li>
          <li>
            Use the magic link <span className="font-medium text-gray-900">once</span> — it confirms your device and starts
            the session.
          </li>
          <li>If nothing arrives within a few minutes, wait briefly, then submit again with the same details.</li>
          <li>Do not forward the link; treat it like a password reset link.</li>
        </ul>
      </div>

      {serverError ? (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          <div className="text-xs font-semibold uppercase tracking-wide text-red-700">Error</div>
          <div className="mt-1">{serverError}</div>
        </div>
      ) : null}

      {submitted ? (
        <div
          className={cn(
            "mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800",
            "transition-all duration-300 ease-out",
          )}
          role="status"
          aria-live="polite"
        >
          <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Success</div>
          <div className="mt-1">
            Request submitted. If outbound email is configured on the server, you should receive a magic link shortly. Open
            it from the same device you plan to use for browsing; the session stays active for up to 72 hours from that link.
          </div>
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="mt-4 space-y-4" aria-label="Request token">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-gray-700" htmlFor={`${idPrefix}token-name`}>
              Name <span className="text-gray-500">*</span>
            </label>
            <input
              id={`${idPrefix}token-name`}
              value={state.name}
              onChange={(e) => onChange("name", e.target.value)}
              className={cn(
                "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
                "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
              )}
              placeholder="Your name"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? `${idPrefix}token-name-error` : undefined}
              minLength={2}
              required
            />
            {errors.name ? (
              <div id={`${idPrefix}token-name-error`} className="mt-1 text-xs text-red-600">
                {errors.name}
              </div>
            ) : null}
          </div>

          <div>
            <label className="text-xs font-semibold text-gray-700" htmlFor={`${idPrefix}token-email`}>
              Email <span className="text-gray-500">*</span>
            </label>
            <input
              id={`${idPrefix}token-email`}
              value={state.email}
              onChange={(e) => onChange("email", e.target.value)}
              className={cn(
                "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
                "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
              )}
              placeholder="name@company.com"
              inputMode="email"
              autoComplete="email"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? `${idPrefix}token-email-error` : undefined}
              required
            />
            {errors.email ? (
              <div id={`${idPrefix}token-email-error`} className="mt-1 text-xs text-red-600">
                {errors.email}
              </div>
            ) : null}
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-gray-700" htmlFor={`${idPrefix}token-phone`}>
            Phone <span className="text-gray-400">(optional)</span>
          </label>
          <input
            id={`${idPrefix}token-phone`}
            value={state.phone}
            onChange={(e) => onChange("phone", e.target.value)}
            className={cn(
              "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
              "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
            )}
            placeholder="+213 …"
            inputMode="tel"
            autoComplete="tel"
          />
        </div>

        <div>
          <label className="text-xs font-semibold text-gray-700" htmlFor={`${idPrefix}token-country`}>
            Country <span className="text-gray-500">*</span>
          </label>
          <input
            id={`${idPrefix}token-country`}
            value={state.country}
            onChange={(e) => onChange("country", e.target.value)}
            className={cn(
              "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
              "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
            )}
            placeholder="e.g., Algeria"
            autoComplete="country-name"
            aria-invalid={Boolean(errors.country)}
            aria-describedby={errors.country ? `${idPrefix}token-country-error` : undefined}
            required
          />
          {errors.country ? (
            <div id={`${idPrefix}token-country-error`} className="mt-1 text-xs text-red-600">
              {errors.country}
            </div>
          ) : null}
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3">
          <input
            type="checkbox"
            checked={state.consent}
            onChange={(e) => onChange("consent", e.target.checked)}
            className="mt-1 h-5 w-5 accent-slate-600"
            aria-invalid={Boolean(errors.consent)}
            aria-describedby={errors.consent ? `${idPrefix}token-consent-error` : undefined}
          />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-gray-800">
              I consent to the processing of my information for access provisioning.
              <span className="text-gray-500"> *</span>
            </div>
            <div className="mt-1 text-xs text-gray-500">We use your details only to issue and manage secure access tokens.</div>
            {errors.consent ? (
              <div id={`${idPrefix}token-consent-error`} className="mt-1 text-xs text-red-600">
                {errors.consent}
              </div>
            ) : null}
          </div>
        </label>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-gray-500">By continuing you agree to receive a one-time access email.</div>
          <button
            type="submit"
            disabled={!canSubmit}
            className={cn(
              "inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold",
              canSubmit
                ? "bg-slate-700 border border-slate-600 text-white"
                : "border border-gray-200 bg-gray-100 text-gray-500",
              "hover:bg-slate-600 hover:border-slate-500",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              "disabled:opacity-50 disabled:cursor-not-allowed",
              "transition-all duration-200 ease-out",
            )}
            aria-label="Submit token request"
          >
            {auth.loading ? (
              <>
                <span
                  className="h-4 w-4 animate-spin rounded-full border-2 border-gray-200 border-t-slate-600"
                  aria-hidden
                />
                Submitting…
              </>
            ) : (
              "Request token"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

function ProductHsByCommitteeChart({ data }: { data: PublicAnalyticsResponse }) {
  const byStatus = data.mappings.productStandards.byTechnicalCommitteeByStatusAndCategory ?? EMPTY_PRODUCT_BY_STATUS;
  const hasByStatusData = !!data.mappings.productStandards.byTechnicalCommitteeByStatusAndCategory;
  const [expandedScope, setExpandedScope] = React.useState<"tc" | "thc" | null>(null);
  const [focusedCommittee, setFocusedCommittee] = React.useState<{ scope: "tc" | "thc"; row: MasterChartRow } | null>(null);
  const [activeTab, setActiveTab] = React.useState<"tc" | "thc">("tc");
  const [searchTerm, setSearchTerm] = React.useState("");
  const [highlightedRowKey, setHighlightedRowKey] = React.useState<string | null>(null);

  function tcRowsForStatus(rows: PublicAnalyticsProductStandardsByTcCategory[]) {
    return rows
      .filter((r) => r.category === "Products_Goods")
      .map((r) => ({
        key: r.code,
        label: r.code,
        fullName: r.name,
        thcCode: r.thcCode,
        thcName: r.thcName,
        withHs: r.withHs,
        withoutHs: r.withoutHs,
        total: r.total,
      }))
      .sort((a, b) => b.total - a.total);
  }

  const approvedTcRowsRaw = React.useMemo(() => tcRowsForStatus(byStatus.approvedPublished), [byStatus.approvedPublished]);
  const underDevTcRowsRaw = React.useMemo(() => tcRowsForStatus(byStatus.underDevelopment), [byStatus.underDevelopment]);

  const committeeMatrices = data.committees.committeeMatrices;
  const matrixApprovedTc = React.useMemo(
    () => committeeMatrices?.approvedPublished.byTc ?? EMPTY_MATRIX_TC_ROWS,
    [committeeMatrices],
  );
  const matrixUnderDevTc = React.useMemo(
    () => committeeMatrices?.underDevelopment.byTc ?? EMPTY_MATRIX_TC_ROWS,
    [committeeMatrices],
  );
  const matrixApprovedThc = React.useMemo(
    () => committeeMatrices?.approvedPublished.byThc ?? EMPTY_MATRIX_THC_ROWS,
    [committeeMatrices],
  );
  const matrixUnderDevThc = React.useMemo(
    () => committeeMatrices?.underDevelopment.byThc ?? EMPTY_MATRIX_THC_ROWS,
    [committeeMatrices],
  );

  type MasterChartRow = {
    key: string;
    label: string;
    fullName: string;
    approvedWithHs: number;
    approvedWithoutHs: number;
    approvedWithoutAnything: number;
    underDevWithHs: number;
    underDevWithoutHs: number;
    underDevWithoutAnything: number;
    totalProduct: number;
  };

  function buildTcMasterRows(): MasterChartRow[] {
    const approvedMap = new Map(approvedTcRowsRaw.map((r) => [r.key, r]));
    const underDevMap = new Map(underDevTcRowsRaw.map((r) => [r.key, r]));
    const matrixApprovedMap = new Map(
      matrixApprovedTc.map((r) => [r.code, Math.max(0, r.byCategory.Products_Goods ?? 0)]),
    );
    const matrixUnderDevMap = new Map(
      matrixUnderDevTc.map((r) => [r.code, Math.max(0, r.byCategory.Products_Goods ?? 0)]),
    );
    const knownCodes = new Set<string>([
      ...approvedMap.keys(),
      ...underDevMap.keys(),
      ...matrixApprovedMap.keys(),
      ...matrixUnderDevMap.keys(),
    ]);
    return Array.from(knownCodes)
      .map((code) => {
        const approved = approvedMap.get(code);
        const underDev = underDevMap.get(code);
        const approvedProductsTotal = matrixApprovedMap.get(code) ?? approved?.total ?? 0;
        const underDevProductsTotal = matrixUnderDevMap.get(code) ?? underDev?.total ?? 0;
        const approvedWithHs = approved?.withHs ?? 0;
        const approvedWithoutHs = approved?.withoutHs ?? 0;
        const underDevWithHs = underDev?.withHs ?? 0;
        const underDevWithoutHs = underDev?.withoutHs ?? 0;
        return {
          key: code,
          label: code,
          fullName: approved?.fullName ?? underDev?.fullName ?? code,
          approvedWithHs,
          approvedWithoutHs,
          approvedWithoutAnything: Math.max(0, approvedProductsTotal - approvedWithHs - approvedWithoutHs),
          underDevWithHs,
          underDevWithoutHs,
          underDevWithoutAnything: Math.max(0, underDevProductsTotal - underDevWithHs - underDevWithoutHs),
          totalProduct: approvedProductsTotal + underDevProductsTotal,
        };
      })
      .sort((a, b) => b.totalProduct - a.totalProduct);
  }

  function buildThcMasterRows(): MasterChartRow[] {
    const approvedAgg = new Map<string, { code: string; name: string; withHs: number; withoutHs: number; total: number }>();
    for (const row of approvedTcRowsRaw) {
      const key = row.thcCode || row.thcName || "UNASSIGNED";
      const current = approvedAgg.get(key) ?? {
        code: row.thcCode || "UNASSIGNED",
        name: row.thcName || "Unassigned",
        withHs: 0,
        withoutHs: 0,
        total: 0,
      };
      current.withHs += row.withHs;
      current.withoutHs += row.withoutHs;
      current.total += row.total;
      approvedAgg.set(key, current);
    }

    const underDevAgg = new Map<string, { code: string; name: string; withHs: number; withoutHs: number; total: number }>();
    for (const row of underDevTcRowsRaw) {
      const key = row.thcCode || row.thcName || "UNASSIGNED";
      const current = underDevAgg.get(key) ?? {
        code: row.thcCode || "UNASSIGNED",
        name: row.thcName || "Unassigned",
        withHs: 0,
        withoutHs: 0,
        total: 0,
      };
      current.withHs += row.withHs;
      current.withoutHs += row.withoutHs;
      current.total += row.total;
      underDevAgg.set(key, current);
    }

    const matrixApprovedMap = new Map(
      matrixApprovedThc.map((r) => [r.code, { code: r.code, name: r.name, productTotal: Math.max(0, r.byCategory.Products_Goods ?? 0) }]),
    );
    const matrixUnderDevMap = new Map(
      matrixUnderDevThc.map((r) => [r.code, { code: r.code, name: r.name, productTotal: Math.max(0, r.byCategory.Products_Goods ?? 0) }]),
    );

    const knownKeys = new Set<string>([
      ...approvedAgg.keys(),
      ...underDevAgg.keys(),
      ...matrixApprovedMap.keys(),
      ...matrixUnderDevMap.keys(),
    ]);

    return Array.from(knownKeys)
      .map((key) => {
        const approved = approvedAgg.get(key);
        const underDev = underDevAgg.get(key);
        const matrixApproved = matrixApprovedMap.get(key);
        const matrixUnderDev = matrixUnderDevMap.get(key);
        const approvedProductsTotal = matrixApproved?.productTotal ?? approved?.total ?? 0;
        const underDevProductsTotal = matrixUnderDev?.productTotal ?? underDev?.total ?? 0;
        const approvedWithHs = approved?.withHs ?? 0;
        const approvedWithoutHs = approved?.withoutHs ?? 0;
        const underDevWithHs = underDev?.withHs ?? 0;
        const underDevWithoutHs = underDev?.withoutHs ?? 0;
        return {
          key: approved?.code ?? underDev?.code ?? matrixApproved?.code ?? matrixUnderDev?.code ?? key,
          label: approved?.code ?? underDev?.code ?? matrixApproved?.code ?? matrixUnderDev?.code ?? key,
          fullName: approved?.name ?? underDev?.name ?? matrixApproved?.name ?? matrixUnderDev?.name ?? key,
          approvedWithHs,
          approvedWithoutHs,
          approvedWithoutAnything: Math.max(0, approvedProductsTotal - approvedWithHs - approvedWithoutHs),
          underDevWithHs,
          underDevWithoutHs,
          underDevWithoutAnything: Math.max(0, underDevProductsTotal - underDevWithHs - underDevWithoutHs),
          totalProduct: approvedProductsTotal + underDevProductsTotal,
        };
      })
      .sort((a, b) => b.totalProduct - a.totalProduct);
  }

  const tcMasterRows = buildTcMasterRows();
  const thcMasterRows = buildThcMasterRows();
  const tcPreviewRows = tcMasterRows.slice(0, 10);
  const thcPreviewRows = thcMasterRows.slice(0, 10);

  const tcCategoryByStatus = React.useMemo(() => {
    const approved = new Map(matrixApprovedTc.map((r) => [r.code, r.byCategory]));
    const underDevelopment = new Map(matrixUnderDevTc.map((r) => [r.code, r.byCategory]));
    return { approved, underDevelopment };
  }, [matrixApprovedTc, matrixUnderDevTc]);

  const thcCategoryByStatus = React.useMemo(() => {
    const approved = new Map(matrixApprovedThc.map((r) => [r.code, r.byCategory]));
    const underDevelopment = new Map(matrixUnderDevThc.map((r) => [r.code, r.byCategory]));
    return { approved, underDevelopment };
  }, [matrixApprovedThc, matrixUnderDevThc]);

  const allThcRows = React.useMemo(() => {
    const byCode = new Map(thcMasterRows.map((r) => [r.key, r]));
    for (const thc of data.committees.thcs ?? []) {
      const key = thc.code || thc.name || thc.id;
      if (byCode.has(key)) continue;
      byCode.set(key, {
        key,
        label: thc.code || key,
        fullName: thc.name || key,
        approvedWithHs: 0,
        approvedWithoutHs: 0,
        approvedWithoutAnything: 0,
        underDevWithHs: 0,
        underDevWithoutHs: 0,
        underDevWithoutAnything: 0,
        totalProduct: 0,
      });
    }
    return Array.from(byCode.values()).sort((a, b) => (b.totalProduct - a.totalProduct) || a.label.localeCompare(b.label));
  }, [data.committees.thcs, thcMasterRows]);

  const allTcRows = React.useMemo(() => {
    const byCode = new Map(tcMasterRows.map((r) => [r.key, r]));
    const seedCodes = new Set<string>([
      ...matrixApprovedTc.map((r) => r.code),
      ...matrixUnderDevTc.map((r) => r.code),
      ...approvedTcRowsRaw.map((r) => r.key),
      ...underDevTcRowsRaw.map((r) => r.key),
      ...(data.committees.tcTop ?? []).map((r) => r.code),
    ]);
    for (const code of seedCodes) {
      if (byCode.has(code)) continue;
      byCode.set(code, {
        key: code,
        label: code,
        fullName: code,
        approvedWithHs: 0,
        approvedWithoutHs: 0,
        approvedWithoutAnything: 0,
        underDevWithHs: 0,
        underDevWithoutHs: 0,
        underDevWithoutAnything: 0,
        totalProduct: 0,
      });
    }
    return Array.from(byCode.values()).sort((a, b) => (b.totalProduct - a.totalProduct) || a.label.localeCompare(b.label));
  }, [approvedTcRowsRaw, data.committees.tcTop, matrixApprovedTc, matrixUnderDevTc, tcMasterRows, underDevTcRowsRaw]);

  const focusedCategoryRows = React.useMemo(() => {
    if (!focusedCommittee) return [] as Array<{ status: string } & Record<StandardCategory, number>>;
    const categorySource = focusedCommittee.scope === "tc" ? tcCategoryByStatus : thcCategoryByStatus;
    const approved = categorySource.approved.get(focusedCommittee.row.label) ?? EMPTY_CATEGORY_COUNTS;
    const underDevelopment = categorySource.underDevelopment.get(focusedCommittee.row.label) ?? EMPTY_CATEGORY_COUNTS;
    return [
      {
        status: "Approved / published",
        Products_Goods: approved.Products_Goods ?? 0,
        Services: approved.Services ?? 0,
        Tests_Analysis_Sampling: approved.Tests_Analysis_Sampling ?? 0,
        Codes_Glossaries_Units: approved.Codes_Glossaries_Units ?? 0,
      },
      {
        status: "Under development",
        Products_Goods: underDevelopment.Products_Goods ?? 0,
        Services: underDevelopment.Services ?? 0,
        Tests_Analysis_Sampling: underDevelopment.Tests_Analysis_Sampling ?? 0,
        Codes_Glossaries_Units: underDevelopment.Codes_Glossaries_Units ?? 0,
      },
    ];
  }, [focusedCommittee, tcCategoryByStatus, thcCategoryByStatus]);

  const focusedSummaryByCategory = React.useMemo(() => {
    const approved = focusedCategoryRows.find((row) => row.status === "Approved / published");
    const underDevelopment = focusedCategoryRows.find((row) => row.status === "Under development");
    return {
      approved: {
        Products_Goods: approved?.Products_Goods ?? 0,
        Services: approved?.Services ?? 0,
        Tests_Analysis_Sampling: approved?.Tests_Analysis_Sampling ?? 0,
        Codes_Glossaries_Units: approved?.Codes_Glossaries_Units ?? 0,
      },
      underDevelopment: {
        Products_Goods: underDevelopment?.Products_Goods ?? 0,
        Services: underDevelopment?.Services ?? 0,
        Tests_Analysis_Sampling: underDevelopment?.Tests_Analysis_Sampling ?? 0,
        Codes_Glossaries_Units: underDevelopment?.Codes_Glossaries_Units ?? 0,
      },
    };
  }, [focusedCategoryRows]);

  if (!hasByStatusData) {
    return (
      <div className="space-y-3">
        <h2 className="text-xl font-semibold text-gray-900">Product standards with/without HS code by Technical Committee</h2>
        <div className="rounded-2xl border border-amber-100 bg-amber-50/50 px-4 py-3 text-sm text-amber-900">
          Per-status and per-category committee HS breakdown is not available (update the API or refresh after deploy).
        </div>
      </div>
    );
  }

  function ChartBlock({
    title,
    rows,
    scope,
    containerClass,
    onViewMore,
  }: {
    title: string;
    rows: MasterChartRow[];
    scope: "tc" | "thc";
    containerClass?: string;
    onViewMore?: () => void;
  }) {
    const filteredRows = React.useMemo(() => {
      if (!searchTerm.trim()) return rows;
      const term = searchTerm.toLowerCase();
      return rows.filter(
        (r) =>
          r.label.toLowerCase().includes(term) ||
          r.fullName.toLowerCase().includes(term)
      );
    }, [rows, searchTerm]);

    if (rows.length === 0) {
      return (
        <div className={cn("rounded-2xl border border-gray-200 bg-white p-4 shadow-sm", containerClass)}>
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-700">{title}</div>
          <div className="mt-2 text-sm text-gray-600">No rows available for this status.</div>
        </div>
      );
    }

    const displayRows = filteredRows.length > 0 ? filteredRows : rows;
    const h = Math.min(820, Math.max(380, 70 + displayRows.length * 34));

    return (
      <div className={cn("rounded-2xl border border-gray-200 bg-white p-4 shadow-sm", containerClass)}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-700">{title}</div>
            <div className="mt-1 text-[11px] text-gray-500">Click any bar or committee name for detailed breakdown. Hover for quick stats.</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800"><span className="h-1.5 w-1.5 rounded-full bg-emerald-600" /> With HS</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-red-700"><span className="h-1.5 w-1.5 rounded-full bg-red-600" /> Without HS</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-0.5 text-slate-700">Other categories</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative w-48">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search committees..."
                className="w-full rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs placeholder:text-gray-400 focus:border-teal-500 focus:ring-1 focus:ring-teal-200"
              />
              {searchTerm && (
                <button onClick={() => setSearchTerm("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">✕</button>
              )}
            </div>
            {onViewMore ? (
              <button
                type="button"
                onClick={onViewMore}
                className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 active:bg-gray-100"
              >
                View full list
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-3 h-[var(--h)] w-full min-w-0" style={{ ["--h" as string]: `${h}px` }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              layout="vertical"
              data={displayRows}
              margin={{ top: 6, right: 12, left: 0, bottom: 4 }}
              barGap={4}
              onClick={(state) => {
                const row = (state?.activePayload?.[0]?.payload as MasterChartRow | undefined) ?? null;
                if (row) {
                  setFocusedCommittee({ scope, row });
                  setHighlightedRowKey(row.key);
                  setTimeout(() => setHighlightedRowKey(null), 1200);
                }
              }}
            >
              <CartesianGrid strokeDasharray="2 2" horizontal className="stroke-gray-200" />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
              <YAxis 
                type="category" 
                dataKey="label" 
                width={230} 
                tick={{ fontSize: 10, fill: "#374151" }} 
                tickLine={{ stroke: "#e5e7eb" }}
              />
              <Tooltip content={<CustomBarTooltip />} />
              <Legend 
                wrapperStyle={{ fontSize: "10px", paddingTop: "8px" }} 
                iconType="square"
                iconSize={10}
              />
              <Bar 
                dataKey="approvedWithHs" 
                name="Approved • With HS" 
                fill="#0f766e" 
                radius={[0, 5, 5, 0]} 
                maxBarSize={20}
                onMouseEnter={() => {}} // hover feedback via cursor
              />
              <Bar dataKey="approvedWithoutHs" name="Approved • No HS" fill="#ef4444" radius={[0, 5, 5, 0]} maxBarSize={13} />
              <Bar dataKey="approvedWithoutAnything" name="Approved • Other cats" fill="#94a3b8" radius={[0, 5, 5, 0]} maxBarSize={13} />
              <Bar dataKey="underDevWithHs" name="Dev • With HS" fill="#1d4ed8" radius={[0, 5, 5, 0]} maxBarSize={13} />
              <Bar dataKey="underDevWithoutHs" name="Dev • No HS" fill="#60a5fa" radius={[0, 5, 5, 0]} maxBarSize={13} />
              <Bar dataKey="underDevWithoutAnything" name="Dev • Other cats" fill="#64748b" radius={[0, 5, 5, 0]} maxBarSize={13} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-3 border-t border-gray-100 pt-2">
          <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-gray-500">
            <span>Quick jump to committee</span>
            <span className="font-mono text-[9px] text-gray-400">{displayRows.length} shown</span>
          </div>
          <div className="flex max-h-[160px] flex-wrap gap-x-2 gap-y-1 overflow-y-auto pr-1 text-[10px]">
            {(scope === "tc" ? allTcRows : allThcRows)
              .filter((r) => !searchTerm || r.label.toLowerCase().includes(searchTerm.toLowerCase()) || r.fullName.toLowerCase().includes(searchTerm.toLowerCase()))
              .map((row) => (
                <button
                  key={`${scope}-${row.key}`}
                  type="button"
                  onClick={() => {
                    setFocusedCommittee({ scope, row });
                    setHighlightedRowKey(row.key);
                  }}
                  className={cn(
                    "rounded-lg px-2.5 py-0.5 font-mono transition-all hover:bg-teal-50 hover:text-teal-700",
                    highlightedRowKey === row.key ? "bg-teal-100 text-teal-800 ring-1 ring-teal-400" : "text-teal-600 hover:underline"
                  )}
                  title={`${row.label} — ${row.fullName}`}
                >
                  {row.label}
                </button>
              ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h2 className="text-xl font-semibold text-gray-900">Product standards HS mapping by Committee</h2>
          <p className="mt-1 max-w-2xl text-sm text-gray-600">
            See exactly which Technical Committees and Sectors have the most product standards mapped to HS codes. 
            <span className="font-medium text-teal-700"> Click any bar or name</span> for a focused deep-dive.
          </p>
        </div>
        <div className="hidden items-center gap-1 rounded-2xl border border-gray-200 bg-white p-1 text-xs font-semibold shadow-sm xl:flex">
          <button
            onClick={() => setActiveTab("tc")}
            className={cn(
              "rounded-xl px-4 py-1.5 transition-all",
              activeTab === "tc" ? "bg-teal-700 text-white shadow" : "text-gray-600 hover:bg-gray-50"
            )}
          >
            Technical Committees (TC)
          </button>
          <button
            onClick={() => setActiveTab("thc")}
            className={cn(
              "rounded-xl px-4 py-1.5 transition-all",
              activeTab === "thc" ? "bg-amber-600 text-white shadow" : "text-gray-600 hover:bg-gray-50"
            )}
          >
            Sectors (THC / SHS)
          </button>
        </div>
      </div>

      {/* Mobile tab switcher */}
      <div className="flex xl:hidden rounded-2xl border border-gray-200 bg-white p-1 text-sm font-semibold">
        <button
          onClick={() => setActiveTab("tc")}
          className={cn("flex-1 rounded-xl py-2", activeTab === "tc" ? "bg-teal-700 text-white" : "text-gray-600")}
        >
          TC View
        </button>
        <button
          onClick={() => setActiveTab("thc")}
          className={cn("flex-1 rounded-xl py-2", activeTab === "thc" ? "bg-amber-600 text-white" : "text-gray-600")}
        >
          THC / SHS View
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {activeTab === "tc" ? (
          <ChartBlock
            title="ARSO Technical Committees (TC)"
            rows={tcPreviewRows}
            scope="tc"
            onViewMore={() => setExpandedScope("tc")}
          />
        ) : (
          <ChartBlock
            title="Standards Harmonization Sectors (THC / SHS)"
            scope="thc"
            containerClass="border-amber-200 bg-amber-50/20"
            rows={thcPreviewRows}
            onViewMore={() => setExpandedScope("thc")}
          />
        )}
      </div>

      <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50/60 px-4 py-3 text-xs text-gray-600">
        <strong>Tip:</strong> Use the search box in each panel to quickly find a specific committee. 
        The focused view (after clicking) shows HS coverage % and full category breakdown.
      </div>
      {expandedScope ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setExpandedScope(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="max-h-[90vh] w-[98%] max-w-[98%] xl:w-[95%] xl:max-w-[1480px] overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-xl"
          >
            <div className="border-b border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <div className="text-sm font-semibold text-gray-900">
                {expandedScope === "tc"
                  ? "ARSO Technical Committees (TC) — Product standards HS master view"
                  : "Standards Harmonization Sectors (THC) — Product standards HS master view"}
              </div>
              <div className="mt-1 text-xs text-gray-500">Use this full view when you need to read all rows more clearly.</div>
            </div>
            <div className="max-h-[85vh] overflow-y-auto px-4 py-3 sm:px-5">
              <div 
                className="w-full min-h-[420px]" 
                style={{ 
                  height: Math.min(920, Math.max(520, 52 + (expandedScope === "tc" ? tcMasterRows.length : thcMasterRows.length) * 28)) + "px" 
                }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    layout="vertical"
                    data={expandedScope === "tc" ? tcMasterRows : thcMasterRows}
                    margin={{ top: 8, right: 24, left: 8, bottom: 8 }}
                    barGap={4}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal className="stroke-gray-200" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
                    <YAxis type="category" dataKey="label" width={260} tick={{ fontSize: 10 }} />
                    <Tooltip content={<CustomBarTooltip />} />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar
                      dataKey="approvedWithHs"
                      name="Approved - With HS code"
                      fill="#0f766e"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={18}
                    />
                    <Bar
                      dataKey="approvedWithoutHs"
                      name="Approved - Without HS code"
                      fill="#ef4444"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={18}
                    />
                    <Bar
                      dataKey="approvedWithoutAnything"
                      name="Approved (Services, Tests / analysis / sampling, Codes / glossaries / units)"
                      fill="#94a3b8"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={18}
                    />
                    <Bar
                      dataKey="underDevWithHs"
                      name="Under development - With HS code"
                      fill="#1d4ed8"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={18}
                    />
                    <Bar
                      dataKey="underDevWithoutHs"
                      name="Under development - Without HS code"
                      fill="#60a5fa"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={18}
                    />
                    <Bar
                      dataKey="underDevWithoutAnything"
                      name="Under development (Services, Tests / analysis / sampling, Codes / glossaries / units)"
                      fill="#64748b"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={18}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="flex items-center justify-end border-t border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={() => setExpandedScope(null)}
                className="rounded-2xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {focusedCommittee ? (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 p-4 sm:items-center"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setFocusedCommittee(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="max-h-[90vh] w-[96%] max-w-[96%] xl:w-[92%] xl:max-w-[1200px] overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl"
          >
            <div className="border-b border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <div className="text-sm font-semibold text-gray-900">
                {focusedCommittee.scope === "tc" ? "TC" : "THC"} {focusedCommittee.row.label} - {focusedCommittee.row.fullName}
              </div>
              <div className="mt-1 text-xs text-gray-600">Focused committee view for easier readability.</div>
            </div>
            <div className="max-h-[78vh] overflow-y-auto px-4 py-3 sm:px-5">
              <div className="mb-3 grid grid-cols-1 gap-2 text-xs text-gray-700 sm:grid-cols-3">
                <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                  <div className="font-semibold text-gray-900">Approved / published</div>
                  <div className="mt-1 tabular-nums">
                    {focusedCommittee.row.approvedWithHs + focusedCommittee.row.approvedWithoutHs + focusedCommittee.row.approvedWithoutAnything}
                  </div>
                </div>
                <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                  <div className="font-semibold text-gray-900">Under development</div>
                  <div className="mt-1 tabular-nums">
                    {focusedCommittee.row.underDevWithHs +
                      focusedCommittee.row.underDevWithoutHs +
                      focusedCommittee.row.underDevWithoutAnything}
                  </div>
                </div>
                <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                  <div className="font-semibold text-gray-900">Total product standards</div>
                  <div className="mt-1 tabular-nums">{focusedCommittee.row.totalProduct}</div>
                </div>
              </div>
              <div className="mb-3 overflow-x-auto rounded-xl border border-gray-200">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-gray-50 text-[10px] font-semibold uppercase tracking-wide text-gray-600">
                    <tr>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2 text-right">Approved / published</th>
                      <th className="px-3 py-2 text-right">Under development</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-gray-100 bg-white">
                      <td className="px-3 py-2 text-gray-700">Products / goods</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{focusedSummaryByCategory.approved.Products_Goods}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{focusedSummaryByCategory.underDevelopment.Products_Goods}</td>
                    </tr>
                    <tr className="border-t border-gray-100 bg-gray-50/50">
                      <td className="px-3 py-2 text-gray-700">Services</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{focusedSummaryByCategory.approved.Services}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{focusedSummaryByCategory.underDevelopment.Services}</td>
                    </tr>
                    <tr className="border-t border-gray-100 bg-white">
                      <td className="px-3 py-2 text-gray-700">Tests / analysis / sampling</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">
                        {focusedSummaryByCategory.approved.Tests_Analysis_Sampling}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">
                        {focusedSummaryByCategory.underDevelopment.Tests_Analysis_Sampling}
                      </td>
                    </tr>
                    <tr className="border-t border-gray-100 bg-gray-50/50">
                      <td className="px-3 py-2 text-gray-700">Codes / glossaries / units</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">{focusedSummaryByCategory.approved.Codes_Glossaries_Units}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">
                        {focusedSummaryByCategory.underDevelopment.Codes_Glossaries_Units}
                      </td>
                    </tr>
                    <tr className="border-t border-gray-200 bg-teal-50/40 font-semibold">
                      <td className="px-3 py-2 text-gray-900">Total</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">
                        {focusedSummaryByCategory.approved.Products_Goods +
                          focusedSummaryByCategory.approved.Services +
                          focusedSummaryByCategory.approved.Tests_Analysis_Sampling +
                          focusedSummaryByCategory.approved.Codes_Glossaries_Units}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900">
                        {focusedSummaryByCategory.underDevelopment.Products_Goods +
                          focusedSummaryByCategory.underDevelopment.Services +
                          focusedSummaryByCategory.underDevelopment.Tests_Analysis_Sampling +
                          focusedSummaryByCategory.underDevelopment.Codes_Glossaries_Units}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="h-[42vh] min-h-[320px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={[
                      {
                        row: "Approved / published",
                        withHs: focusedCommittee.row.approvedWithHs,
                        withoutHs: focusedCommittee.row.approvedWithoutHs,
                        unclassified: focusedCommittee.row.approvedWithoutAnything,
                      },
                      {
                        row: "Under development",
                        withHs: focusedCommittee.row.underDevWithHs,
                        withoutHs: focusedCommittee.row.underDevWithoutHs,
                        unclassified: focusedCommittee.row.underDevWithoutAnything,
                      },
                    ]}
                    margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
                    barCategoryGap={28}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-gray-200" />
                    <XAxis type="category" dataKey="row" tick={{ fontSize: 12 }} />
                    <YAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip content={<CustomBarTooltip />} />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    <Bar dataKey="withHs" name="With HS code" fill="#0f766e" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="withoutHs" name="Without HS code" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    <Bar
                      dataKey="unclassified"
                      name="Services / Tests / Codes categories"
                      fill="#94a3b8"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-4 h-[32vh] min-h-[240px] w-full rounded-xl border border-gray-100 bg-gray-50/40 p-2">
                <div className="mb-1 flex items-center justify-between text-xs font-semibold text-gray-700">
                  <span>All categories by status (including zeros)</span>
                  <span className="text-[10px] text-gray-500">Hover for %</span>
                </div>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={focusedCategoryRows} margin={{ top: 8, right: 16, left: 4, bottom: 8 }} barCategoryGap={24}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-gray-200" />
                    <XAxis type="category" dataKey="status" tick={{ fontSize: 11 }} />
                    <YAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip content={<CustomBarTooltip />} />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    <Bar dataKey="Products_Goods" name="Products / goods" fill="#0f766e" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Services" name="Services" fill="#2563eb" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Tests_Analysis_Sampling" name="Tests / analysis / sampling" fill="#7c3aed" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Codes_Glossaries_Units" name="Codes / glossaries / units" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="flex items-center justify-end border-t border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={() => setFocusedCommittee(null)}
                className="rounded-2xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MatrixTableThc({
  rows,
  totalColumnLabel,
}: {
  rows: PublicAnalyticsMatrixThcRow[];
  totalColumnLabel: string;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200">
      <table className="w-full min-w-[640px] text-left text-xs">
        <thead className="sticky top-0 z-[1] bg-gray-50 text-[10px] font-semibold uppercase tracking-wide text-gray-600">
          <tr>
            <th className="whitespace-nowrap px-3 py-2">Standards Harmonization Sector (SHS)</th>
            <th className="px-2 py-2 text-right tabular-nums">{totalColumnLabel}</th>
            {CATEGORY_ORDER.map((cat) => (
              <th key={cat} className="max-w-[120px] px-2 py-2 text-right">
                {categoryLabel(cat)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id} className={cn("border-t border-gray-100", i % 2 === 0 ? "bg-white" : "bg-gray-50/50")}>
              <td className="px-3 py-2">
                <div className="font-mono text-[11px] font-semibold text-gray-900">{row.code}</div>
                <div className="text-[11px] text-gray-600">{row.name}</div>
               </td>
              <td className="px-2 py-2 text-right font-semibold tabular-nums text-gray-900">{row.total}</td>
              {CATEGORY_ORDER.map((cat) => (
                <td key={cat} className="px-2 py-2 text-right tabular-nums text-gray-800">
                  {row.byCategory[cat]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MatrixTableTc({
  rows,
  totalColumnLabel,
}: {
  rows: PublicAnalyticsMatrixTcRow[];
  totalColumnLabel: string;
}) {
  return (
    <div className="max-h-[min(70vh,520px)] overflow-auto rounded-xl border border-gray-200">
      <table className="w-full min-w-[720px] text-left text-xs">
        <thead className="sticky top-0 z-[1] bg-gray-50 text-[10px] font-semibold uppercase tracking-wide text-gray-600">
          <tr>
            <th className="whitespace-nowrap px-3 py-2">ARSO Technical Committee</th>
            <th className="px-2 py-2">Parent SHS</th>
            <th className="px-2 py-2 text-right tabular-nums">{totalColumnLabel}</th>
            {CATEGORY_ORDER.map((cat) => (
              <th key={cat} className="max-w-[120px] px-2 py-2 text-right">
                {categoryLabel(cat)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id} className={cn("border-t border-gray-100", i % 2 === 0 ? "bg-white" : "bg-gray-50/50")}>
              <td className="px-3 py-2">
                <div className="font-mono text-[11px] font-semibold text-gray-900">{row.code}</div>
                <div className="text-[11px] text-gray-600">{row.name}</div>
              </td>
              <td className="px-2 py-2 text-[11px] text-gray-700">
                <div>{row.thcName}</div>
                <div className="font-mono text-[10px] text-gray-500">{row.thcCode}</div>
              </td>
              <td className="px-2 py-2 text-right font-semibold tabular-nums text-gray-900">{row.total}</td>
              {CATEGORY_ORDER.map((cat) => (
                <td key={cat} className="px-2 py-2 text-right tabular-nums text-gray-800">
                  {row.byCategory[cat]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MatrixStackedBarsThc({ rows }: { rows: PublicAnalyticsMatrixThcRow[] }) {
  const data = rows
    .filter((r) => r.total > 0)
    .map((r) => ({
      label: r.code,
      fullName: r.name,
      ...CATEGORY_ORDER.reduce(
        (acc, cat) => {
          acc[cat] = r.byCategory[cat];
          return acc;
        },
        {} as Record<StandardCategory, number>,
      ),
    }));
  if (data.length === 0) return null;
  const h = Math.min(480, Math.max(160, 40 + data.length * 28));
  return (
    <div className="h-[var(--h)] w-full min-w-0" style={{ ["--h" as string]: `${h}px` }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart layout="vertical" data={data} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal className="stroke-gray-200" />
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
          <YAxis type="category" dataKey="label" width={88} tick={{ fontSize: 10 }} />
          <Tooltip
            {...chartTooltipProps}
            formatter={(value: number, name: string) => [value, name]}
            labelFormatter={(_label: unknown, payload: unknown) => {
              const row = (payload as readonly { payload?: { fullName?: string; label?: string } }[] | undefined)?.[0]
                ?.payload;
              return row?.label && row?.fullName ? `${row.label} — ${row.fullName}` : "";
            }}
          />
          {CATEGORY_ORDER.map((cat, i) => (
            <Bar
              key={cat}
              dataKey={cat}
              stackId="m"
              fill={CHART_COLORS[i % CHART_COLORS.length]}
              name={categoryLabel(cat)}
              radius={[0, 0, 0, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function MatrixStackedBarsTcTop({ rows }: { rows: PublicAnalyticsMatrixTcRow[] }) {
  const data = [...rows]
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 12)
    .map((r) => ({
      label: r.code,
      fullName: r.name,
      ...CATEGORY_ORDER.reduce(
        (acc, cat) => {
          acc[cat] = r.byCategory[cat];
          return acc;
        },
        {} as Record<StandardCategory, number>,
      ),
    }));
  if (data.length === 0) return null;
  const h = Math.min(400, Math.max(180, 36 + data.length * 30));
  return (
    <div>
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
        Top technical committees by total (stacked by category)
      </div>
      <div className="h-[var(--h)] w-full min-w-0" style={{ ["--h" as string]: `${h}px` }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart layout="vertical" data={data} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal className="stroke-gray-200" />
            <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
            <YAxis type="category" dataKey="label" width={92} tick={{ fontSize: 9 }} />
            <Tooltip
              {...chartTooltipProps}
              formatter={(value: number, name: string) => [value, name]}
              labelFormatter={(_label: unknown, payload: unknown) => {
                const row = (payload as readonly { payload?: { fullName?: string; label?: string } }[] | undefined)?.[0]
                  ?.payload;
                return row?.label && row?.fullName ? `${row.label} — ${row.fullName}` : "";
              }}
            />
            {CATEGORY_ORDER.map((cat, i) => (
              <Bar
                key={cat}
                dataKey={cat}
                stackId="tc"
                fill={CHART_COLORS[i % CHART_COLORS.length]}
                name={categoryLabel(cat)}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function ProductHsReportSection({ data }: { data: PublicAnalyticsResponse }) {
  const p = data.mappings.productStandards;
  if (!p) {
    return (
      <div className="rounded-2xl border border-amber-100 bg-amber-50/50 px-4 py-3 text-sm text-amber-900">
        Product standards HS metrics are not available from this server version.
      </div>
    );
  }
  const pubNo =
    p.publishedWithoutActiveHsMapping ??
    Math.max(0, p.published - p.publishedWithActiveHsMapping);
  const devNo =
    p.underDevelopmentWithoutActiveHsMapping ??
    Math.max(0, (p.underDevelopment ?? 0) - (p.underDevelopmentWithActiveHsMapping ?? 0));

  const pubPie = [
    { name: "With active HS mapping", value: p.publishedWithActiveHsMapping, fill: "#0f766e" },
    { name: "Without HS mapping (product standards)", value: pubNo, fill: "#e11d48" },
  ].filter((d) => d.value > 0);
  const devPie = [
    { name: "With active HS mapping", value: p.underDevelopmentWithActiveHsMapping ?? 0, fill: "#d97706" },
    { name: "Without HS mapping (product standards)", value: devNo, fill: "#e11d48" },
  ].filter((d) => d.value > 0);

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">
        <span className="font-semibold text-gray-900">Products (goods)</span> only: standards mapped to at least one{" "}
        <span className="font-medium">active</span> EAC tariff line (HS code) versus standards with no active mapping yet.
      </p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-gray-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Approved / published</div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-1 sm:text-left">
              <Stat label="Published (product)" value={p.published} />
              <Stat
                label="With HS mapping"
                value={p.publishedWithActiveHsMapping}
                sub={
                  p.publishedCoveragePercent != null ? `${p.publishedCoveragePercent}% of published` : undefined
                }
              />
            </div>
            {p.published > 0 && pubPie.length > 0 ? (
              <div className="mx-auto h-44 w-44 sm:mx-0 sm:justify-self-end">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pubPie}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={40}
                      outerRadius={68}
                      paddingAngle={1}
                    >
                      {pubPie.map((entry) => (
                        <Cell key={entry.name} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomPieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : null}
          </div>
          {p.published > 0 ? (
            <div className="mt-4 h-24 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={[{ row: "Published", withHs: p.publishedWithActiveHsMapping, noHs: pubNo }]}
                  margin={{ top: 4, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal className="stroke-gray-200" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} domain={[0, p.published]} />
                  <YAxis type="category" dataKey="row" width={88} tick={{ fontSize: 11 }} />
                  <Tooltip {...chartTooltipProps} formatter={(value: number, name: string) => [value, name]} />
                  <Bar dataKey="withHs" stackId="pub" fill="#0f766e" name="With active HS" radius={[4, 0, 0, 4]} />
                  <Bar dataKey="noHs" stackId="pub" fill="#e11d48" name="Without HS (product)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : null}
        </div>

        <div className="rounded-2xl border border-red-300 bg-red-50/20 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-red-800">Under development</div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-1 sm:text-left">
              <Stat label="Under development (product)" value={p.underDevelopment ?? 0} />
              <Stat
                label="With HS mapping"
                value={p.underDevelopmentWithActiveHsMapping ?? 0}
                sub={
                  p.underDevelopmentCoveragePercent != null
                    ? `${p.underDevelopmentCoveragePercent}% of under-development product standards`
                    : undefined
                }
              />
            </div>
            {(p.underDevelopment ?? 0) > 0 && devPie.length > 0 ? (
              <div className="mx-auto h-44 w-44 sm:mx-0 sm:justify-self-end">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={devPie}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={40}
                      outerRadius={68}
                      paddingAngle={1}
                    >
                      {devPie.map((entry) => (
                        <Cell key={entry.name} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomPieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : null}
          </div>
          {(p.underDevelopment ?? 0) > 0 ? (
            <div className="mt-4 h-24 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={[
                    {
                      row: "Under development",
                      withHs: p.underDevelopmentWithActiveHsMapping ?? 0,
                      noHs: devNo,
                    },
                  ]}
                  margin={{ top: 4, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal className="stroke-gray-200" />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fontSize: 11 }}
                    domain={[0, p.underDevelopment ?? 1]}
                  />
                  <YAxis type="category" dataKey="row" width={120} tick={{ fontSize: 10 }} />
                  <Tooltip {...chartTooltipProps} formatter={(value: number, name: string) => [value, name]} />
                  <Bar dataKey="withHs" stackId="dev" fill="#d97706" name="With active HS" radius={[4, 0, 0, 4]} />
                  <Bar dataKey="noHs" stackId="dev" fill="#e11d48" name="Without HS (product)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : null}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Stat label="Active HS rows (product standards)" value={p.activeMappingRowCount} />
        <Stat label="Distinct HS codes (product)" value={p.distinctHsCodes} />
        <Stat label="All product standards (any status)" value={p.total} />
      </div>
    </div>
  );
}

type ReportLens = "approved" | "underDevelopment" | "both";

function reportPct(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Math.round((num * 1000) / den) / 10;
}

type TcProductAgg = {
  id: string;
  code: string;
  name: string;
  thcCode: string;
  thcName: string;
  withHs: number;
  withoutHs: number;
  total: number;
};

function aggregateTcProductGoods(rows: PublicAnalyticsProductStandardsByTcCategory[]): TcProductAgg[] {
  const m = new Map<string, TcProductAgg>();
  for (const r of rows) {
    if (r.category !== "Products_Goods") continue;
    const cur: TcProductAgg =
      m.get(r.id) ??
      {
        id: r.id,
        code: r.code,
        name: r.name,
        thcCode: r.thcCode,
        thcName: r.thcName,
        withHs: 0,
        withoutHs: 0,
        total: 0,
      };
    cur.withHs += r.withHs;
    cur.withoutHs += r.withoutHs;
    cur.total += r.total;
    m.set(r.id, cur);
  }
  return [...m.values()];
}

function categoryLinkageStack(rows: PublicAnalyticsProductStandardsByTcCategory[]) {
  const withHs = { ...EMPTY_CATEGORY_COUNTS };
  const withoutHs = { ...EMPTY_CATEGORY_COUNTS };
  for (const r of rows) {
    withHs[r.category] += r.withHs;
    withoutHs[r.category] += r.withoutHs;
  }
  return (Object.keys(EMPTY_CATEGORY_COUNTS) as StandardCategory[]).map((cat) => ({
    key: cat,
    name: categoryLabel(cat),
    withHs: withHs[cat],
    withoutHs: withoutHs[cat],
  }));
}

function StandardsHsLensReports({ data }: { data: PublicAnalyticsResponse }) {
  const p = data.mappings.productStandards;
  const byStatus = p.byTechnicalCommitteeByStatusAndCategory ?? EMPTY_PRODUCT_BY_STATUS;

  const [lens, setLens] = React.useState<ReportLens>("both");

  const approvedRows = byStatus.approvedPublished;
  const devRows = byStatus.underDevelopment;

  const approvedTc = React.useMemo(() => aggregateTcProductGoods(approvedRows), [approvedRows]);
  const devTc = React.useMemo(() => aggregateTcProductGoods(devRows), [devRows]);

  const approvedCategoryChart = React.useMemo(() => categoryLinkageStack(approvedRows), [approvedRows]);
  const devCategoryChart = React.useMemo(() => categoryLinkageStack(devRows), [devRows]);

  const pubNo = p.publishedWithoutActiveHsMapping ?? Math.max(0, p.published - p.publishedWithActiveHsMapping);
  const devNo =
    p.underDevelopmentWithoutActiveHsMapping ??
    Math.max(0, (p.underDevelopment ?? 0) - (p.underDevelopmentWithActiveHsMapping ?? 0));

  const hsApproved = p.hsCodeTop?.approvedPublished ?? [];
  const hsDev = p.hsCodeTop?.underDevelopment ?? [];
  const trend = p.mappingTrendApprovedProductGoods ?? [];
  const ageBuckets = p.underDevelopmentNoMappingAgeBuckets;

  const tcTopUnmapped = (rows: TcProductAgg[], n: number) =>
    [...rows].sort((a, b) => b.withoutHs - a.withoutHs).slice(0, n);

  const tcPipelineRisk = (rows: TcProductAgg[], n: number) =>
    [...rows]
      .filter((r) => r.total > 0)
      .map((r) => ({
        ...r,
        unmappedShare: reportPct(r.withoutHs, r.total) ?? 0,
      }))
      .sort((a, b) => b.unmappedShare - a.unmappedShare)
      .slice(0, n);

  const tcBothCompare = React.useMemo(() => {
    const am = new Map(approvedTc.map((r) => [r.id, r]));
    const dm = new Map(devTc.map((r) => [r.id, r]));
    const ids = new Set<string>([...am.keys(), ...dm.keys()]);
    const rows: Array<{
      id: string;
      code: string;
      name: string;
      thcCode: string;
      apprPct: number | null;
      devPct: number | null;
      gap: number | null;
      backlog: number;
    }> = [];
    for (const id of ids) {
      const a = am.get(id);
      const d = dm.get(id);
      const apprPct = a && a.total > 0 ? reportPct(a.withHs, a.total) : null;
      const devPct = d && d.total > 0 ? reportPct(d.withHs, d.total) : null;
      const gap =
        apprPct != null && devPct != null ? Math.round((apprPct - devPct) * 10) / 10 : null;
      const backlog = (a?.withoutHs ?? 0) + (d?.withoutHs ?? 0);
      const code = a?.code ?? d?.code ?? id;
      const name = a?.name ?? d?.name ?? "";
      const thcCode = a?.thcCode ?? d?.thcCode ?? "";
      rows.push({ id, code, name, thcCode, apprPct, devPct, gap, backlog });
    }
    return rows.sort((a, b) => b.backlog - a.backlog);
  }, [approvedTc, devTc]);

  const combinedCategoryCompare = React.useMemo(() => {
    const a = categoryLinkageStack(approvedRows);
    const d = categoryLinkageStack(devRows);
    return (Object.keys(EMPTY_CATEGORY_COUNTS) as StandardCategory[]).map((cat) => {
      const ar = a.find((x) => x.key === cat);
      const dr = d.find((x) => x.key === cat);
      const atot = (ar?.withHs ?? 0) + (ar?.withoutHs ?? 0);
      const dtot = (dr?.withHs ?? 0) + (dr?.withoutHs ?? 0);
      return {
        name: categoryLabel(cat),
        apprMappedPct: reportPct(ar?.withHs ?? 0, atot),
        devMappedPct: reportPct(dr?.withHs ?? 0, dtot),
      };
    });
  }, [approvedRows, devRows]);

  const velocityDelta =
    p.publishedCoveragePercent != null && p.underDevelopmentCoveragePercent != null
      ? Math.round((p.publishedCoveragePercent - p.underDevelopmentCoveragePercent) * 10) / 10
      : null;

  const lensButtons: Array<{ id: ReportLens; label: string }> = [
    { id: "approved", label: "Approved" },
    { id: "underDevelopment", label: "Under development" },
    { id: "both", label: "Both" },
  ];

  const ageBarData =
    ageBuckets != null
      ? [
          { label: "0–6 months old", value: ageBuckets.zeroToSixMonths, fill: "#f59e0b" },
          { label: "6–12 months old", value: ageBuckets.sixToTwelveMonths, fill: "#ea580c" },
          { label: "12+ months old", value: ageBuckets.twelveMonthsPlus, fill: "#b91c1c" },
        ]
      : [];

  if (!p.byTechnicalCommitteeByStatusAndCategory) {
    return (
      <div className="rounded-2xl border border-amber-100 bg-amber-50/50 px-4 py-3 text-sm text-amber-900">
        Status and committee breakdown for reports requires per-TC product data from the server (public analytics v4+).
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-600">
          Choose a lens for HS mapping summaries, committee prioritization, category gaps, and concentration.
        </p>
        <div
          className="flex flex-wrap gap-1 rounded-2xl border border-gray-200 bg-gray-50 p-1"
          role="tablist"
          aria-label="Report lens"
        >
          {lensButtons.map((b) => (
            <button
              key={b.id}
              type="button"
              role="tab"
              aria-selected={lens === b.id}
              className={cn(
                "rounded-xl px-3 py-2 text-xs font-semibold transition-colors",
                lens === b.id
                  ? "bg-white text-teal-900 shadow-sm ring-1 ring-teal-200"
                  : "text-gray-600 hover:bg-white/80",
              )}
              onClick={() => setLens(b.id)}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>

      {lens === "approved" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Published (product)" value={p.published} />
            <Stat label="With active HS" value={p.publishedWithActiveHsMapping} />
            <Stat label="Without HS (product)" value={pubNo} />
            <Stat
              label="Mapped %"
              value={p.publishedCoveragePercent != null ? `${p.publishedCoveragePercent}%` : "—"}
            />
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              TC prioritization — unmapped approved (products)
            </div>
            <div className="mt-2 max-h-56 overflow-auto rounded-xl border border-gray-100">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-gray-50 text-[10px] font-semibold uppercase text-gray-500">
                  <tr>
                    <th className="px-2 py-2">TC</th>
                    <th className="px-2 py-2 text-right">Unmapped</th>
                    <th className="px-2 py-2 text-right">Mapped %</th>
                  </tr>
                </thead>
                <tbody>
                  {tcTopUnmapped(approvedTc, 12).map((r) => (
                    <tr key={r.id} className="border-t border-gray-100">
                      <td className="px-2 py-1.5">
                        <div className="font-mono text-gray-800">{r.code}</div>
                        <div className="text-gray-600">{r.name}</div>
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-rose-700">
                        {r.withoutHs}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-gray-800">
                        {reportPct(r.withHs, r.total) != null ? `${reportPct(r.withHs, r.total)}%` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Category coverage gap (approved)
            </div>
            <div className="mt-2 h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={approvedCategoryChart} margin={{ top: 8, right: 8, left: 0, bottom: 48 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200" />
                  <XAxis dataKey="name" tick={{ fontSize: 9 }} interval={0} angle={-18} textAnchor="end" height={52} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={36} />
                  <Tooltip {...chartTooltipProps} />
                  <Bar dataKey="withHs" stackId="c" name="With HS" fill="#0f766e" />
                  <Bar dataKey="withoutHs" stackId="c" name="Without HS" fill="#e11d48" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              HS code concentration (approved product links)
            </div>
            <div className="mt-2 max-h-48 overflow-auto rounded-xl border border-gray-100">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-gray-50 text-[10px] font-semibold uppercase text-gray-500">
                  <tr>
                    <th className="px-2 py-2">HS code</th>
                    <th className="px-2 py-2 text-right">Active links</th>
                  </tr>
                </thead>
                <tbody>
                  {hsApproved.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="px-2 py-3 text-gray-500">
                        No concentration data (upgrade backend to v7).
                      </td>
                    </tr>
                  ) : (
                    hsApproved.map((row) => (
                      <tr key={row.hsCode} className="border-t border-gray-100">
                        <td className="px-2 py-1.5 font-mono text-gray-900">{row.hsCode}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.linkCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          {trend.length > 0 ? (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Year-over-year — approved product mapping %
              </div>
              <p className="mt-1 text-xs text-gray-500">By publication year of the standard (catalogue year).</p>
              <div className="mt-2 h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={[...trend].filter((row) => row.total > 0 && row.coveragePercent != null).reverse()}
                    margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200" />
                    <XAxis dataKey="year" tick={{ fontSize: 10 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} width={32} />
                    <Tooltip
                      {...chartTooltipProps}
                      formatter={(v: unknown) => [`${typeof v === "number" ? v : 0}%`, "Mapped"]}
                    />
                    <Line type="monotone" dataKey="coveragePercent" name="Mapped %" stroke="#0f766e" strokeWidth={2} dot />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {lens === "underDevelopment" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Under development (product)" value={p.underDevelopment ?? 0} />
            <Stat label="With active HS" value={p.underDevelopmentWithActiveHsMapping ?? 0} />
            <Stat label="Without HS (product)" value={devNo} />
            <Stat
              label="Readiness %"
              value={
                p.underDevelopmentCoveragePercent != null ? `${p.underDevelopmentCoveragePercent}%` : "—"
              }
            />
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Pipeline risk — highest unmapped share (products, TC)
            </div>
            <div className="mt-2 max-h-56 overflow-auto rounded-xl border border-gray-100">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-gray-50 text-[10px] font-semibold uppercase text-gray-500">
                  <tr>
                    <th className="px-2 py-2">TC</th>
                    <th className="px-2 py-2 text-right">Unmapped %</th>
                    <th className="px-2 py-2 text-right">Count</th>
                  </tr>
                </thead>
                <tbody>
                  {tcPipelineRisk(devTc, 12).map((r) => (
                    <tr key={r.id} className="border-t border-gray-100">
                      <td className="px-2 py-1.5">
                        <div className="font-mono text-gray-800">{r.code}</div>
                        <div className="text-gray-600">{r.name}</div>
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-amber-800">
                        {r.unmappedShare}%
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-gray-700">{r.withoutHs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Pipeline gap by category (under development)
            </div>
            <div className="mt-2 h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={devCategoryChart} margin={{ top: 8, right: 8, left: 0, bottom: 48 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200" />
                  <XAxis dataKey="name" tick={{ fontSize: 9 }} interval={0} angle={-18} textAnchor="end" height={52} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={36} />
                  <Tooltip {...chartTooltipProps} />
                  <Bar dataKey="withHs" stackId="d" name="With HS" fill="#d97706" />
                  <Bar dataKey="withoutHs" stackId="d" name="Without HS" fill="#e11d48" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Future HS demand — top HS codes (under-development links)
            </div>
            <div className="mt-2 max-h-48 overflow-auto rounded-xl border border-gray-100">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-gray-50 text-[10px] font-semibold uppercase text-gray-500">
                  <tr>
                    <th className="px-2 py-2">HS code</th>
                    <th className="px-2 py-2 text-right">Active links</th>
                  </tr>
                </thead>
                <tbody>
                  {hsDev.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="px-2 py-3 text-gray-500">
                        No concentration data (upgrade backend to v7).
                      </td>
                    </tr>
                  ) : (
                    hsDev.map((row) => (
                      <tr key={row.hsCode} className="border-t border-gray-100">
                        <td className="px-2 py-1.5 font-mono text-gray-900">{row.hsCode}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.linkCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          {ageBuckets != null ? (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Draft-to-mapping lead — under-development product standards with no HS (by record age)
              </div>
              <div className="mt-2 h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart layout="vertical" data={ageBarData} margin={{ top: 4, right: 12, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal className="stroke-gray-200" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
                    <YAxis type="category" dataKey="label" width={120} tick={{ fontSize: 10 }} />
                    <Tooltip {...chartTooltipProps} />
                    <Bar dataKey="value" name="Standards" radius={[0, 4, 4, 0]}>
                      {ageBarData.map((entry) => (
                        <Cell key={entry.label} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {lens === "both" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Approved mapped %"
              value={p.publishedCoveragePercent != null ? `${p.publishedCoveragePercent}%` : "—"}
            />
            <Stat
              label="Under-dev readiness %"
              value={p.underDevelopmentCoveragePercent != null ? `${p.underDevelopmentCoveragePercent}%` : "—"}
            />
            <Stat
              label="Coverage velocity (Δ pts)"
              sub="Approved % minus under-dev %"
              value={velocityDelta != null ? (velocityDelta >= 0 ? `+${velocityDelta}` : `${velocityDelta}`) : "—"}
            />
            <Stat
              label="Product standards (both statuses)"
              value={(p.published ?? 0) + (p.underDevelopment ?? 0)}
            />
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Status comparison by TC (mapped % and combined unmapped backlog)
            </div>
            <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-gray-100">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-gray-50 text-[10px] font-semibold uppercase text-gray-500">
                  <tr>
                    <th className="px-2 py-2">TC</th>
                    <th className="px-2 py-2 text-right">Appr. %</th>
                    <th className="px-2 py-2 text-right">Dev %</th>
                    <th className="px-2 py-2 text-right">Gap</th>
                    <th className="px-2 py-2 text-right">Backlog</th>
                  </tr>
                </thead>
                <tbody>
                  {tcBothCompare.slice(0, 25).map((r) => (
                    <tr key={r.id} className="border-t border-gray-100">
                      <td className="px-2 py-1.5">
                        <div className="font-mono text-gray-800">{r.code}</div>
                        <div className="line-clamp-1 text-gray-600">{r.name}</div>
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {r.apprPct != null ? `${r.apprPct}%` : "—"}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {r.devPct != null ? `${r.devPct}%` : "—"}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-gray-800">
                        {r.gap != null ? (r.gap > 0 ? `+${r.gap}` : `${r.gap}`) : "—"}
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-rose-800">
                        {r.backlog}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Status comparison by category (mapped %)
            </div>
            <div className="mt-2 max-h-52 overflow-auto rounded-xl border border-gray-100">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-gray-50 text-[10px] font-semibold uppercase text-gray-500">
                  <tr>
                    <th className="px-2 py-2">Category</th>
                    <th className="px-2 py-2 text-right">Approved %</th>
                    <th className="px-2 py-2 text-right">Under dev %</th>
                  </tr>
                </thead>
                <tbody>
                  {combinedCategoryCompare.map((r) => (
                    <tr key={r.name} className="border-t border-gray-100">
                      <td className="px-2 py-1.5 text-gray-800">{r.name}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {r.apprMappedPct != null ? `${r.apprMappedPct}%` : "—"}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {r.devMappedPct != null ? `${r.devMappedPct}%` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Combined HS concentration (approved vs under-development links)
            </div>
            <div className="mt-2 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/30 p-3">
                <div className="text-[10px] font-semibold uppercase text-emerald-800">Approved</div>
                <ul className="mt-2 space-y-1 text-xs font-mono text-gray-800">
                  {hsApproved.slice(0, 8).map((h) => (
                    <li key={h.hsCode} className="flex justify-between gap-2">
                      <span>{h.hsCode}</span>
                      <span className="tabular-nums text-gray-600">{h.linkCount}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-amber-100 bg-amber-50/30 p-3">
                <div className="text-[10px] font-semibold uppercase text-amber-800">Under development</div>
                <ul className="mt-2 space-y-1 text-xs font-mono text-gray-800">
                  {hsDev.slice(0, 8).map((h) => (
                    <li key={h.hsCode} className="flex justify-between gap-2">
                      <span>{h.hsCode}</span>
                      <span className="tabular-nums text-gray-600">{h.linkCount}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ErrorPanel({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
      <div className="text-xs font-semibold uppercase tracking-wide text-red-700">{title}</div>
      <div className="mt-1">{message}</div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-xl border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-900 hover:bg-red-100"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">{value}</div>
      {sub ? <div className="mt-1 text-xs text-gray-500">{sub}</div> : null}
    </div>
  );
}

function WidgetShell({
  anchorId,
  title,
  children,
}: {
  anchorId: PublicAnalyticsWidgetId;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div id={anchorId} className="scroll-mt-32">
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</div>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

function StandardsByYearWidget({
  rows,
  rowsByCategory,
  rowsByCategoryByStatus,
  totalStandards,
}: {
  rows: Array<{ year: number; count: number }>;
  rowsByCategory?: Array<{
    year: number;
    byCategory: Record<StandardCategory, number>;
    count: number;
  }>;
  rowsByCategoryByStatus?: {
    approvedPublished: Array<{
      year: number;
      byCategory: Record<StandardCategory, number>;
      count: number;
    }>;
    underDevelopment: Array<{
      year: number;
      byCategory: Record<StandardCategory, number>;
      count: number;
    }>;
  };
  totalStandards: number;
}) {
  const [isOpen, setIsOpen] = React.useState(false);
  const [inlineApprovedOpen, setInlineApprovedOpen] = React.useState(true);
  const [inlineUnderDevOpen, setInlineUnderDevOpen] = React.useState(true);
  const [modalApprovedOpen, setModalApprovedOpen] = React.useState(true);
  const [modalUnderDevOpen, setModalUnderDevOpen] = React.useState(true);
  const emptyCategoryCounts = React.useCallback(
    (): Record<StandardCategory, number> => ({
      Products_Goods: 0,
      Services: 0,
      Tests_Analysis_Sampling: 0,
      Codes_Glossaries_Units: 0,
    }),
    [],
  );

  const buildSeries = React.useCallback((inputRowsByCategory?: Array<{
    year: number;
    byCategory: Record<StandardCategory, number>;
    count: number;
  }>) => {
    const byCategoryMap = new Map<number, Record<StandardCategory, number>>();
    const totalsMap = new Map<number, number>();

    if (inputRowsByCategory && inputRowsByCategory.length > 0) {
      for (const row of inputRowsByCategory) {
        byCategoryMap.set(row.year, {
          Products_Goods: row.byCategory.Products_Goods ?? 0,
          Services: row.byCategory.Services ?? 0,
          Tests_Analysis_Sampling: row.byCategory.Tests_Analysis_Sampling ?? 0,
          Codes_Glossaries_Units: row.byCategory.Codes_Glossaries_Units ?? 0,
        });
        totalsMap.set(row.year, row.count ?? 0);
      }
    } else {
      for (const row of rows) {
        totalsMap.set(row.year, (totalsMap.get(row.year) ?? 0) + row.count);
      }
    }

    const knownYears = Array.from(
      new Set([...Array.from(totalsMap.keys()), ...Array.from(byCategoryMap.keys())]),
    );
    if (knownYears.length === 0) return [] as Array<{ year: string; count: number } & Record<StandardCategory, number>>;

    const startYear = Math.min(...knownYears);
    const currentYear = new Date().getFullYear();
    const endYear = Math.max(...knownYears, currentYear);

    const series: Array<{ year: string; count: number } & Record<StandardCategory, number>> = [];
    for (let y = startYear; y <= endYear; y += 1) {
      const byCategory = byCategoryMap.get(y) ?? emptyCategoryCounts();
      const count =
        totalsMap.get(y) ??
        byCategory.Products_Goods +
          byCategory.Services +
          byCategory.Tests_Analysis_Sampling +
          byCategory.Codes_Glossaries_Units;
      series.push({
        year: String(y),
        count,
        Products_Goods: byCategory.Products_Goods,
        Services: byCategory.Services,
        Tests_Analysis_Sampling: byCategory.Tests_Analysis_Sampling,
        Codes_Glossaries_Units: byCategory.Codes_Glossaries_Units,
      });
    }
    return series;
  }, [emptyCategoryCounts, rows]);

  const fullSeries = React.useMemo(() => buildSeries(rowsByCategory), [buildSeries, rowsByCategory]);
  const approvedSeries = React.useMemo(
    () => buildSeries(rowsByCategoryByStatus?.approvedPublished),
    [buildSeries, rowsByCategoryByStatus?.approvedPublished],
  );
  const underDevSeries = React.useMemo(
    () => buildSeries(rowsByCategoryByStatus?.underDevelopment),
    [buildSeries, rowsByCategoryByStatus?.underDevelopment],
  );

  const tableSeries = React.useMemo(() => [...fullSeries].reverse(), [fullSeries]);
  const approvedTableSeries = React.useMemo(() => [...approvedSeries].reverse(), [approvedSeries]);
  const underDevTableSeries = React.useMemo(() => [...underDevSeries].reverse(), [underDevSeries]);
  const fullMaxCount = Math.max(1, ...fullSeries.map((r) => r.count));
  const totalInYearSeries = React.useMemo(
    () => fullSeries.reduce((sum, row) => sum + row.count, 0),
    [fullSeries],
  );
  const yearRangeLabel = React.useMemo(() => {
    if (fullSeries.length === 0) return "No year data";
    const first = fullSeries[0]?.year;
    const last = fullSeries[fullSeries.length - 1]?.year;
    return `${first} - ${last}`;
  }, [fullSeries]);
  const peakYear = React.useMemo(() => {
    if (fullSeries.length === 0) return null;
    return fullSeries.reduce((best, current) => (current.count > best.count ? current : best), fullSeries[0]);
  }, [fullSeries]);

  const statusAware = approvedSeries.length > 0 || underDevSeries.length > 0;

  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  return (
    <>
      <WidgetShell anchorId="standardsByYear" title={WIDGET_LABELS.standardsByYear.title}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-gray-500">
            Full publication year distribution (oldest to newest, left to right).
          </p>
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="rounded-xl border border-gray-300 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-100"
          >
            View all
          </button>
        </div>
        {statusAware ? (
          <div className="mt-3 space-y-4">
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/30 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Approved / published</div>
                <button
                  type="button"
                  onClick={() => setInlineApprovedOpen((v) => !v)}
                  className="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  {inlineApprovedOpen ? "Collapse" : "Expand"}
                </button>
              </div>
              {inlineApprovedOpen ? (
                <div className="overflow-x-auto">
                  <div className="h-52 min-w-[720px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={approvedSeries} margin={{ top: 8, right: 8, left: 0, bottom: 28 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-gray-200" />
                        <XAxis dataKey="year" tick={{ fontSize: 10 }} interval={Math.max(0, Math.floor(approvedSeries.length / 20))} angle={-35} textAnchor="end" height={48} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={36} />
                        <Tooltip content={<CustomBarTooltip />} labelFormatter={(y: string | number) => `Year ${y}`} />
                        <Bar dataKey="Products_Goods" stackId="year-appr" name="Products / Goods" fill="#0d9488" />
                        <Bar dataKey="Services" stackId="year-appr" name="Services" fill="#475569" />
                        <Bar dataKey="Tests_Analysis_Sampling" stackId="year-appr" name="Tests / Analysis / Sampling" fill="#d97706" />
                        <Bar dataKey="Codes_Glossaries_Units" stackId="year-appr" name="Codes / Glossaries / Units" fill="#7c3aed" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : null}
            </div>
            <div className="rounded-xl border border-red-300 bg-red-50/20 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-red-800">Under development</div>
                <button
                  type="button"
                  onClick={() => setInlineUnderDevOpen((v) => !v)}
                  className="rounded-lg border border-red-300 bg-white px-2 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50"
                >
                  {inlineUnderDevOpen ? "Collapse" : "Expand"}
                </button>
              </div>
              {inlineUnderDevOpen ? (
                <div className="overflow-x-auto">
                  <div className="h-52 min-w-[720px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={underDevSeries} margin={{ top: 8, right: 8, left: 0, bottom: 28 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-gray-200" />
                        <XAxis dataKey="year" tick={{ fontSize: 10 }} interval={Math.max(0, Math.floor(underDevSeries.length / 20))} angle={-35} textAnchor="end" height={48} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={36} />
                        <Tooltip content={<CustomBarTooltip />} labelFormatter={(y: string | number) => `Year ${y}`} />
                        <Bar dataKey="Products_Goods" stackId="year-dev" name="Products / Goods" fill="#0d9488" />
                        <Bar dataKey="Services" stackId="year-dev" name="Services" fill="#475569" />
                        <Bar dataKey="Tests_Analysis_Sampling" stackId="year-dev" name="Tests / Analysis / Sampling" fill="#d97706" />
                        <Bar dataKey="Codes_Glossaries_Units" stackId="year-dev" name="Codes / Glossaries / Units" fill="#7c3aed" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <div className="h-52 min-w-[900px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={fullSeries} margin={{ top: 8, right: 8, left: 0, bottom: 28 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-gray-200" />
                  <XAxis
                    dataKey="year"
                    tick={{ fontSize: 10 }}
                    interval={Math.max(0, Math.floor(fullSeries.length / 20))}
                    angle={-35}
                    textAnchor="end"
                    height={48}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={36} domain={[0, fullMaxCount]} />
                  <Tooltip
                    content={<CustomBarTooltip />}
                    labelFormatter={(y: string | number) => `Year ${y}`}
                  />
                  <Bar dataKey="Products_Goods" stackId="year" name="Products / Goods" fill="#0d9488" />
                  <Bar dataKey="Services" stackId="year" name="Services" fill="#475569" />
                  <Bar
                    dataKey="Tests_Analysis_Sampling"
                    stackId="year"
                    name="Tests / Analysis / Sampling"
                    fill="#d97706"
                  />
                  <Bar
                    dataKey="Codes_Glossaries_Units"
                    stackId="year"
                    name="Codes / Glossaries / Units"
                    fill="#7c3aed"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
        <div className="mt-3 rounded-xl border border-gray-100 bg-gray-50 p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Color legend</div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs text-gray-700">
            <div className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-sm bg-[#0d9488]" aria-hidden />
              Products / Goods
            </div>
            <div className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-sm bg-[#475569]" aria-hidden />
              Services
            </div>
            <div className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-sm bg-[#d97706]" aria-hidden />
              Tests / Analysis / Sampling
            </div>
            <div className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-sm bg-[#7c3aed]" aria-hidden />
              Codes / Glossaries / Units
            </div>
          </div>
        </div>
      </WidgetShell>

      {isOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="public-analytics-year-report-title"
            className="max-h-[90vh] w-full max-w-6xl overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-xl"
          >
            <div className="border-b border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <div id="public-analytics-year-report-title" className="text-sm font-semibold text-gray-900">
                Standards developed per year
              </div>
              <p className="mt-1 text-xs text-gray-600">
                Full yearly distribution from 1960 onward.
              </p>
            </div>

            <div className="max-h-[72vh] overflow-y-auto px-4 py-3 sm:px-5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Stat
                  label="Total standards (catalogue)"
                  value={totalStandards}
                  sub={`Year-series total since 1960: ${totalInYearSeries}`}
                />
                <Stat label="Year range" value={yearRangeLabel} />
                <Stat
                  label="Peak year"
                  value={peakYear ? peakYear.year : "—"}
                  sub={peakYear ? `${peakYear.count} standards` : undefined}
                />
              </div>
              {statusAware ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-emerald-100 bg-emerald-50/30 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Approved / published</div>
                      <button
                        type="button"
                        onClick={() => setModalApprovedOpen((v) => !v)}
                        className="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                      >
                        {modalApprovedOpen ? "Collapse" : "Expand"}
                      </button>
                    </div>
                    {modalApprovedOpen ? (
                      <>
                        <div className="h-[420px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={approvedSeries} margin={{ top: 8, right: 12, left: 0, bottom: 52 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-gray-200" />
                              <XAxis dataKey="year" tick={{ fontSize: 10 }} interval={2} angle={-35} textAnchor="end" height={62} />
                              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={36} />
                              <Tooltip content={<CustomBarTooltip />} labelFormatter={(y: string | number) => `Year ${y}`} />
                              <Bar dataKey="Products_Goods" stackId="yearDetailApproved" name="Products / Goods" fill="#0d9488" />
                              <Bar dataKey="Services" stackId="yearDetailApproved" name="Services" fill="#475569" />
                              <Bar dataKey="Tests_Analysis_Sampling" stackId="yearDetailApproved" name="Tests / Analysis / Sampling" fill="#d97706" />
                              <Bar dataKey="Codes_Glossaries_Units" stackId="yearDetailApproved" name="Codes / Glossaries / Units" fill="#7c3aed" />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                        <div className="mt-4 rounded-2xl border border-gray-200 bg-white">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50 text-[10px] font-semibold uppercase tracking-wide text-gray-600">
                              <tr>
                                <th className="px-3 py-2">Year</th>
                                <th className="px-3 py-2 text-right">Standards</th>
                              </tr>
                            </thead>
                            <tbody>
                              {approvedTableSeries.map((row) => (
                                <tr key={`approved-${row.year}`} className="border-t border-gray-100">
                                  <td className="px-3 py-2 font-mono text-[11px] text-gray-800">{row.year}</td>
                                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-gray-900">{row.count}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    ) : null}
                  </div>
                  <div className="rounded-xl border border-red-300 bg-red-50/20 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-red-800">Under development</div>
                      <button
                        type="button"
                        onClick={() => setModalUnderDevOpen((v) => !v)}
                        className="rounded-lg border border-red-300 bg-white px-2 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50"
                      >
                        {modalUnderDevOpen ? "Collapse" : "Expand"}
                      </button>
                    </div>
                    {modalUnderDevOpen ? (
                      <>
                        <div className="h-[420px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={underDevSeries} margin={{ top: 8, right: 12, left: 0, bottom: 52 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-gray-200" />
                              <XAxis dataKey="year" tick={{ fontSize: 10 }} interval={2} angle={-35} textAnchor="end" height={62} />
                              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={36} />
                              <Tooltip content={<CustomBarTooltip />} labelFormatter={(y: string | number) => `Year ${y}`} />
                              <Bar dataKey="Products_Goods" stackId="yearDetailDev" name="Products / Goods" fill="#0d9488" />
                              <Bar dataKey="Services" stackId="yearDetailDev" name="Services" fill="#475569" />
                              <Bar dataKey="Tests_Analysis_Sampling" stackId="yearDetailDev" name="Tests / Analysis / Sampling" fill="#d97706" />
                              <Bar dataKey="Codes_Glossaries_Units" stackId="yearDetailDev" name="Codes / Glossaries / Units" fill="#7c3aed" />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                        <div className="mt-4 rounded-2xl border border-gray-200 bg-white">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50 text-[10px] font-semibold uppercase tracking-wide text-gray-600">
                              <tr>
                                <th className="px-3 py-2">Year</th>
                                <th className="px-3 py-2 text-right">Standards</th>
                              </tr>
                            </thead>
                            <tbody>
                              {underDevTableSeries.map((row) => (
                                <tr key={`under-dev-${row.year}`} className="border-t border-gray-100">
                                  <td className="px-3 py-2 font-mono text-[11px] text-gray-800">{row.year}</td>
                                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-gray-900">{row.count}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    ) : null}
                  </div>
                </div>
              ) : (
                <>
                  <div className="h-[420px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={fullSeries} margin={{ top: 8, right: 12, left: 0, bottom: 52 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-gray-200" />
                        <XAxis dataKey="year" tick={{ fontSize: 10 }} interval={2} angle={-35} textAnchor="end" height={62} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={36} domain={[0, fullMaxCount]} />
                        <Tooltip content={<CustomBarTooltip />} labelFormatter={(y: string | number) => `Year ${y}`} />
                        <Bar dataKey="Products_Goods" stackId="yearDetail" name="Products / Goods" fill="#0d9488" />
                        <Bar dataKey="Services" stackId="yearDetail" name="Services" fill="#475569" />
                        <Bar dataKey="Tests_Analysis_Sampling" stackId="yearDetail" name="Tests / Analysis / Sampling" fill="#d97706" />
                        <Bar dataKey="Codes_Glossaries_Units" stackId="yearDetail" name="Codes / Glossaries / Units" fill="#7c3aed" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-4 rounded-2xl border border-gray-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50 text-[10px] font-semibold uppercase tracking-wide text-gray-600">
                        <tr>
                          <th className="px-3 py-2">Year</th>
                          <th className="px-3 py-2 text-right">Standards</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tableSeries.map((row) => (
                          <tr key={row.year} className="border-t border-gray-100">
                            <td className="px-3 py-2 font-mono text-[11px] text-gray-800">{row.year}</td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums text-gray-900">{row.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-end border-t border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="rounded-2xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function ThcCountsWidget({ committees }: { committees: PublicAnalyticsResponse["committees"] }) {
  const approvedRows = committees.committeeMatrices?.approvedPublished.byThc ?? [];
  const underDevRows = committees.committeeMatrices?.underDevelopment.byThc ?? [];
  const hasStatusBreakdown = approvedRows.length > 0 || underDevRows.length > 0;
  const legacyRows = [...committees.thcs]
    .map((row) => ({ code: row.code, name: row.name, count: row.standardCount }))
    .sort((a, b) => b.count - a.count);
  const legacyHeight = Math.min(420, Math.max(200, 48 + legacyRows.length * 32));
  const [expandedStatus, setExpandedStatus] = React.useState<"approved" | "underDev" | null>(null);

  return (
    <WidgetShell anchorId="thcCounts" title={WIDGET_LABELS.thcCounts.title}>
      {hasStatusBreakdown ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/30 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Approved / published</div>
              <button
                type="button"
                onClick={() => setExpandedStatus("approved")}
                className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
              >
                View more
              </button>
            </div>
            <MatrixStackedBarsThc rows={approvedRows} />
          </div>
          <div className="rounded-xl border border-red-300 bg-red-50/20 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-red-800">Under development</div>
              <button
                type="button"
                onClick={() => setExpandedStatus("underDev")}
                className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
              >
                View more
              </button>
            </div>
            <MatrixStackedBarsThc rows={underDevRows} />
          </div>
        </div>
      ) : (
        <div className="w-full" style={{ height: legacyHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart layout="vertical" data={legacyRows} margin={{ top: 4, right: 12, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal className="stroke-gray-200" />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="code" width={100} tick={{ fontSize: 10 }} />
              <Tooltip
                {...chartTooltipProps}
                formatter={(value: number, name: string) => [value, name]}
                labelFormatter={(_label: unknown, payload: unknown) => {
                  const row = (payload as readonly { payload?: { code: string; name: string } }[] | undefined)?.[0]?.payload;
                  return row ? `${row.code} — ${row.name}` : "";
                }}
              />
              <Bar dataKey="count" name="Standards" fill="#334155" radius={[0, 4, 4, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mt-4 max-h-48 overflow-y-auto rounded-xl border border-gray-100">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-gray-50 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-2 py-2">Code</th>
              <th className="px-2 py-2">Name</th>
              <th className="px-2 py-2 text-right">Standards</th>
            </tr>
          </thead>
          <tbody>
            {[...committees.thcs].sort((a, b) => b.standardCount - a.standardCount).map((row) => (
              <tr key={row.id} className="border-t border-gray-100">
                <td className="px-2 py-1.5 font-mono text-gray-800">{row.code}</td>
                <td className="px-2 py-1.5 text-gray-700">{row.name}</td>
                <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-gray-900">{row.standardCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {expandedStatus ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setExpandedStatus(null);
          }}
        >
          <div role="dialog" aria-modal="true" className="max-h-[90vh] w-full max-w-6xl overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-xl">
            <div className="border-b border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <div className="text-sm font-semibold text-gray-900">
                {expandedStatus === "approved" ? "Standards per THC — Approved / published" : "Standards per THC — Under development"}
              </div>
            </div>
            <div className="max-h-[72vh] overflow-y-auto px-4 py-3 sm:px-5">
              <div className="h-[70vh] min-h-[460px] w-full">
                {expandedStatus === "approved" ? <MatrixStackedBarsThc rows={approvedRows} /> : <MatrixStackedBarsThc rows={underDevRows} />}
              </div>
            </div>
            <div className="flex items-center justify-end border-t border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={() => setExpandedStatus(null)}
                className="rounded-2xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </WidgetShell>
  );
}

function renderWidget(id: PublicAnalyticsWidgetId, data: PublicAnalyticsResponse): React.ReactNode | null {
  const s = data.standards;
  const c = data.committees;
  const m = data.mappings;
  const cov = m.coverage;

  switch (id) {
    case "totalStandards":
      return (
        <WidgetShell anchorId={id} title={WIDGET_LABELS.totalStandards.title}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Stat label="Total standards" value={s.total} />
            <Stat label="Published" value={s.published} />
          </div>
        </WidgetShell>
      );
    case "mappingCoverage": {
      const unmapped = Math.max(0, cov.denominatorTotal - cov.numerator);
      const stackRow = [{ label: "coverage", mapped: cov.numerator, unmapped }];
      return (
        <WidgetShell anchorId={id} title={WIDGET_LABELS.mappingCoverage.title}>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[auto,minmax(0,1fr)] lg:items-center">
            <div className="flex flex-wrap items-end gap-4">
              <div className="text-4xl font-semibold tabular-nums text-slate-800">
                {cov.percent != null ? `${cov.percent}%` : "—"}
              </div>
              <div className="min-w-0 text-sm text-gray-600">
                <span className="font-semibold text-gray-800">{cov.numerator}</span> of{" "}
                <span className="font-semibold text-gray-800">{cov.denominatorTotal}</span> standards
                {cov.denominator === "published" ? " (published)" : " (all)"} have at least one active HS mapping.
              </div>
            </div>
            <div className="h-16 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={stackRow}
                  margin={{ top: 4, right: 8, left: 0, bottom: 4 }}
                >
                  <XAxis type="number" domain={[0, cov.denominatorTotal || 1]} hide allowDataOverflow={false} />
                  <YAxis type="category" dataKey="label" width={0} tick={false} axisLine={false} />
                  <Tooltip
                    {...chartTooltipProps}
                    formatter={(value: number, name: string) => [
                      value,
                      name === "mapped" ? "With HS mapping" : "Without HS mapping",
                    ]}
                    labelFormatter={() => "HS mapping coverage"}
                  />
                  <Bar dataKey="mapped" stackId="cov" fill="#0f766e" name="mapped" radius={[4, 0, 0, 4]} />
                  <Bar dataKey="unmapped" stackId="cov" fill="#e2e8f0" name="unmapped" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-gray-600 lg:col-span-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-teal-700" aria-hidden />
                Mapped ({cov.numerator})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-slate-200" aria-hidden />
                Not mapped ({unmapped})
              </span>
            </div>
          </div>
        </WidgetShell>
      );
    }
    case "standardsByCategory":
      return (
        <WidgetShell anchorId={id} title={WIDGET_LABELS.standardsByCategory.title}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(Object.keys(s.byCategory) as StandardCategory[]).map((cat) => (
              <div
                key={cat}
                className="flex items-center justify-between rounded-xl border border-gray-100 bg-gray-50 px-3 py-2 text-sm"
              >
                <span className="text-gray-700">{categoryLabel(cat)}</span>
                <span className="font-semibold tabular-nums text-gray-900">{s.byCategory[cat]}</span>
              </div>
            ))}
          </div>
        </WidgetShell>
      );
    case "standardsByStatus":
      return (
        <WidgetShell anchorId={id} title={WIDGET_LABELS.standardsByStatus.title}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2 text-sm">
              <span className="text-emerald-900">Approved / published</span>
              <span className="font-semibold tabular-nums text-emerald-950">{s.byStatus.APPROVED_PUBLISHED}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2 text-sm">
              <span className="text-amber-900">Under development</span>
              <span className="font-semibold tabular-nums text-amber-950">{s.byStatus.UNDER_DEVELOPMENT}</span>
            </div>
          </div>
        </WidgetShell>
      );
    case "standardsByYear":
      return (
        <StandardsByYearWidget
          rows={s.byYear}
          rowsByCategory={s.byYearByCategory}
          rowsByCategoryByStatus={s.byYearByCategoryByStatus}
          totalStandards={s.total}
        />
      );
    case "committeesCount":
      return (
        <WidgetShell anchorId={id} title={WIDGET_LABELS.committeesCount.title}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Stat label="THCs" value={c.thcCount} />
            <Stat label="Technical committees" value={c.tcCount} />
          </div>
        </WidgetShell>
      );
    case "thcCounts":
      return <ThcCountsWidget committees={c} />;
    case "chartsCategoryAndLinkage": {
      const byCat = (Object.keys(s.byCategory) as StandardCategory[]).map((cat) => ({
        name: categoryLabel(cat),
        key: cat,
        value: s.byCategory[cat],
      }));
      const stacked = (Object.keys(s.byCategory) as StandardCategory[]).map((cat) => {
        const total = s.byCategory[cat] ?? 0;
        const linked = m.standardsWithActiveMappingByCategory?.[cat] ?? 0;
        return {
          name: categoryLabel(cat),
          withHs: linked,
          withoutHs: Math.max(0, total - linked),
          total,
        };
      });
      return (
        <WidgetShell anchorId={id} title={WIDGET_LABELS.chartsCategoryAndLinkage.title}>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">All standards by category</div>
              <div className="mt-2 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={byCat}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={76}
                      paddingAngle={2}
                      label={({ percent }: { percent?: number }) => `${((percent ?? 0) * 100).toFixed(0)}%`}
                      labelLine={{ stroke: "#94a3b8", strokeWidth: 1 }}
                    >
                      {byCat.map((entry, index) => (
                        <Cell key={entry.key} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomPieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                HS linkage by category (stacked: with vs without HS mapping for product standards)
              </div>
              <div className="mt-2 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stacked} margin={{ top: 8, right: 8, left: 0, bottom: 52 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={56} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={32} />
                  <Tooltip
                    {...chartTooltipProps}
                    formatter={(value: number, name: string) => [value, name]}
                    labelFormatter={(_label: unknown, payload: unknown) => {
                      const row = (payload as readonly { payload?: { name?: string; total?: number } }[] | undefined)?.[0]
                        ?.payload;
                      if (!row?.name) return "Category";
                      return typeof row.total === "number" ? `${row.name} (${row.total} total)` : row.name;
                    }}
                  />
                    <Bar dataKey="withHs" stackId="cat" name="With active HS" fill="#0d9488" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="withoutHs" stackId="cat" name="Without HS (product)" fill="#e11d48" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-[11px] text-gray-500">
                Teal = at least one active HS code; rose = product standards without active HS mapping in that category.
              </p>
            </div>
          </div>
        </WidgetShell>
      );
    }
    case "tcTop":
      return (
        <WidgetShell anchorId={id} title={WIDGET_LABELS.tcTop.title}>
          <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-100">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-gray-50 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-2 py-2">TC</th>
                  <th className="px-2 py-2">THC</th>
                  <th className="px-2 py-2 text-right">Standards</th>
                </tr>
              </thead>
              <tbody>
                {c.tcTop.map((row) => (
                  <tr key={row.id} className="border-t border-gray-100">
                    <td className="px-2 py-1.5">
                      <div className="font-mono text-gray-800">{row.code}</div>
                      <div className="text-gray-600">{row.name}</div>
                    </td>
                    <td className="px-2 py-1.5 text-gray-700">
                      {row.thcName}
                      <div className="text-[10px] text-gray-500">{row.thcCode}</div>
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-gray-900">
                      {row.standardCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </WidgetShell>
      );
    default:
      return null;
  }
}

export function PublicAnalytics() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "hs-mapping" ? "hs-mapping" : "insights";
  const [activeTopTab, setActiveTopTab] = React.useState<"insights" | "hs-mapping">(initialTab);
  const [data, setData] = React.useState<PublicAnalyticsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [prefs, setPrefs] = React.useState<Prefs>(defaultPrefs);
  const [customizeOpen, setCustomizeOpen] = React.useState(false);

  React.useEffect(() => {
    setPrefs(loadPrefs());
  }, []);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPublicAnalytics();
      setData(res);
    } catch (e) {
      setData(null);
      if (isAxiosError(e) && e.response?.status === 404) {
        setError(
          "Public analytics endpoint was not found (404). Deploy a backend that includes GET /api/public/analytics, " +
            "and ensure the Next.js build uses next.config.js API rewrites to that backend.",
        );
      } else {
        setError(e instanceof Error ? e.message : "Failed to load public insights.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    const tabParam = searchParams.get("tab");
    setActiveTopTab(tabParam === "hs-mapping" ? "hs-mapping" : "insights");
  }, [searchParams]);

  const updateTopTab = React.useCallback(
    (nextTab: "insights" | "hs-mapping") => {
      setActiveTopTab(nextTab);
      const next = new URLSearchParams(searchParams.toString());
      if (nextTab === "insights") next.delete("tab");
      else next.set("tab", "hs-mapping");
      const q = next.toString();
      router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const hiddenSet = React.useMemo(() => new Set(prefs.hidden), [prefs.hidden]);

  const moveInOrder = (id: PublicAnalyticsWidgetId, dir: -1 | 1) => {
    setPrefs((prev) => {
      const idx = prev.order.indexOf(id);
      if (idx < 0) return prev;
      const next = [...prev.order];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[idx], next[j]] = [next[j], next[idx]];
      const p = { ...prev, order: next };
      savePrefs(p);
      return p;
    });
  };

  const toggleHidden = (id: PublicAnalyticsWidgetId) => {
    setPrefs((prev) => {
      const isHidden = prev.hidden.includes(id);
      const hidden = isHidden ? prev.hidden.filter((x) => x !== id) : [...prev.hidden, id];
      const p = { ...prev, hidden };
      savePrefs(p);
      return p;
    });
  };

  const resetPrefs = () => {
    const p = defaultPrefs();
    setPrefs(p);
    savePrefs(p);
  };

  // Color legend items
  const colorLegend = [
    { color: "#0d9488", label: "Products / Goods" },
    { color: "#475569", label: "Services" },
    { color: "#d97706", label: "Tests / Analysis / Sampling" },
    { color: "#7c3aed", label: "Codes / Glossaries / Units" },
    { color: "#0f766e", label: "With active HS mapping" },
    { color: "#e11d48", label: "Without HS mapping (product standards)" },
  ];

  return (
    <div
      id="public-insights"
      className="min-h-screen bg-gradient-to-br from-slate-50 to-gray-100 px-2 py-8 md:px-4"
    >
      <div className="mb-6 flex items-start gap-3 rounded-2xl bg-gradient-to-r from-teal-800 to-teal-600 px-6 py-4 text-xl font-bold text-white shadow-md xl:text-2xl">
        <span className="shrink-0 select-none text-2xl" aria-hidden>
          🌍
        </span>
        <p className="min-w-0 leading-snug">
          African Standards Mapping to the East Africa Community (EAC) Schedule tariff lines submitted to the African
          Continental Free Trade Area (AfCFTA)
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr] xl:grid-cols-[280px_1fr_320px]">
        {/* Left sidebar — instructions & legend */}
        <aside className="z-10 min-w-0 self-start">
          <div className="space-y-6">
              {/* Instructions Card */}
              <div className="rounded-2xl bg-white p-5 shadow-md border border-gray-200">
                <div className="flex items-center gap-2 mb-3">
                  <div className="h-8 w-8 rounded-xl bg-teal-100 flex items-center justify-center">
                    <svg className="w-5 h-5 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <h3 className="font-semibold text-gray-900">How to read this page</h3>
                </div>
                <ul className="space-y-3 text-sm text-gray-600">
                  <li className="flex gap-2">
                    <span className="text-teal-600 font-bold">•</span>
                    <span><span className="font-medium text-gray-800">Approved / published</span> — standards released in the catalogue.</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="text-teal-600 font-bold">•</span>
                    <span><span className="font-medium text-gray-800">Under development</span> — work in progress.</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="text-teal-600 font-bold">•</span>
                    <span><span className="font-medium text-gray-800">SHS</span> (Standards Harmonization Sector) — high-level sector.</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="text-teal-600 font-bold">•</span>
                    <span><span className="font-medium text-gray-800">ARSO TC</span> — technical committee under a sector.</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="text-teal-600 font-bold">•</span>
                    <span><span className="font-medium text-gray-800">Active HS mapping</span> — at least one current link from a standard to an EAC tariff line (HS code).</span>
                  </li>
                </ul>
              </div>

              {/* Color Legend Card */}
              <div className="rounded-2xl bg-white p-5 shadow-md border border-gray-200">
                <div className="flex items-center gap-2 mb-3">
                  <div className="h-8 w-8 rounded-xl bg-purple-100 flex items-center justify-center">
                    <svg className="w-5 h-5 text-purple-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
                    </svg>
                  </div>
                  <h3 className="font-semibold text-gray-900">Color legend</h3>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {colorLegend.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-3 text-sm">
                      <div className="w-5 h-5 rounded" style={{ backgroundColor: item.color }} />
                      <span className="text-gray-700">{item.label}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 pt-3 border-t border-gray-100 text-xs text-gray-500">
                  <p>Teal = at least one active HS code</p>
                  <p>Red = product standards without active HS mapping</p>
                </div>
              </div>
            </div>
        </aside>

        <div className="flex min-w-0 flex-col gap-6 xl:contents">
          {/* Main Content */}
          <main className="min-w-0">
            <div className="rounded-3xl bg-white shadow-xl border border-gray-200 overflow-hidden">
              <div className="p-6 sm:p-8">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="text-xs font-semibold tracking-wide text-teal-600">Public insights</div>
                    <h1 className="mt-1 text-2xl font-bold text-gray-900">Catalogue at a glance</h1>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {data?.generatedAt ? (
                      <span className="text-[11px] text-gray-400 bg-gray-50 px-2 py-1 rounded-full">
                        Updated {new Date(data.generatedAt).toLocaleString()}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setCustomizeOpen(true)}
                      className="rounded-2xl border border-gray-300 bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-100 transition-colors"
                    >
                      Customize
                    </button>
                  </div>
                </div>

                <div className="mt-5">
                  <div className="inline-flex rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50 to-cyan-50 p-1.5 text-sm font-semibold shadow-sm">
                    <button
                      type="button"
                      className={cn(
                        "rounded-xl px-4 py-2 transition-colors",
                        activeTopTab === "insights"
                          ? "bg-white text-teal-700 shadow-sm"
                          : "text-gray-600 hover:bg-white/70 hover:text-gray-900",
                      )}
                      onClick={() => updateTopTab("insights")}
                    >
                      Catalogue insights
                    </button>
                    <button
                      type="button"
                      className={cn(
                        "rounded-xl px-4 py-2 transition-colors",
                        activeTopTab === "hs-mapping"
                          ? "bg-white text-teal-700 shadow-sm"
                          : "text-gray-600 hover:bg-white/70 hover:text-gray-900",
                      )}
                      onClick={() => updateTopTab("hs-mapping")}
                    >
                      Standards to Tariff Coverage
                    </button>
                  </div>
                </div>

                <div className="mt-6">
                  {activeTopTab === "hs-mapping" ? (
                    <HsMappingAnalyticsDashboard />
                  ) : loading ? (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading insights">
                      {[1, 2, 3, 4].map((k) => (
                        <div key={k} className="h-32 animate-pulse rounded-2xl bg-gray-100" />
                      ))}
                    </div>
                  ) : error ? (
                    <ErrorPanel title="Could not load insights" message={error} onRetry={() => void load()} />
                  ) : data ? (
                    <div className="space-y-12">
                      {/* Mobile section select */}
                      <div className="xl:hidden">
                        <label htmlFor="pi-section-jump" className="text-xs font-semibold text-gray-600">
                          Jump to section
                        </label>
                        <select
                          id="pi-section-jump"
                          className="mt-1 w-full rounded-2xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 shadow-sm outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-200"
                          defaultValue=""
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v) document.getElementById(v)?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                        >
                          <option value="" disabled>Select section...</option>
                          {SECTION_NAV.map((item) => (
                            <option key={item.id} value={item.id}>{item.label}</option>
                          ))}
                        </select>
                      </div>

                      {/* Overview Section */}
                      <section id="pi-overview" className="scroll-mt-32 space-y-4">
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {renderWidget("totalStandards", data)}
                          {renderWidget("standardsByStatus", data)}
                        </div>
                      </section>

                      {/* Committee Matrices Sections */}
                      {data.committees.committeeMatrices ? (
                        <>
                          <section id="pi-approved-shs" className="scroll-mt-32 space-y-4">
                            <div>
                              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Approved / published</div>
                              <h2 className="mt-1 text-xl font-semibold text-gray-900">By Standards Harmonization Sector (SHS)</h2>
                              <p className="mt-1 text-sm text-gray-600">
                                Counts of published standards in each sector, split by standard category.
                              </p>
                            </div>
                            <MatrixStackedBarsThc rows={data.committees.committeeMatrices.approvedPublished.byThc} />
                            <MatrixTableThc
                              rows={data.committees.committeeMatrices.approvedPublished.byThc}
                              totalColumnLabel="No. published"
                            />
                          </section>

                          <section id="pi-approved-tc" className="scroll-mt-32 space-y-4">
                            <div>
                              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Approved / published</div>
                              <h2 className="mt-1 text-xl font-semibold text-gray-900">By ARSO Technical Committee</h2>
                              <p className="mt-1 text-sm text-gray-600">
                                Full committee roster (including zeros). Chart highlights the top committees by total published
                                count.
                              </p>
                            </div>
                            <MatrixStackedBarsTcTop rows={data.committees.committeeMatrices.approvedPublished.byTc} />
                            <MatrixTableTc
                              rows={data.committees.committeeMatrices.approvedPublished.byTc}
                              totalColumnLabel="No. published"
                            />
                          </section>

                          <section id="pi-dev-shs" className="scroll-mt-32 space-y-4">
                            <div>
                              <div className="text-xs font-semibold uppercase tracking-wide text-amber-700">Under development</div>
                              <h2 className="mt-1 text-xl font-semibold text-gray-900">By Standards Harmonization Sector (SHS)</h2>
                              <p className="mt-1 text-sm text-gray-600">Standards not yet published, split by category.</p>
                            </div>
                            <MatrixStackedBarsThc rows={data.committees.committeeMatrices.underDevelopment.byThc} />
                            <MatrixTableThc
                              rows={data.committees.committeeMatrices.underDevelopment.byThc}
                              totalColumnLabel="No. under development"
                            />
                          </section>

                          <section id="pi-dev-tc" className="scroll-mt-32 space-y-4">
                            <div>
                              <div className="text-xs font-semibold uppercase tracking-wide text-amber-700">Under development</div>
                              <h2 className="mt-1 text-xl font-semibold text-gray-900">By ARSO Technical Committee</h2>
                              <p className="mt-1 text-sm text-gray-600">
                                Full roster. Chart shows the top committees by total under-development count.
                              </p>
                            </div>
                            <MatrixStackedBarsTcTop rows={data.committees.committeeMatrices.underDevelopment.byTc} />
                            <MatrixTableTc
                              rows={data.committees.committeeMatrices.underDevelopment.byTc}
                              totalColumnLabel="No. under development"
                            />
                          </section>
                        </>
                      ) : (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
                          Sector and committee breakdown tables require a backend that exposes committee matrices (public
                          analytics v3). Other metrics below still apply.
                        </div>
                      )}

                      {/* Product HS Section */}
                      <section id="pi-product-hs" className="scroll-mt-32 space-y-4">
                        <div>
                          <h2 className="text-xl font-semibold text-gray-900">Product standards and HS code mapping</h2>
                          <p className="mt-1 text-sm text-gray-600">
                            Compare product (goods) standards that have at least one active HS mapping to those without — for
                            published and under-development work.
                          </p>
                        </div>
                        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                          <ProductHsReportSection data={data} />
                        </div>
                      </section>

                      <section id="pi-product-hs-tc" className="scroll-mt-32 space-y-4">
                        <ProductHsByCommitteeChart data={data} />
                      </section>

                      {/* More Metrics Section */}
                      <section id="pi-more" className="scroll-mt-32 space-y-4">
                        <div>
                          <h2 className="text-xl font-semibold text-gray-900">More metrics</h2>
                          <p className="mt-1 text-sm text-gray-600">
                            Additional charts and catalogue figures. Use <span className="font-medium">Customize</span> to show,
                            hide, or reorder blocks on this device.
                          </p>
                        </div>
                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                          {prefs.order
                            .filter((id) => !hiddenSet.has(id))
                            .map((id) => {
                              const node = renderWidget(id, data);
                              if (!node) return null;
                              const wide =
                                id === "thcCounts" ||
                                id === "chartsCategoryAndLinkage" ||
                                id === "standardsByYear" ||
                                id === "mappingCoverage";
                              return (
                                <div key={id} className={wide ? "lg:col-span-2" : undefined}>
                                  {node}
                                </div>
                              );
                            })}
                        </div>
                      </section>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </main>

          <aside className="z-10 min-w-0 space-y-6 self-start">
            <div className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50 to-emerald-50 p-5 shadow-sm">
              <p className="text-sm leading-relaxed text-gray-800">
                A modern portal that maps African ARS standards to the EAC provisional schedule of tariff concessions for the
                African Continental Free Trade Area (AfCFTA): Category A products.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <a
                  href="/dashboard"
                  className="inline-flex items-center justify-center rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
                >
                  Open dashboard
                </a>
                <a
                  href="#public-request-access"
                  className="inline-flex items-center justify-center rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50"
                >
                  Request access
                </a>
              </div>
            </div>

            <div
              id="how-it-works"
              className="rounded-2xl border border-gray-200 bg-gradient-to-br from-blue-50 to-indigo-50 p-5 shadow-md"
            >
              <div className="mb-3 flex items-start gap-2">
                <span className="text-xl leading-none" aria-hidden>
                  ⚙️
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold text-gray-900">How it works</h3>
                  <p className="mt-0.5 text-xs text-gray-600">From selection to report in four steps</p>
                </div>
              </div>
              <ol className="space-y-4">
                {HOW_IT_WORKS_STEPS.map((step) => (
                  <li key={step.title} className="flex gap-3">
                    <span className="shrink-0 text-lg leading-none" aria-hidden>
                      {step.emoji}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-gray-900">{step.title}</div>
                      <p className="mt-1 text-xs text-gray-600">{step.desc}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div id="public-request-access" className="scroll-mt-32 min-w-0">
              <InsightsTokenRequestForm idPrefix="pa-insights-" />
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-md">
              <div className="mb-3 flex items-center gap-2">
                <span className="text-base" aria-hidden>
                  📊
                </span>
                <h3 className="font-semibold text-gray-900">Available Reports</h3>
              </div>
              <nav className="divide-y divide-gray-100" aria-label="Report sections">
                {PUBLIC_ANALYTICS_WIDGET_IDS.map((wid) => (
                  <a
                    key={wid}
                    href={`#${wid}`}
                    className="flex items-center gap-2 rounded-lg py-1.5 px-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-teal-600"
                  >
                    <span aria-hidden>📊</span>
                    {WIDGET_LABELS[wid].title}
                  </a>
                ))}
              </nav>
            </div>
          </aside>
        </div>
      </div>

      {/* Customize Modal */}
      {customizeOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCustomizeOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="public-analytics-customize-title"
            className="max-h-[85vh] w-full max-w-lg overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-xl"
          >
            <div className="border-b border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <div id="public-analytics-customize-title" className="text-sm font-semibold text-gray-900">
                Customize public insights
              </div>
              <p className="mt-1 text-xs text-gray-600">
                Choose which blocks appear on this device. Order applies to the &quot;More metrics&quot; section only.
              </p>
            </div>
            <div className="max-h-[55vh] overflow-y-auto px-4 py-3 sm:px-5">
              <ul className="space-y-2">
                {prefs.order.map((id, idx) => {
                  const meta = WIDGET_LABELS[id];
                  const isHidden = hiddenSet.has(id);
                  return (
                    <li
                      key={id}
                      className="flex flex-col gap-2 rounded-2xl border border-gray-200 bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-gray-900">{meta.title}</div>
                        {meta.hint ? <div className="text-[11px] text-gray-500">{meta.hint}</div> : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          className="rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-semibold text-gray-700 disabled:opacity-40"
                          onClick={() => moveInOrder(id, -1)}
                          disabled={idx === 0}
                          aria-label={`Move ${meta.title} up`}
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          className="rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-semibold text-gray-700 disabled:opacity-40"
                          onClick={() => moveInOrder(id, 1)}
                          disabled={idx === prefs.order.length - 1}
                          aria-label={`Move ${meta.title} down`}
                        >
                          Down
                        </button>
                        <button
                          type="button"
                          className={cn(
                            "rounded-lg px-2 py-1 text-[11px] font-semibold",
                            isHidden
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-900"
                              : "border border-gray-200 bg-white text-gray-800",
                          )}
                          onClick={() => toggleHidden(id)}
                        >
                          {isHidden ? "Show" : "Hide"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-gray-50 px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={resetPrefs}
                className="text-xs font-semibold text-gray-600 underline-offset-2 hover:underline"
              >
                Reset to defaults
              </button>
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                className="rounded-2xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-600 transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}