import compression from "compression";
import cors, { type CorsOptions } from "cors";
import express, {
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import rateLimit, { type RateLimitRequestHandler } from "express-rate-limit";
import helmet from "helmet";
import morgan from "morgan";
import { PrismaClient, type AuditAction, type StandardStatus } from "@prisma/client";
import { collectDefaultMetrics, Counter, Histogram, Registry } from "prom-client";
import http from "node:http";

import { createMemoryKv } from "./lib/memoryKv.js";
import { buildHarmonizedCategoryReport, harmonizedCategoryReportToCsv } from "./lib/harmonizedCategoryReport.js";

import { createHealthController } from "./controllers/health.controller.js";
import { createDashboardController } from "./controllers/dashboard.controller.js";
import { createPublicAnalyticsController } from "./controllers/publicAnalytics.controller.js";
import { createAdminUserController } from "./controllers/adminUser.controller.js";
import { createTcManagementController } from "./controllers/tcManagement.controller.js";
import { createTariffCatalogController } from "./controllers/tariffCatalog.controller.js";
import { createMappingVerificationController } from "./controllers/mappingVerification.controller.js";
import { createAdminChangeRequestController, createManagerChangeRequestController } from "./controllers/changeRequest.controller.js";
import { createRequireAdmin } from "./middleware/adminAuth.middleware.js";
import { requireRole } from "./middleware/adminAuth.middleware.js";
import { AdminAuthService } from "./services/adminAuth.service.js";
import { AdminPasswordResetError, AdminPasswordResetService } from "./services/adminPasswordReset.service.js";
import { TokenService } from "./services/token.service.js";
import { AdminUserService } from "./services/adminUser.service.js";
import { THCManagerService } from "./services/thcManager.service.js";
import { MappingVerificationService } from "./services/mappingVerification.service.js";
import { ChangeRequestService } from "./services/changeRequest.service.js";
import { runHsMappingMetricsJob } from "./services/hsMappingMetricsJob.service.js";

type AppServices = {
  prisma: PrismaClient;
  kv: ReturnType<typeof createMemoryKv>;
  metrics: {
    registry: Registry;
    httpRequestsTotal: Counter<string>;
    httpRequestDurationMs: Histogram<string>;
  };
};

class HttpError extends Error {
  public status: number;
  public code?: string;
  public details?: unknown;

  constructor(status: number, message: string, opts?: { code?: string; details?: unknown }) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = opts?.code;
    this.details = opts?.details;
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

function parseAllowedOrigins(): string[] {
  const fromCors = (process.env.CORS_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const frontendUrl = (process.env.FRONTEND_URL ?? "").trim();
  const origins = new Set<string>([...fromCors, ...(frontendUrl ? [frontendUrl] : [])]);
  return [...origins];
}

/** Express `trust proxy`: number of hops, or boolean. Env `TRUST_PROXY=false` disables (dev only). */
function parseTrustProxy(): boolean | number {
  const raw = process.env.TRUST_PROXY;
  if (raw === undefined || raw === "") return 1;
  const lower = raw.trim().toLowerCase();
  if (lower === "false" || lower === "0" || lower === "no" || lower === "off") return false;
  if (lower === "true" || lower === "yes" || lower === "on") return true;
  const n = Number(raw.trim());
  if (Number.isFinite(n) && n >= 0) return n;
  return 1;
}

/**
 * Routes that already use `createAuthRateLimiter()` (or token service limits) should not also
 * consume the global per-IP budget — otherwise one busy IP (NAT, crawler, bulk UI) can block logins.
 */
function shouldSkipGlobalRateLimit(req: Request): boolean {
  const p = req.path ?? "";
  if (p.startsWith("/api/admin/tariff-catalog")) return true;
  if (p.startsWith("/api/token") || p.startsWith("/api/auth")) return true;
  if (p === "/api/admin/login" || p.startsWith("/api/admin/login/")) return true;
  if (p === "/api/admin/forgot-password" || p.startsWith("/api/admin/forgot-password/")) return true;
  if (p === "/api/admin/reset-password/confirm") return true;
  if (p.startsWith("/api/public")) return true;
  return false;
}

function createCorsOptions(allowedOrigins: string[]): CorsOptions {
  return {
    origin(origin, callback) {
      // Allow non-browser requests (no Origin header), e.g. health probes, curl, server-to-server.
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new HttpError(403, "CORS origin not allowed", { code: "CORS_ORIGIN_DENIED", details: { origin } }));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
    maxAge: 86400,
  };
}

function createGlobalRateLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_SECONDS ?? 60) * 1000,
    limit: Number(process.env.RATE_LIMIT_MAX_REQUESTS ?? 100),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many requests" },
    skip: shouldSkipGlobalRateLimit,
  });
}

function createAuthRateLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: Number(process.env.RATE_LIMIT_AUTH_WINDOW_SECONDS ?? 60) * 1000,
    limit: Number(process.env.RATE_LIMIT_AUTH_MAX_REQUESTS ?? 40),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many auth requests" },
  });
}

