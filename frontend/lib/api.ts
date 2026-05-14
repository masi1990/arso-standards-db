import axios, {
  AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type AxiosResponse,
  isAxiosError,
} from "axios";

// -----------------------------------------------------------------------------
// Types (API shapes)
// -----------------------------------------------------------------------------

export type StandardCategory =
  | "Products_Goods"
  | "Services"
  | "Tests_Analysis_Sampling"
  | "Codes_Glossaries_Units";

export type StandardStatus = "APPROVED_PUBLISHED" | "UNDER_DEVELOPMENT";

export type MappingVerificationStatus = "IN_REVIEW" | "VERIFIED";

export type THC = {
  id: string;
  code: string;
  name: string;
  color?: string | null;
  description?: string | null;
  tcCode?: string | null;
  tcName?: string | null;
  standardCount?: number;
};

export type TechnicalCommittee = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  thcCode?: string | null;
  thcName?: string | null;
  thcColor?: string | null;
  standardCount?: number;
  pendingVerificationCount?: number;
  verifiedPercentage?: number;
};

export type TariffLine = {
  hsCode: string;
  heading?: string | null;
  headingDigits?: string | null;
  headingDisplayCode?: string | null;
  headingDescription?: string | null;
  /** Same as `description` when returned from list APIs; prefer for line-specific copy. */
  lineDescription?: string | null;
  description?: string | null;
  baseRate?: string | number | null;
  yearlyRates?: unknown;
  unit?: string | null;
  effectiveFrom?: string | null;
  isActive?: boolean;
};

export type StandardHSMapping = {
  id: string;
  hsCode: string;
  isPrimary: boolean;
  validFrom: string;
  validTo?: string | null;
  tariffLine?: TariffLine;
};

export type Standard = {
  id: string;
  arsNumber: string;
  titleEn: string;
  titleFr?: string | null;
  titleAr?: string | null;
  titlePt?: string | null;
  category: StandardCategory;
  status: StandardStatus;
  year: number;
  version?: string | null;
  supersededById?: string | null;
  thc: THC;
  tc?: TechnicalCommittee | null;
  hsMappings?: StandardHSMapping[];
};

export type PopularSearch = { term: string; count: number };

/** GET /api/public/analytics — anonymous aggregate catalogue metrics (shape mirrors backend DTO). */
export type PublicAnalyticsThcRow = {
  id: string;
  code: string;
  name: string;
  color: string | null;
  description: string | null;
  tcCode: string | null;
  tcName: string | null;
  standardCount: number;
};

export type PublicAnalyticsTcTopRow = {
  id: string;
  code: string;
  name: string;
  thcCode: string;
  thcName: string;
  thcColor: string | null;
  standardCount: number;
};

/** Per technical committee: product (goods) standards with vs without active HS mapping. */
export type PublicAnalyticsProductStandardsByTc = {
  id: string;
  code: string;
  name: string;
  thcCode: string;
  thcName: string;
  withHs: number;
  withoutHs: number;
  total: number;
};

export type PublicAnalyticsProductStandardsByTcCategory = {
  id: string;
  code: string;
  name: string;
  thcCode: string;
  thcName: string;
  category: StandardCategory;
  withHs: number;
  withoutHs: number;
  total: number;
};

