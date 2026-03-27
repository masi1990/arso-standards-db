import type { NextFunction, Request, Response } from "express";

type RedisEvalLike = {
  eval: (script: string, options: { keys: string[]; arguments: string[] }) => Promise<unknown>;
};

export type RateLimitWindow = {
  /** Window duration in seconds */
  windowSeconds: number;
  /** Max requests/events allowed in the window */
  limit: number;
};

export type RateLimitHeaders = {
  limit: number;
  remaining: number;
  reset: number; // unix epoch seconds
  retryAfter?: number; // seconds
};

export type RateLimitKeyParts = {
  ip?: string;
  userId?: string;
  adminId?: string;
  route?: string;
};

export type CreateRateLimitOptions = {
  /** Redis client (must support atomic EVAL). */
  redis: RedisEvalLike;

  /** Namespace prefix to avoid collisions across services/environments. */
  prefix?: string;

  /** Human name used for diagnostics and the key name. */
  name: string;

  /** Whether to rate-limit by IP, user, or custom (via keyFn). */
  keyFn: (req: Request) => string | null;

  /** Window + limit. */
  window: RateLimitWindow;

  /** Optional additional window overrides by route or env. */
  overrideWindow?: (req: Request) => RateLimitWindow | null;

  /** Skip list (trusted IPs). */
  skip?: (req: Request) => boolean;

  /** Custom response payload when limited. */
  message?: string;
  code?: string;
};

export type RateLimitResult =
  | { allowed: true; headers: RateLimitHeaders }
  | { allowed: false; headers: RateLimitHeaders };

function clampInt(n: number, min: number, max: number) {
  const x = Math.floor(n);
  if (!Number.isFinite(x)) return min;
  return Math.min(max, Math.max(min, x));
}

function parseTrustedIps(value: string | undefined): Set<string> {
  const items = (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(items);
}

function normalizeIp(ip: string): string {
  // Express may format IPv4 as "::ffff:1.2.3.4"
  return ip.startsWith("::ffff:") ? ip.slice("::ffff:".length) : ip;
}

/**
 * Proxy-aware IP detection.
 *
 * Notes:
 * - In production behind a proxy, set `app.set("trust proxy", true)` to allow Express `req.ip` to work.
 * - We also parse `X-Forwarded-For` defensively to support setups that don't set trust proxy.
 */
export function getClientIp(req: Request): string {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length > 0) {
    const first = xf.split(",")[0]?.trim();
    if (first) return normalizeIp(first);
  }
  const ip = (req.ip || req.socket.remoteAddress || "0.0.0.0").trim();
  return normalizeIp(ip);
}

/**
 * Best-effort user id extraction.
 * Replace this with real auth integration once `req.user` is populated.
 */
export function getAuthenticatedUserId(req: Request): string | null {
  const anyReq = req as any;
  const fromCtx = typeof anyReq.user?.id === "string" ? anyReq.user.id : null;
  if (fromCtx) return fromCtx;
  const fromHeader = typeof req.headers["x-user-id"] === "string" ? req.headers["x-user-id"].trim() : "";
  return fromHeader ? fromHeader : null;
}

/**
 * Best-effort admin id extraction.
 * Replace this with real admin auth integration once `req.admin` is populated.
 */
export function getAuthenticatedAdminId(req: Request): string | null {
  const anyReq = req as any;
  const fromCtx = typeof anyReq.admin?.id === "string" ? anyReq.admin.id : null;
  if (fromCtx) return fromCtx;
  const fromHeader = typeof req.headers["x-admin-id"] === "string" ? req.headers["x-admin-id"].trim() : "";
  return fromHeader ? fromHeader : null;
}

function withRateLimitHeaders(res: Response, h: RateLimitHeaders) {
  res.setHeader("X-RateLimit-Limit", String(h.limit));
  res.setHeader("X-RateLimit-Remaining", String(h.remaining));
  res.setHeader("X-RateLimit-Reset", String(h.reset));
  if (h.retryAfter != null) res.setHeader("Retry-After", String(h.retryAfter));
}