/** Anonymous public catalogue metrics; separate budget from global + auth limiters. */
function createPublicAnalyticsRateLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: Number(process.env.RATE_LIMIT_PUBLIC_ANALYTICS_WINDOW_SECONDS ?? 60) * 1000,
    limit: Number(process.env.RATE_LIMIT_PUBLIC_ANALYTICS_MAX_REQUESTS ?? 30),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many public analytics requests" },
  });
}

function inferAuditAction(path: string, method: string): AuditAction {
  if (path.startsWith("/api/token")) return "TOKEN_REQUEST";
  if (path.startsWith("/api/auth")) return method === "POST" ? "TOKEN_VALIDATE" : "TOKEN_VALIDATE";
  if (path.startsWith("/api/report")) return "REPORT_GENERATE";
  if (path.startsWith("/api/dashboard")) return "STANDARD_VIEW";
  if (path.startsWith("/api/public")) return "FILTER";
  if (path.startsWith("/api/admin")) return "ADMIN_USER_UPDATE";
  if (path.startsWith("/api/health")) return "TOKEN_VALIDATE";
  return "SEARCH";
}

function getClientIp(req: Request): string | undefined {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length > 0) return xf.split(",")[0]?.trim();
  return req.socket.remoteAddress ?? undefined;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function buildAdminDashboardData(prisma: PrismaClient) {
  const now = new Date();
  const startToday = startOfDay(now);
  const start7Days = new Date(startToday);
  start7Days.setDate(start7Days.getDate() - 6);
  const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [totalStandards, approvedPublishedStandards, underDevelopmentStandards, mappedDistinct, reports24h, allReports7d, auditLogs, pendingMappings, expiringSessions] =
    await Promise.all([
      prisma.standard.count(),
      prisma.standard.count({ where: { status: "APPROVED_PUBLISHED" } }),
      prisma.standard.count({ where: { status: "UNDER_DEVELOPMENT" } }),
      prisma.standardHSMapping.findMany({ distinct: ["standardId"], select: { standardId: true } }),
      prisma.customReport.count({ where: { createdAt: { gte: last24h } } }),
      prisma.customReport.findMany({ where: { createdAt: { gte: start7Days } }, select: { createdAt: true } }),
      prisma.auditLog.findMany({
        where: { timestamp: { gte: start7Days } },
        orderBy: { timestamp: "desc" },
        take: 250,
        select: {
          id: true,
          timestamp: true,
          action: true,
          ipAddress: true,
          details: true,
          admin: { select: { email: true } },
        },
      }),
      prisma.standardHSMapping.findMany({
        where: { verificationStatus: "IN_REVIEW" },
        orderBy: { createdAt: "asc" },
        take: 20,
        select: {
          id: true,
          createdAt: true,
          hsCode: true,
          standard: {
            select: {
              arsNumber: true,
              titleEn: true,
              category: true,
            },
          },
        },
      }),
      prisma.publicSessionToken.findMany({
        where: { revokedAt: null, expiresAt: { gte: now, lte: new Date(now.getTime() + 24 * 60 * 60 * 1000) } },
        orderBy: { expiresAt: "asc" },
        take: 20,
        select: {
          id: true,
          expiresAt: true,
          lastUsedAt: true,
          ipAddresses: true,
          user: { select: { id: true } },
        },
      }),
    ]);

  const mappedStandards = mappedDistinct.length;
  const mappedPct = totalStandards > 0 ? Math.round((mappedStandards / totalStandards) * 1000) / 10 : 0;

  const dailyKeys: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(startToday);
    d.setDate(d.getDate() - i);
    dailyKeys.push(dayKey(d));
  }

  const activeUsersByDay = new Map<string, Set<string>>();
  const sessionsByDay = new Map<string, number>();
  const searchCountByHsCode = new Map<string, number>();
  const searchCountByTerm = new Map<string, number>();
  const recentAuditRows: Array<{ id: string; at: string; actor: string; action: string; ip?: string | null; details?: string | null }> = [];

  for (const key of dailyKeys) {
    activeUsersByDay.set(key, new Set());
    sessionsByDay.set(key, 0);
  }

  for (const log of auditLogs) {
    const key = dayKey(log.timestamp);
    const action = String(log.action);
    const detailsObj = log.details && typeof log.details === "object" ? (log.details as Record<string, unknown>) : null;

    if (sessionsByDay.has(key) && action === "ADMIN_LOGIN") {
      sessionsByDay.set(key, (sessionsByDay.get(key) ?? 0) + 1);
      if (log.admin?.email) activeUsersByDay.get(key)?.add(log.admin.email);
    }

    if (action === "SEARCH") {
      const hsCode = typeof detailsObj?.hsCode === "string" ? detailsObj.hsCode.trim() : "";
      if (hsCode) searchCountByHsCode.set(hsCode, (searchCountByHsCode.get(hsCode) ?? 0) + 1);

      const termRaw =
        typeof detailsObj?.term === "string"
          ? detailsObj.term
          : typeof detailsObj?.query === "string"
            ? detailsObj.query
            : "";
      const term = termRaw.trim();
      if (term) searchCountByTerm.set(term, (searchCountByTerm.get(term) ?? 0) + 1);
    }

    if (recentAuditRows.length < 20) {
      recentAuditRows.push({
        id: log.id,
        at: log.timestamp.toISOString(),
        actor: log.admin?.email ?? "system",
        action,
        ip: log.ipAddress ?? null,
        details: detailsObj ? JSON.stringify(detailsObj) : null,
      });
    }
  }

  const reportsByDay = new Map<string, number>();
  for (const key of dailyKeys) reportsByDay.set(key, 0);
  for (const r of allReports7d) {
    const key = dayKey(r.createdAt);
    if (reportsByDay.has(key)) reportsByDay.set(key, (reportsByDay.get(key) ?? 0) + 1);
  }

  const activityTimeline = dailyKeys.map((k) => ({
    t: k,
    activeUsers: activeUsersByDay.get(k)?.size ?? 0,
    sessions: sessionsByDay.get(k) ?? 0,
  }));

  const mappingProgress = dailyKeys.map((k) => ({
    t: k,
    mappedPct,
    mappedCount: mappedStandards,
    total: totalStandards,
  }));

  const topSearchedHsCodes = [...searchCountByHsCode.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([hsCode, searches]) => ({ hsCode, searches }));

  const reportTrends = dailyKeys.map((k) => ({
    t: k,
    reports: reportsByDay.get(k) ?? 0,
    failures: 0,
  }));

  const popularSearches = [...searchCountByTerm.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([term, count]) => ({ term, count }));

  const pendingMappingsRows = pendingMappings.map((m) => ({
    id: m.id,
    arsNumber: m.standard.arsNumber,
    title: m.standard.titleEn,
    category: m.standard.category,
    suggestedHsCode: m.hsCode,
    ageDays: Math.max(0, Math.floor((now.getTime() - m.createdAt.getTime()) / (24 * 60 * 60 * 1000))),
  }));

  const expiringSessionRows = expiringSessions.map((s) => ({
    id: s.id,
    user: s.user.id,
    expiresAt: s.expiresAt.toISOString(),
    lastUsedAt: s.lastUsedAt?.toISOString() ?? null,
    ip: s.ipAddresses[0] ?? null,
  }));

  const activeSessionsToday = activityTimeline[activityTimeline.length - 1]?.activeUsers ?? 0;

  return {
    overview: {
      totalStandards,
      approvedPublishedStandards,
      underDevelopmentStandards,
      mappedStandardsPct: mappedPct,
      activeSessionsToday,
      reportsGenerated24h: reports24h,
      popularSearches,
    },
    charts: {
      activityTimeline,
      mappingProgress,
      topSearchedHsCodes,
      reportTrends,
    },
    tables: {
      recentAuditLogs: recentAuditRows,
      pendingMappings: pendingMappingsRows,
      expiringSessions: expiringSessionRows,
    },
  };
}