/** Product (goods) standards and their tariff linkage — from GET /api/public/analytics. */
export type PublicAnalyticsProductStandards = {
  total: number;
  published: number;
  publishedWithActiveHsMapping: number;
  /** Added in API v3; derive as published − withMapping when absent. */
  publishedWithoutActiveHsMapping?: number;
  publishedCoveragePercent: number | null;
  underDevelopment?: number;
  underDevelopmentWithActiveHsMapping?: number;
  underDevelopmentWithoutActiveHsMapping?: number;
  underDevelopmentCoveragePercent?: number | null;
  activeMappingRowCount: number;
  distinctHsCodes: number;
  /** Present when the backend exposes per-TC product standard HS breakdown (public analytics v4). */
  byTechnicalCommittee?: PublicAnalyticsProductStandardsByTc[];
  byTechnicalCommitteeByStatusAndCategory?: {
    approvedPublished: PublicAnalyticsProductStandardsByTcCategory[];
    underDevelopment: PublicAnalyticsProductStandardsByTcCategory[];
  };
  /** Top HS codes by active mapping row count (product standards), per status — public analytics v7+. */
  hsCodeTop?: {
    approvedPublished: Array<{ hsCode: string; linkCount: number }>;
    underDevelopment: Array<{ hsCode: string; linkCount: number }>;
  };
  /** Approved product standards: publication year vs HS mapping coverage — v7+. */
  mappingTrendApprovedProductGoods?: Array<{
    year: number;
    total: number;
    withHsMapping: number;
    coveragePercent: number | null;
  }>;
  /** Under-development product standards with no HS mapping, by record age — v7+. */
  underDevelopmentNoMappingAgeBuckets?: {
    zeroToSixMonths: number;
    sixToTwelveMonths: number;
    twelveMonthsPlus: number;
  };
};

/** Per-row breakdown for SHS (THC) or ARSO TC matrices. */
export type PublicAnalyticsMatrixThcRow = {
  id: string;
  code: string;
  name: string;
  byCategory: Record<StandardCategory, number>;
  total: number;
};

export type PublicAnalyticsMatrixTcRow = {
  id: string;
  code: string;
  name: string;
  thcCode: string;
  thcName: string;
  byCategory: Record<StandardCategory, number>;
  total: number;
};

export type PublicAnalyticsCommitteeMatrices = {
  approvedPublished: {
    byThc: PublicAnalyticsMatrixThcRow[];
    byTc: PublicAnalyticsMatrixTcRow[];
  };
  underDevelopment: {
    byThc: PublicAnalyticsMatrixThcRow[];
    byTc: PublicAnalyticsMatrixTcRow[];
  };
};