/**
 * Sliding window limiter using a Redis sorted set:
 * - member: unique request id (timestamp-rand)
 * - score: unix time in ms
 *
 * Atomic via Lua:
 * - remove entries older than window
 * - add current event
 * - count events
 * - read oldest remaining timestamp
 * - set expire (auto cleanup)
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local ttlSeconds = tonumber(ARGV[5])

redis.call('ZREMRANGEBYSCORE', key, 0, now - windowMs)
redis.call('ZADD', key, now, member)
local count = redis.call('ZCARD', key)
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
redis.call('EXPIRE', key, ttlSeconds)

local oldestScore = nil
if oldest ~= false and oldest[2] ~= nil then
  oldestScore = tonumber(oldest[2])
end

return { count, oldestScore, limit }
`;

async function consumeSlidingWindow(args: {
  redis: RedisEvalLike;
  key: string;
  windowSeconds: number;
  limit: number;
}): Promise<RateLimitResult> {
  const nowMs = Date.now();
  const windowMs = clampInt(args.windowSeconds * 1000, 1000, 3650 * 24 * 60 * 60 * 1000);
  const limit = clampInt(args.limit, 1, 1_000_000);

  // keep a bit longer than the window to allow late cleanup and clock jitter
  const ttlSeconds = clampInt(args.windowSeconds + 60, 5, 3650 * 24 * 60 * 60);
  const member = `${nowMs}-${Math.random().toString(16).slice(2)}`;

  const raw = await args.redis.eval(SLIDING_WINDOW_LUA, {
    keys: [args.key],
    arguments: [String(nowMs), String(windowMs), String(limit), member, String(ttlSeconds)],
  });

  // Expect [count, oldestScore, limit] (numbers)
  const arr = Array.isArray(raw) ? raw : [];
  const count = Number(arr[0]);
  const oldestScore = arr[1] == null ? null : Number(arr[1]);

  const allowed = Number.isFinite(count) ? count <= limit : false;
  const remaining = allowed ? Math.max(0, limit - count) : 0;

  // Reset: oldest event still in window + window
  const resetMs = oldestScore && Number.isFinite(oldestScore) ? oldestScore + windowMs : nowMs + windowMs;
  const reset = Math.ceil(resetMs / 1000);

  const retryAfter = allowed ? undefined : Math.max(1, Math.ceil((resetMs - nowMs) / 1000));

  return {
    allowed,
    headers: { limit, remaining, reset, retryAfter },
  };
}

export function createRateLimitMiddleware(opts: CreateRateLimitOptions) {
  const prefix = (opts.prefix ?? process.env.RATE_LIMIT_PREFIX ?? "rl").trim();
  const trusted = parseTrustedIps(process.env.RATE_LIMIT_TRUSTED_IPS);

  const skip = opts.skip
    ? opts.skip
    : (req: Request) => {
        const ip = getClientIp(req);
        return trusted.has(ip);
      };

  return async function rateLimit(req: Request, res: Response, next: NextFunction) {
    try {
      if (skip(req)) return next();

      const keyPart = opts.keyFn(req);
      if (!keyPart) return next();

      const window = opts.overrideWindow?.(req) ?? opts.window;
      const key = `${prefix}:${opts.name}:${keyPart}`;

      const result = await consumeSlidingWindow({
        redis: opts.redis,
        key,
        windowSeconds: window.windowSeconds,
        limit: window.limit,
      });

      withRateLimitHeaders(res, result.headers);

      if (result.allowed) return next();

      return res.status(429).json({
        error: opts.message ?? "Too many requests",
        code: opts.code ?? "RATE_LIMITED",
      });
    } catch (e) {
      // Fail open: if Redis is down, don't take the API offline.
      if (process.env.NODE_ENV !== "production") {
        // eslint-disable-next-line no-console
        console.warn(`[rateLimit:${opts.name}] failed open:`, e);
      }
      return next();
    }
  };
}

// ---------------------------------------------------------------------------
// Opinionated limiters (requested)
// ---------------------------------------------------------------------------

export type RateLimitSetDeps = {
  redis: RedisEvalLike;
  prefix?: string;
  /**
   * Optional custom trusted IP list (in addition to env `RATE_LIMIT_TRUSTED_IPS`).
   * If provided, env list is still honored by default skip logic.
   */
  trustedIps?: string[];
};

