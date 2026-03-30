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
  year: number;
  version?: string | null;
  supersededById?: string | null;
  thc: THC;
  tc?: TechnicalCommittee | null;
  hsMappings?: StandardHSMapping[];
};

export type PopularSearch = { term: string; count: number };

export type DashboardResponse = {
  filters: {
    thc: string[];
    tcId?: string[];
    categories: string[];
    search: string | null;
    hsHeading: string[];
  };
  thcs: THC[];
  tcs?: TechnicalCommittee[];
  standards: Standard[];
  popularSearches: PopularSearch[];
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