export type PublicAnalyticsResponse = {
  generatedAt: string;
  standards: {
    total: number;
    published: number;
    byCategory: Record<StandardCategory, number>;
    byStatus: Record<StandardStatus, number>;
    byYear: Array<{ year: number; count: number }>;
    byYearByCategory?: Array<{
      year: number;
      byCategory: Record<StandardCategory, number>;
      count: number;
    }>;
    byYearByCategoryByStatus?: {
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
    supersededCount: number;
    currentLineCount: number;
  };
  committees: {
    thcCount: number;
    tcCount: number;
    thcs: PublicAnalyticsThcRow[];
    tcTop: PublicAnalyticsTcTopRow[];
    /** Present when the backend exposes public analytics v3 matrices. */
    committeeMatrices?: PublicAnalyticsCommitteeMatrices;
  };
  tariff: {
    linesTotal: number;
    linesActive: number;
    linesInactive: number;
    headingCount: number;
    changeLogCount: number;
  };
  mappings: {
    activeMappingsCount: number;
    distinctHsCodesWithActiveMapping: number;
    standardsWithActiveMapping: number;
    publishedStandardsWithActiveMapping: number;
    primaryAmongActiveCount: number;
    standardsVerifiedCount: number;
    standardsNotVerifiedCount: number;
    coverage: {
      denominator: "all" | "published";
      denominatorTotal: number;
      numerator: number;
      percent: number | null;
    };
    /** Count of standards (per category) that have at least one active HS mapping. */
    standardsWithActiveMappingByCategory: Record<StandardCategory, number>;
    /** Product / goods standards only — counts and HS linkage depth. */
    productStandards: PublicAnalyticsProductStandards;
    verificationByStatus?: Record<MappingVerificationStatus, number>;
  };
  popularSearches?: PopularSearch[];
  options: {
    denominator: "all" | "published";
    includePopularSearches: boolean;
    includeMappingVerification: boolean;
  };
};

export async function fetchPublicAnalytics(): Promise<PublicAnalyticsResponse> {
  return apiGet<PublicAnalyticsResponse>("/public/analytics", { _skipAuthRefresh: true });
}

export type HsCoverageRow = {
  total: number;
  mapped: number;
  unmapped: number;
  mappedRate: number;
};

export type PublicHsMappingAnalyticsResponse = {
  generatedAt: string;
  metrics: {
    approved: HsCoverageRow;
    development: HsCoverageRow;
    combined: HsCoverageRow;
    totalTariffLines: number;
    totalTariffHeadings: number;
    distinctCoveredTariffLines: {
      approved: number;
      development: number;
      combined: number;
    };
    distinctCoveredTariffHeadings: {
      approved: number;
      development: number;
      combined: number;
    };
    coverageRate: {
      approved: number;
      development: number;
      combined: number;
    };
    pipelineRatio: number | null;
    mappingSuccessGap: number;
    densityIndex: number;
    uncoveredTariffLinesCount: number;
    standardsCompletenessPercent: number;
  };
  gaps: {
    approvedMissingHs: Array<{
      id: string;
      arsNumber: string;
      titleEn: string;
      status: StandardStatus;
      createdAt: string;
    }>;
    developmentMissingHs: Array<{
      id: string;
      arsNumber: string;
      titleEn: string;
      status: StandardStatus;
      createdAt: string;
    }>;
    uncoveredTariffLinesTop20: Array<{
      hsCode: string;
      description: string | null;
    }>;
  };
};

export async function fetchPublicHsMappingAnalytics(): Promise<PublicHsMappingAnalyticsResponse> {
  return apiGet<PublicHsMappingAnalyticsResponse>("/public/analytics/hs-mapping", {
    _skipAuthRefresh: true,
  });
}

export type DashboardResponse = {
  filters: {
    thc: string[];
    tcId?: string[];
    categories: string[];
    statuses?: StandardStatus[];
    search: string | null;
    hsHeading: string[];
  };
  thcs: THC[];
  tcs?: TechnicalCommittee[];
  standards: Standard[];
  popularSearches: PopularSearch[];
};

/** Full tariff schedule row (public dashboard tariff catalog browse). */
export type TariffCatalogLineItem = {
  hsCode: string;
  heading?: string | null;
  headingDigits?: string | null;
  headingRef?: { digits: string; displayCode: string; description: string | null } | null;
  headingDescription?: string | null;
  lineDescription?: string | null;
  description?: string | null;
  baseRate?: string | null;
  yearlyRates?: unknown;
  unit?: string | null;
  effectiveFrom?: string | null;
  isActive: boolean;
  activeMappingCount: number;
  createdAt?: string;
  updatedAt?: string;
};

export type TariffCatalogLinesResponse = {
  total: number;
  page: number;
  limit: number;
  items: TariffCatalogLineItem[];
};

export type TechnicalStructureResponse = {
  items: Array<
    THC & {
      technicalCommittees: TechnicalCommittee[];
    }
  >;
};

export type TokenResponse = {
  user: { id: string; emailHash: string; createdAt: string };
  session: {
    id: string;
    userId: string;
    expiresAt: string;
    lastUsedAt?: string | null;
    usedCount: number;
    ipAddresses: string[];
    revokedAt?: string | null;
    createdAt: string;
  };
  accessToken: string;
  refreshToken: string;
  magicLinkUrl?: string;
};

export type RefreshResponse = { accessToken: string };

export type ApiErrorPayload = {
  error: string;
  code?: string;
  details?: unknown;
};

// -----------------------------------------------------------------------------
// Token/session storage helpers (client-safe)
// -----------------------------------------------------------------------------

type AuthState = {
  accessToken: string | null;
  refreshToken: string | null;
  sessionId: string | null;
};

const STORAGE_KEYS = {
  accessToken: "arso.accessToken",
  refreshToken: "arso.refreshToken",
  sessionId: "arso.sessionId",
} as const;

let memoryState: AuthState = { accessToken: null, refreshToken: null, sessionId: null };

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getAuthState(): AuthState {
  if (!isBrowser()) return memoryState;
  return {
    accessToken: window.localStorage.getItem(STORAGE_KEYS.accessToken),
    refreshToken: window.localStorage.getItem(STORAGE_KEYS.refreshToken),
    sessionId: window.localStorage.getItem(STORAGE_KEYS.sessionId),
  };
}

export function setAuthState(next: Partial<AuthState>) {
  const prev = getAuthState();
  const merged: AuthState = {
    accessToken: next.accessToken ?? prev.accessToken,
    refreshToken: next.refreshToken ?? prev.refreshToken,
    sessionId: next.sessionId ?? prev.sessionId,
  };

  if (!isBrowser()) {
    memoryState = merged;
    return;
  }

  if (merged.accessToken) window.localStorage.setItem(STORAGE_KEYS.accessToken, merged.accessToken);
  else window.localStorage.removeItem(STORAGE_KEYS.accessToken);

  if (merged.refreshToken) window.localStorage.setItem(STORAGE_KEYS.refreshToken, merged.refreshToken);
  else window.localStorage.removeItem(STORAGE_KEYS.refreshToken);

  if (merged.sessionId) window.localStorage.setItem(STORAGE_KEYS.sessionId, merged.sessionId);
  else window.localStorage.removeItem(STORAGE_KEYS.sessionId);
}

export function clearAuthState() {
  setAuthState({ accessToken: null, refreshToken: null, sessionId: null });
}

// -----------------------------------------------------------------------------
// Axios instance + retry/refresh plumbing
// -----------------------------------------------------------------------------

declare module "axios" {
  // Track retry and refresh behavior on a per-request basis.
  export interface AxiosRequestConfig {
    _retryCount?: number;
    _skipAuthRefresh?: boolean;
  }
  export interface InternalAxiosRequestConfig {
    _retryCount?: number;
    _skipAuthRefresh?: boolean;
  }
}

const api: AxiosInstance = axios.create({
  baseURL: "/api",
  timeout: 10_000,
});

function devLog(...args: any[]) {
  if (process.env.NODE_ENV !== "production") {
    // eslint-disable-next-line no-console
    console.log(...args);
  }
}

function parseRetryAfterSeconds(value: string | null): number | null {
  if (!value) return null;
  const n = Number(value);
  if (Number.isFinite(n) && n >= 0) return n;
  const dt = Date.parse(value);
  if (!Number.isNaN(dt)) {
    const diffMs = dt - Date.now();
    return diffMs > 0 ? Math.ceil(diffMs / 1000) : 0;
  }
  return null;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function backoffMs(attempt: number) {
  // Exponential backoff with jitter, capped.
  const base = 250;
  const cap = 4000;
  const exp = Math.min(cap, base * Math.pow(2, Math.max(0, attempt - 1)));
  const jitter = Math.floor(Math.random() * 150);
  return exp + jitter;
}

function shouldRetry(error: AxiosError): boolean {
  if (!error.config) return false;
  if (error.code === "ECONNABORTED") return true; // timeout
  if (!error.response) return true; // network error
  const s = error.response.status;
  return s === 429 || (s >= 500 && s <= 599);
}

let isRefreshing = false;
let refreshPromise: Promise<string> | null = null;
let refreshQueue: Array<(token: string | null) => void> = [];

function enqueueRefresh(cb: (token: string | null) => void) {
  refreshQueue.push(cb);
}

function flushRefreshQueue(token: string | null) {
  const q = refreshQueue;
  refreshQueue = [];
  for (const fn of q) fn(token);
}

function redirectToLogin() {
  if (!isBrowser()) return;
  const currentPath = window.location.pathname || "/";
  const isAdminPath = currentPath === "/admin" || currentPath.startsWith("/admin/");

  if (isAdminPath) {
    const next = encodeURIComponent(currentPath);
    window.location.assign(`/admin/login?next=${next}`);
    return;
  }

  // Fallback to the homepage token request section when no login route is configured.
  const loginPath = process.env.NEXT_PUBLIC_LOGIN_PATH ?? "/#request";
  window.location.assign(loginPath);
}

async function refreshAccessToken(): Promise<string> {
  const { refreshToken, sessionId } = getAuthState();
  if (!refreshToken) throw new Error("Missing refresh token");

  // Use a separate axios call to avoid interceptor recursion.
  const resp = await axios.post<RefreshResponse>(
    "/api/auth/refresh",
    { refreshToken },
    {
      timeout: 10_000,
      headers: sessionId ? { "X-Session-ID": sessionId } : undefined,
    },
  );

  if (!resp.data?.accessToken) throw new Error("Refresh response missing accessToken");
  setAuthState({ accessToken: resp.data.accessToken });
  return resp.data.accessToken;
}

// Request interceptors
api.interceptors.request.use((config) => {
  const { accessToken, sessionId } = getAuthState();

  config.headers = config.headers ?? {};
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  if (sessionId) config.headers["X-Session-ID"] = sessionId;

  if (process.env.NODE_ENV !== "production") {
    devLog("[api]", config.method?.toUpperCase(), config.baseURL ? `${config.baseURL}${config.url}` : config.url);
  }

  return config;
});

// Response interceptors (retry + refresh)
api.interceptors.response.use(
  (response: AxiosResponse) => {
    // Transform responses: by default we just return response as-is; helper below returns data.
    return response;
  },
  async (err: unknown) => {
    if (!isAxiosError(err)) throw err;
    const error = err as AxiosError<ApiErrorPayload>;
    const config = error.config;

    // Retry logic (3 retries with exponential backoff).
    if (config && shouldRetry(error)) {
      const retryCount = (config as any)._retryCount ?? 0;
      if (retryCount < 3) {
        (config as any)._retryCount = retryCount + 1;

        // 429: honor Retry-After if provided.
        if (error.response?.status === 429) {
          const ra = parseRetryAfterSeconds(error.response.headers?.["retry-after"] ?? null);
          const delayMs = (ra != null ? ra * 1000 : backoffMs(retryCount + 1));
          await sleep(delayMs);
          return api.request(config);
        }

        await sleep(backoffMs(retryCount + 1));
        return api.request(config);
      }
    }

    // 401: attempt refresh unless explicitly skipped.
    if (config && error.response?.status === 401 && !(config as any)._skipAuthRefresh) {
      // Avoid refreshing on refresh endpoint itself.
      const url = String(config.url ?? "");
      if (url.includes("/auth/refresh")) {
        clearAuthState();
        redirectToLogin();
        throw error;
      }

      if (!isRefreshing) {
        isRefreshing = true;
        refreshPromise = refreshAccessToken()
          .then((newToken) => {
            flushRefreshQueue(newToken);
            return newToken;
          })
          .catch((e) => {
            flushRefreshQueue(null);
            throw e;
          })
          .finally(() => {
            isRefreshing = false;
            refreshPromise = null;
          });
      }

      // Queue the request until refresh completes.
      const token = await new Promise<string | null>((resolve) => enqueueRefresh(resolve));
      if (!token) {
        clearAuthState();
        redirectToLogin();
        throw error;
      }

      config.headers = config.headers ?? {};
      (config.headers as any).Authorization = `Bearer ${token}`;
      return api.request(config);
    }

    // Network errors
    if (!error.response) {
      const wrapped = new Error("Network error. Please check your connection and try again.");
      (wrapped as any).cause = error;
      throw wrapped;
    }

    // Default: throw a normalized error payload when possible.
    const payload = error.response.data;
    if (payload && typeof payload === "object" && "error" in payload) {
      const wrapped = new Error(String((payload as any).error));
      (wrapped as any).code = (payload as any).code;
      (wrapped as any).details = (payload as any).details;
      (wrapped as any).status = error.response.status;
      throw wrapped;
    }

    throw error;
  },
);

// -----------------------------------------------------------------------------
// Convenience wrappers
// -----------------------------------------------------------------------------

export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const res = await api.get<T>(url, config);
  return res.data;
}

export async function apiPost<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const res = await api.post<T>(url, data, config);
  return res.data;
}

export async function apiPut<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const res = await api.put<T>(url, data, config);
  return res.data;
}

export async function apiDelete<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const res = await api.delete<T>(url, config);
  return res.data;
}

export { api, isAxiosError, AxiosError };