function makeSkipTrusted(extraTrusted: string[] | undefined) {
  const extra = new Set((extraTrusted ?? []).map((x) => x.trim()).filter(Boolean));
  return (req: Request) => extra.has(getClientIp(req));
}

/**
 * Token request limit: 5 per day per IP.
 */
export function tokenRequestRateLimit(deps: RateLimitSetDeps) {
  return createRateLimitMiddleware({
    redis: deps.redis,
    prefix: deps.prefix,
    name: "token_request_ip_day",
    keyFn: (req) => getClientIp(req),
    window: {
      windowSeconds: Number(process.env.RL_TOKEN_REQUEST_WINDOW_SECONDS ?? 86400),
      limit: Number(process.env.RL_TOKEN_REQUEST_LIMIT ?? 5),
    },
    skip: deps.trustedIps ? makeSkipTrusted(deps.trustedIps) : undefined,
    message: "Too many token requests. Please try again later.",
    code: "TOKEN_RATE_LIMITED",
  });
}

/**
 * API request limit: 100 per 15 minutes per IP.
 */
export function apiRequestRateLimit(deps: RateLimitSetDeps) {
  return createRateLimitMiddleware({
    redis: deps.redis,
    prefix: deps.prefix,
    name: "api_ip_15m",
    keyFn: (req) => getClientIp(req),
    window: {
      windowSeconds: Number(process.env.RL_API_WINDOW_SECONDS ?? 15 * 60),
      limit: Number(process.env.RL_API_LIMIT ?? 100),
    },
    skip: deps.trustedIps ? makeSkipTrusted(deps.trustedIps) : undefined,
    message: "Too many requests. Please slow down.",
    code: "API_RATE_LIMITED",
  });
}

/**
 * Report generation limit: 10 per day per user (fallback to IP if user is unavailable).
 */
export function reportGenerationRateLimit(deps: RateLimitSetDeps) {
  return createRateLimitMiddleware({
    redis: deps.redis,
    prefix: deps.prefix,
    name: "report_user_day",
    keyFn: (req) => {
      const userId = getAuthenticatedUserId(req);
      if (userId) return `u:${userId}`;
      // Fallback: bind to IP to prevent bypass when auth context is missing.
      return `ip:${getClientIp(req)}`;
    },
    window: {
      windowSeconds: Number(process.env.RL_REPORT_WINDOW_SECONDS ?? 86400),
      limit: Number(process.env.RL_REPORT_LIMIT ?? 10),
    },
    skip: deps.trustedIps ? makeSkipTrusted(deps.trustedIps) : undefined,
    message: "Report generation limit reached. Please try again later.",
    code: "REPORT_RATE_LIMITED",
  });
}

/**
 * Admin login attempts: 5 per hour per IP.
 */
export function adminLoginRateLimit(deps: RateLimitSetDeps) {
  return createRateLimitMiddleware({
    redis: deps.redis,
    prefix: deps.prefix,
    name: "admin_login_ip_hour",
    keyFn: (req) => getClientIp(req),
    window: {
      windowSeconds: Number(process.env.RL_ADMIN_LOGIN_WINDOW_SECONDS ?? 60 * 60),
      limit: Number(process.env.RL_ADMIN_LOGIN_LIMIT ?? 5),
    },
    skip: deps.trustedIps ? makeSkipTrusted(deps.trustedIps) : undefined,
    message: "Too many admin login attempts. Please wait and try again.",
    code: "ADMIN_LOGIN_RATE_LIMITED",
  });
}

export const RateLimits = {
  tokenRequestRateLimit,
  apiRequestRateLimit,
  reportGenerationRateLimit,
  adminLoginRateLimit,
} as const;