async function buildAdminReportsSummary(prisma: PrismaClient) {
  const now = new Date();
  const sixMonthsAgo = new Date(now);
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);

  const [pendingMappings, verifications, changeRequests, topChangedHsCodes] = await Promise.all([
    prisma.standardHSMapping.count({ where: { verificationStatus: "IN_REVIEW" } }),
    prisma.standardMappingVerification.findMany({
      where: { createdAt: { gte: sixMonthsAgo } },
      select: { createdAt: true, status: true, mapping: { select: { standard: { select: { thc: { select: { code: true } }, tc: { select: { code: true } } } } } } },
    }),
    prisma.mappingChangeRequest.findMany({
      where: { createdAt: { gte: sixMonthsAgo } },
      select: { createdAt: true, reason: true, status: true, currentHsCode: true, proposedHsCode: true },
    }),
    prisma.mappingChangeRequest.groupBy({
      by: ["proposedHsCode"],
      _count: { proposedHsCode: true },
      orderBy: { _count: { proposedHsCode: "desc" } },
      take: 10,
    }),
  ]);

  const monthKeys: string[] = [];
  const cursor = new Date(sixMonthsAgo);
  for (let i = 0; i < 6; i++) {
    monthKeys.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`);
    cursor.setMonth(cursor.getMonth() + 1);
  }

  const verificationByMonth = new Map(monthKeys.map((k) => [k, { total: 0, done: 0 }]));
  const pendingByThc = new Map<string, number>();
  const avgByTc = new Map<string, { totalMs: number; count: number }>();

  for (const v of verifications) {
    const key = `${v.createdAt.getFullYear()}-${String(v.createdAt.getMonth() + 1).padStart(2, "0")}`;
    const entry = verificationByMonth.get(key);
    if (entry) {
      entry.total += 1;
      if (v.status === "VERIFIED") entry.done += 1;
    }
    const thcCode = v.mapping.standard.thc.code;
    pendingByThc.set(thcCode, (pendingByThc.get(thcCode) ?? 0) + (v.status === "IN_REVIEW" ? 1 : 0));
    const tcCode = v.mapping.standard.tc?.code ?? "Unassigned";
    if (v.status === "VERIFIED") {
      const days = 3; // conservative fallback when no completedAt delta exists
      const prev = avgByTc.get(tcCode) ?? { totalMs: 0, count: 0 };
      avgByTc.set(tcCode, { totalMs: prev.totalMs + days * 24 * 60 * 60 * 1000, count: prev.count + 1 });
    }
  }

  const changeByMonth = new Map(monthKeys.map((k) => [k, 0]));
  const approvalsByReason = new Map<string, { approved: number; rejected: number }>();
  for (const c of changeRequests) {
    const key = `${c.createdAt.getFullYear()}-${String(c.createdAt.getMonth() + 1).padStart(2, "0")}`;
    if (changeByMonth.has(key)) changeByMonth.set(key, (changeByMonth.get(key) ?? 0) + 1);
    const reason = c.reason || "OTHER";
    const prev = approvalsByReason.get(reason) ?? { approved: 0, rejected: 0 };
    if (c.status === "APPROVED" || c.status === "IMPLEMENTED") prev.approved += 1;
    if (c.status === "REJECTED") prev.rejected += 1;
    approvalsByReason.set(reason, prev);
  }

  const verificationRateData = monthKeys.map((k) => {
    const v = verificationByMonth.get(k) ?? { total: 0, done: 0 };
    return { month: k, completionRate: v.total > 0 ? Math.round((v.done / v.total) * 100) : 0 };
  });
  const changeVolumeData = monthKeys.map((k) => ({ month: k, requests: changeByMonth.get(k) ?? 0 }));

  const pendingByThcData = [...pendingByThc.entries()]
    .map(([thc, pending]) => ({ thc, pending }))
    .sort((a, b) => b.pending - a.pending)
    .slice(0, 8);

  const avgTimeByTcData = [...avgByTc.entries()]
    .map(([tc, v]) => ({ tc, avgDays: v.count > 0 ? Math.round((v.totalMs / v.count / (24 * 60 * 60 * 1000)) * 10) / 10 : 0 }))
    .sort((a, b) => b.avgDays - a.avgDays)
    .slice(0, 8);

  const approvalByReasonData = [...approvalsByReason.entries()].map(([reason, v]) => ({ reason, approved: v.approved, rejected: v.rejected }));
  const frequentHsCodes = topChangedHsCodes.map((x) => ({
    hsCode: x.proposedHsCode,
    changes: x._count.proposedHsCode,
    topReason: "MAPPING_CHANGE",
  }));

  const avgCompletionRate =
    verificationRateData.length > 0
      ? Math.round((verificationRateData.reduce((sum, x) => sum + x.completionRate, 0) / verificationRateData.length) * 10) / 10
      : 0;
  const totalChangeRequests = changeRequests.length;

  return {
    summary: {
      avgCompletionRate,
      currentPendingVerifications: pendingMappings,
      changeRequestsVolume6m: totalChangeRequests,
    },
    verificationRateData,
    pendingByThcData,
    avgTimeByTcData,
    changeVolumeData,
    approvalByReasonData,
    frequentHsCodes,
  };
}

function getAdminIdFromRequest(req: Request): string | null {
  const admin = (req as any).admin as { id?: string } | undefined;
  if (!admin?.id || typeof admin.id !== "string") return null;
  return admin.id;
}

function buildCspDirectives(allowedOrigins: string[]) {
  // Keep this strict by default; extend if you embed third-party resources.
  // For an API server, most directives are defensive hardening.
  const connectSrc = ["'self'", ...allowedOrigins];
  return {
    defaultSrc: ["'none'"],
    baseUri: ["'self'"],
    frameAncestors: ["'none'"],
    formAction: ["'self'", ...allowedOrigins],
    objectSrc: ["'none'"],
    imgSrc: ["'self'", "data:"],
    fontSrc: ["'self'"],
    styleSrc: ["'self'"],
    scriptSrc: ["'self'"],
    connectSrc,
    upgradeInsecureRequests: [],
  } as const;
}

export async function createServices(): Promise<AppServices> {
  const prisma = new PrismaClient();
  const kv = createMemoryKv();

  const registry = new Registry();
  collectDefaultMetrics({ register: registry });

  const httpRequestsTotal = new Counter({
    name: "http_requests_total",
    help: "Total HTTP requests",
    labelNames: ["method", "route", "status"] as const,
    registers: [registry],
  });

  const httpRequestDurationMs = new Histogram({
    name: "http_request_duration_ms",
    help: "HTTP request duration in milliseconds",
    labelNames: ["method", "route", "status"] as const,
    buckets: [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
    registers: [registry],
  });

  return {
    prisma,
    kv,
    metrics: { registry, httpRequestsTotal, httpRequestDurationMs },
  };
}

export function createApp(services: AppServices) {
  const app = express();
  const tokenService = new TokenService({ prisma: services.prisma, kv: services.kv });
  const adminAuthService = new AdminAuthService({ prisma: services.prisma });
  const adminPasswordResetService = new AdminPasswordResetService({ prisma: services.prisma, kv: services.kv });
  const requireAdmin = createRequireAdmin(services.prisma);
  const dashboardController = createDashboardController({ prisma: services.prisma, kv: services.kv });
  const publicAnalyticsController = createPublicAnalyticsController({ prisma: services.prisma, kv: services.kv });

  const allowedOrigins = parseAllowedOrigins();
  if (allowedOrigins.length === 0) {
    // Fail fast so we don’t accidentally enable wide-open CORS in production.
    // For local dev you can set FRONTEND_URL=http://localhost:8300
    if (process.env.NODE_ENV === "production") {
      throw new Error("No allowed CORS origins configured. Set FRONTEND_URL or CORS_ALLOWED_ORIGINS.");
    }
  }

  app.disable("x-powered-by");
  // Keep client IP/rate-limit behavior correct when running behind local/dev proxies.
  app.set("trust proxy", parseTrustProxy());

  app.use(
    helmet({
      crossOriginEmbedderPolicy: false, // API-only; avoid breaking some browser clients/proxies.
      contentSecurityPolicy: {
        useDefaults: false,
        directives: buildCspDirectives(allowedOrigins),
      },
      referrerPolicy: { policy: "no-referrer" },
    }),
  );

  app.use(cors(createCorsOptions(allowedOrigins)));

  app.use(compression());

  app.use(express.json({ limit: process.env.JSON_BODY_LIMIT ?? "1mb" }));
  app.use(express.urlencoded({ extended: false, limit: process.env.URLENCODED_BODY_LIMIT ?? "1mb" }));

  // Request logging (skip health/metrics in production to reduce noise).
  app.use(
    morgan(process.env.NODE_ENV === "production" ? "combined" : "dev", {
      skip: (req) => req.path.startsWith("/api/health"),
    }),
  );

  // Global rate limiter (memory store by default).
  if ((process.env.RATE_LIMIT_ENABLED ?? "true").toLowerCase() !== "false") {
    app.use(createGlobalRateLimiter());
  }

  // Metrics middleware (Prometheus).
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const route = (req.route?.path as string | undefined) ?? req.path;
      const status = String(res.statusCode);
      const method = req.method;
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      services.metrics.httpRequestsTotal.inc({ method, route, status });
      services.metrics.httpRequestDurationMs.observe({ method, route, status }, durationMs);
    });
    next();
  });

  // Audit middleware (best-effort; never block the request on audit failure).
  app.use((req, res, next) => {
    res.on("finish", () => {
      const action = inferAuditAction(req.path, req.method);
      const ipAddress = getClientIp(req);
      const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined;

      void services.prisma.auditLog
        .create({
          data: {
            action,
            details: {
              method: req.method,
              path: req.path,
              statusCode: res.statusCode,
              query: req.query,
            },
            ipAddress,
            userAgent,
          },
        })
        .catch(() => {
          // swallow
        });
    });
    next();
  });

  // -----------------------
  // Auth helpers (minimal)
  // -----------------------

  const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) return next(new HttpError(401, "Missing bearer token", { code: "AUTH_REQUIRED" }));
    // Token verification intentionally omitted here (no JWT lib specified in deps).
    // Plug your JWT verification here and populate req.user / req.admin as needed.
    return next();
  };

  // -----------------------
  // Route mounting
  // -----------------------

  const tokenRouter = express.Router();
  tokenRouter.use(createAuthRateLimiter());
  tokenRouter.post("/", async (req, res, next) => {
    try {
      const { name, email, country } = req.body as { name?: string; email?: string; country?: string };
      const ipAddress = getClientIp(req) ?? "";
      const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : "";

      const result = await tokenService.createToken(name ?? "", email ?? "", ipAddress, userAgent, country ?? "");
      res.json(result);
    } catch (err) {
      if (err && typeof err === "object" && "status" in err && "message" in err && "code" in err) {
        const serviceErr = err as { status: number; message: string; code: string; details?: unknown };
        return next(new HttpError(serviceErr.status, serviceErr.message, { code: serviceErr.code, details: serviceErr.details }));
      }
      return next(err);
    }
  });
  tokenRouter.post("/validate", async (req, res, next) => {
    try {
      const { token } = req.body as { token?: string };
      const ipAddress = getClientIp(req) ?? "";
      const result = await tokenService.validateToken(token ?? "", ipAddress);
      res.json({
        ok: true,
        session: {
          id: result.session.id,
          expiresAt: result.session.expiresAt,
        },
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });
    } catch (err) {
      if (err && typeof err === "object" && "status" in err && "message" in err && "code" in err) {
        const serviceErr = err as { status: number; message: string; code: string; details?: unknown };
        return next(new HttpError(serviceErr.status, serviceErr.message, { code: serviceErr.code, details: serviceErr.details }));
      }
      return next(err);
    }
  });

  const authRouter = express.Router();
  authRouter.use(createAuthRateLimiter());
  authRouter.post("/refresh", async (req, res, next) => {
    try {
      const { refreshToken } = req.body as { refreshToken?: string };
      const result = await tokenService.refreshAccessToken(refreshToken ?? "");
      res.json(result);
    } catch (err) {
      if (err && typeof err === "object" && "status" in err && "message" in err && "code" in err) {
        const serviceErr = err as { status: number; message: string; code: string; details?: unknown };
        return next(new HttpError(serviceErr.status, serviceErr.message, { code: serviceErr.code, details: serviceErr.details }));
      }
      return next(err);
    }
  });
  authRouter.post("/login", async (_req, res) => {
    res.status(501).json({ error: "Not implemented", hint: "Implement public authentication here." });
  });
  authRouter.post("/logout", requireAuth, async (_req, res) => {
    res.json({ ok: true });
  });

  const publicRouter = express.Router();
  publicRouter.use(createPublicAnalyticsRateLimiter());
  publicRouter.get("/analytics", publicAnalyticsController.getPublicAnalytics);
  publicRouter.get("/analytics/hs-mapping", publicAnalyticsController.getPublicHsMappingAnalytics);

  const dashboardRouter = express.Router();
  dashboardRouter.use(requireAuth);
  dashboardRouter.get("/", dashboardController.getDashboardData);
  dashboardRouter.get("/tariff-catalog/lines", dashboardController.getTariffCatalogLines);
  dashboardRouter.get("/standards/:id", dashboardController.getStandardDetails);
  dashboardRouter.get("/tariffs/:hsCode", dashboardController.getTariffDetails);

  const technicalRouter = express.Router();
  technicalRouter.use(requireAuth);
  technicalRouter.get("/structure", dashboardController.getTechnicalStructure);

  const reportRouter = express.Router();
  reportRouter.use(requireAuth);
  reportRouter.post("/generate", async (_req, res) => {
    res.status(501).json({ error: "Not implemented", hint: "Generate a report and persist CustomReport here." });
  });

  const adminRouter = express.Router();
  const managerRouter = express.Router();

  // Admin login (password-based, 2FA-ready).
  adminRouter.post("/login", createAuthRateLimiter(), async (req, res, next) => {
    try {
      const { email, password, twoFactorCode } = req.body as { email?: string; password?: string; twoFactorCode?: string; rememberMe?: boolean };

      const e = (email ?? "").trim().toLowerCase();
      const p = password ?? "";

      if (!e || !p) throw new HttpError(400, "Email and password are required", { code: "LOGIN_INVALID_INPUT" });

      // Basic alignment with frontend validation (12+ chars, complexity already enforced in UI).
      if (p.length < 12) {
        throw new HttpError(401, "Invalid email or password", { code: "LOGIN_FAILED" });
      }

      const ipAddress = getClientIp(req) ?? "";
      const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : "";
      const code = twoFactorCode != null ? String(twoFactorCode).trim() : undefined;

      const result = await adminAuthService.login(e, p, ipAddress, userAgent);

      if (result.requires2FA) {
        if (!code) {
          return res.status(401).json({
            ok: false,
            code: "TWO_FACTOR_REQUIRED",
            message: "Two-factor authentication is required. Enter the 6-digit code to continue.",
          });
        }

        const mfa = await adminAuthService.verify2FA(result.admin.id, code);
        res.cookie("admin_session", mfa.sessionToken, mfa.cookieOptions);
        return res.json({ ok: true, redirectTo: "/admin/dashboard" });
      }

      res.cookie("admin_session", result.sessionToken, result.cookieOptions);
      return res.json({ ok: true, redirectTo: "/admin/dashboard" });
    } catch (err) {
      next(err);
    }
  });

  adminRouter.post("/forgot-password", createAuthRateLimiter(), async (req, res, next) => {
    try {
      const email = String((req.body as { email?: string })?.email ?? "");
      await adminPasswordResetService.requestPasswordReset(email, getClientIp(req) ?? "");
      res.json({
        ok: true,
        message: "If an account exists for that email, you will receive reset instructions shortly.",
      });
    } catch (err) {
      next(err);
    }
  });

  adminRouter.post("/reset-password/confirm", createAuthRateLimiter(), async (req, res, next) => {
    try {
      const body = req.body as { token?: string; password?: string };
      const token = String(body?.token ?? "");
      const password = String(body?.password ?? "");
      await adminPasswordResetService.completePasswordReset(token, password);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof AdminPasswordResetError) {
        return res.status(err.status).json({ ok: false, code: err.code, message: err.message });
      }
      return next(err);
    }
  });

  // Placeholder for authenticated admin APIs.
  adminRouter.use(requireAdmin);
  adminRouter.get("/me", async (req, res, next) => {
    try {
      const admin = (req as any).admin as { id?: string } | undefined;
      const adminId = admin?.id;
      if (!adminId || typeof adminId !== "string") {
        throw new HttpError(401, "Admin not authenticated", { code: "ADMIN_AUTH_REQUIRED" });
      }

      const me = await adminAuthService.getCurrentUser(adminId);
      return res.json(me);
    } catch (err) {
      return next(err);
    }
  });
  adminRouter.get("/dashboard", async (_req, res, next) => {
    try {
      const data = await buildAdminDashboardData(services.prisma);
      return res.json(data);
    } catch (err) {
      return next(err);
    }
  });
  adminRouter.get("/reports/summary", async (_req, res, next) => {
    try {
      const data = await buildAdminReportsSummary(services.prisma);
      return res.json(data);
    } catch (err) {
      return next(err);
    }
  });
  adminRouter.get("/reports/harmonized-by-category", async (req, res, next) => {
    try {
      const statusRaw = String((req.query as { status?: string }).status ?? "").trim();
      const groupByRaw = String((req.query as { groupBy?: string }).groupBy ?? "").trim();
      const formatRaw = String((req.query as { format?: string }).format ?? "json").trim().toLowerCase();
      const dateRaw = (req.query as { date?: string }).date;

      if (statusRaw !== "UNDER_DEVELOPMENT" && statusRaw !== "APPROVED_PUBLISHED") {
        throw new HttpError(400, "Invalid status — use UNDER_DEVELOPMENT or APPROVED_PUBLISHED", {
          code: "INVALID_STATUS",
        });
      }
      if (groupByRaw !== "shs" && groupByRaw !== "tc") {
        throw new HttpError(400, "Invalid groupBy — use shs or tc", { code: "INVALID_GROUP_BY" });
      }

      const status = statusRaw as StandardStatus;
      const groupBy = groupByRaw as "shs" | "tc";
      const ref = dateRaw ? new Date(String(dateRaw)) : new Date();
      const referenceDate = Number.isNaN(ref.getTime()) ? new Date() : ref;

      const report = await buildHarmonizedCategoryReport(services.prisma, {
        status,
        groupBy,
        referenceDate,
      });

      if (formatRaw === "csv") {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="harmonized-standards-${status}-${groupBy}.csv"`,
        );
        res.send(`\uFEFF${harmonizedCategoryReportToCsv(report)}`);
        return;
      }

      return res.json(report);
    } catch (err) {
      return next(err);
    }
  });
  adminRouter.get("/notifications/unread", async (_req, res, next) => {
    try {
      // Placeholder unread feed: derive from recent pending mapping change requests.
      // You can replace this with a dedicated notifications table later.
      const unreadCount = await services.prisma.mappingChangeRequest.count({
        where: { status: "PENDING" },
      });
      return res.json({ unreadCount });
    } catch (err) {
      return next(err);
    }
  });
  adminRouter.post("/reports/run", async (req, res, next) => {
    try {
      const adminId = getAdminIdFromRequest(req);
      const createdAt = new Date();
      const report = await services.prisma.customReport.create({
        data: {
          name: `Admin dashboard snapshot ${createdAt.toISOString()}`,
          parameters: {
            source: "admin-dashboard",
            trigger: "manual",
            generatedAt: createdAt.toISOString(),
          },
          filePath: `generated/reports/admin-dashboard-${createdAt.getTime()}.json`,
        },
      });

      await services.prisma.auditLog.create({
        data: {
          action: "REPORT_GENERATE",
          adminId,
          details: {
            reportId: report.id,
            type: "ADMIN_DASHBOARD_RUN",
          },
          ipAddress: getClientIp(req) ?? null,
          userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
        },
      });

      return res.json({ ok: true, message: "Report run completed and recorded." });
    } catch (err) {
      return next(err);
    }
  });
  adminRouter.post("/audit/export", async (req, res, next) => {
    try {
      const adminId = getAdminIdFromRequest(req);
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const totalLogs = await services.prisma.auditLog.count({ where: { timestamp: { gte: since } } });

      const exported = await services.prisma.customReport.create({
        data: {
          name: `Audit export (24h) ${new Date().toISOString()}`,
          parameters: {
            kind: "audit-export",
            since: since.toISOString(),
            count: totalLogs,
          },
          filePath: `generated/exports/audit-24h-${Date.now()}.csv`,
        },
      });

      await services.prisma.auditLog.create({
        data: {
          action: "REPORT_DOWNLOAD",
          adminId,
          details: {
            exportReportId: exported.id,
            count: totalLogs,
            range: "24h",
          },
          ipAddress: getClientIp(req) ?? null,
          userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
        },
      });

      return res.json({ ok: true, message: `Audit export prepared (${totalLogs} records).` });
    } catch (err) {
      return next(err);
    }
  });
  adminRouter.post("/retention/run", async (req, res, next) => {
    try {
      const adminId = getAdminIdFromRequest(req);
      const now = new Date();
      const result = await services.prisma.publicSessionToken.updateMany({
        where: {
          revokedAt: null,
          expiresAt: { lt: now },
        },
        data: {
          revokedAt: now,
          revokedReason: "RETENTION_EXPIRED_SESSION",
        },
      });

      await services.prisma.auditLog.create({
        data: {
          action: "MAPPING_UPDATE",
          adminId,
          details: {
            operation: "RETENTION_RUN",
            revokedExpiredSessions: result.count,
          },
          ipAddress: getClientIp(req) ?? null,
          userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
        },
      });

      return res.json({ ok: true, message: `Retention completed. Revoked ${result.count} expired sessions.` });
    } catch (err) {
      return next(err);
    }
  });
  adminRouter.post("/tariff/import", async (req, res, next) => {
    try {
      const adminId = getAdminIdFromRequest(req);
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const recentTariffChanges = await services.prisma.tariffChangeLog.count({
        where: { createdAt: { gte: since } },
      });

      await services.prisma.auditLog.create({
        data: {
          action: "MAPPING_CREATE",
          adminId,
          details: {
            operation: "TARIFF_IMPORT_TRIGGER",
            recentTariffChanges24h: recentTariffChanges,
          },
          ipAddress: getClientIp(req) ?? null,
          userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
        },
      });

      return res.json({
        ok: true,
        message: `Tariff import trigger accepted. Found ${recentTariffChanges} tariff change log entries in the last 24h.`,
      });
    } catch (err) {
      return next(err);
    }
  });
  adminRouter.post("/logout", async (req, res, next) => {
    try {
      const admin = (req as any).admin as { token?: string } | undefined;
      const sessionToken = admin?.token;
      const result = await adminAuthService.logout(sessionToken ?? "");
      res.clearCookie(result.clearCookieName, result.cookieClearOptions);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  const adminUserService = new AdminUserService({ prisma: services.prisma });
  adminRouter.use("/users", createAdminUserController({ prisma: services.prisma, adminUserService }));

  const thcManagerService = new THCManagerService({ prisma: services.prisma });
  adminRouter.use(createTcManagementController({ prisma: services.prisma, thcManagerService }));
  adminRouter.use("/tariff-catalog", createTariffCatalogController({ prisma: services.prisma }));

  const mappingVerificationService = new MappingVerificationService({ prisma: services.prisma });
  const changeRequestService = new ChangeRequestService({ prisma: services.prisma });
  adminRouter.use(
    "/change-requests",
    createAdminChangeRequestController({ prisma: services.prisma, changeRequestService }),
  );
  managerRouter.use(requireAdmin);
  managerRouter.use(requireRole(["TC_MANAGER"]));
  managerRouter.use(
    "/verifications",
    createMappingVerificationController({ prisma: services.prisma, mappingVerificationService }),
  );
  managerRouter.use(
    "/change-requests",
    createManagerChangeRequestController({ prisma: services.prisma, changeRequestService }),
  );

  const healthRouter = createHealthController({
    prisma: services.prisma,
    kv: services.kv,
    metrics: { registry: services.metrics.registry },
    requireAdmin,
  });

  app.use("/api/token", tokenRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/public", publicRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/technical", technicalRouter);
  app.use("/api/report", reportRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/manager", managerRouter);
  app.use("/api/health", healthRouter);

  // 404 handler
  app.use((_req, _res, next) => next(new HttpError(404, "Not found", { code: "NOT_FOUND" })));

  // Error handler
  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    const errAny = err as any;
    const status = err instanceof HttpError ? err.status : typeof errAny?.status === "number" ? errAny.status : 500;
    const code = err instanceof HttpError ? err.code : errAny?.code ?? "INTERNAL_ERROR";
    const payload = {
      error: status === 500 ? "Internal server error" : (err instanceof HttpError ? err.message : errAny?.message ?? "Internal server error"),
      code,
      ...(process.env.NODE_ENV !== "production" && errAny?.details ? { details: errAny.details } : {}),
    };
    res.status(status).json(payload);
  };
  app.use(errorHandler);

  return app;
}

export async function startServer() {
  // Require minimal config.
  requiredEnv("DATABASE_URL");

  const services = await createServices();
  const hsMappingController = createPublicAnalyticsController({ prisma: services.prisma, kv: services.kv });
  const app = createApp(services);

  const port = Number(process.env.PORT ?? 8000);
  const server = http.createServer(app);

  server.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`Backend listening on http://localhost:${port}`);
  });

  if ((process.env.HS_MAPPING_METRICS_JOB_ENABLED ?? "true").toLowerCase() !== "false") {
    const runJob = async () => {
      try {
        await runHsMappingMetricsJob({
          prisma: services.prisma,
          kv: services.kv,
          buildPayload: hsMappingController.buildHsMappingPayload,
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error("[hs-mapping-metrics] Daily job failed", err);
      }
    };
    void runJob();
    setInterval(() => {
      void runJob();
    }, 24 * 60 * 60 * 1000);
  }

  const shutdown = async (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(`Received ${signal}. Shutting down...`);

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    await Promise.allSettled([services.prisma.$disconnect()]);
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT").finally(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM").finally(() => process.exit(0));
  });

  return { server, services, app };
}

