import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

import type { NextFunction, Request, Response, Router } from "express";
import express from "express";
import type { PrismaClient } from "@prisma/client";
import { Gauge, type Registry } from "prom-client";
import { HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";

type RedisLike = {
  isOpen: boolean;
  ping: () => Promise<string>;
};

export type HealthControllerDeps = {
  prisma: PrismaClient;
  redis: RedisLike;
  metrics: {
    registry: Registry;
  };
  requireAdmin: (req: Request, res: Response, next: NextFunction) => void;
};

type ComponentCheck = {
  ok: boolean;
  message?: string;
  latencyMs?: number;
  details?: Record<string, unknown>;
};

type BasicHealthResponse = {
  ok: true;
  status: "ok";
  timestamp: string;
};

type DetailedHealthResponse = {
  ok: boolean;
  status: "ok" | "degraded";
  timestamp: string;
  uptimeSeconds: number;
  version: {
    service: string;
    version: string;
    node: string;
    env: string;
  };
  memory: {
    rssBytes: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
    externalBytes: number;
    arrayBuffersBytes: number;
    osTotalBytes: number;
    osFreeBytes: number;
  };
  disk?: {
    path: string;
    ok: boolean;
    freeBytes?: number;
    totalBytes?: number;
    usedBytes?: number;
    freePct?: number;
    message?: string;
  };
  components: {
    database: ComponentCheck;
    redis: ComponentCheck;
    s3: ComponentCheck;
    migrations: ComponentCheck;
  };
};

type ReadyHealthResponse = {
  ok: boolean;
  acceptingTraffic: boolean;
  timestamp: string;
  checks: {
    database: ComponentCheck;
    migrations: ComponentCheck;
  };
};

type LiveHealthResponse = {
  ok: true;
  timestamp: string;
  pid: number;
  uptimeSeconds: number;
};

function nowIso() {
  return new Date().toISOString();
}

function acceptingTraffic(): boolean {
  const v = (process.env.ACCEPTING_TRAFFIC ?? "true").toLowerCase().trim();
  return v !== "false" && v !== "0" && v !== "no";
}

function msSince(started: bigint) {
  return Number(process.hrtime.bigint() - started) / 1_000_000;
}

function getOrCreateGauge(registry: Registry, name: string, help: string, labelNames: readonly string[]) {
  const existing = registry.getSingleMetric(name);
  if (existing) return existing as unknown as Gauge<string>;
  const g = new Gauge({ name, help, labelNames, registers: [registry] });
  return g;
}

async function checkDatabase(prisma: PrismaClient): Promise<ComponentCheck> {
  const started = process.hrtime.bigint();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, latencyMs: msSince(started) };
  } catch (e) {
    return { ok: false, latencyMs: msSince(started), message: e instanceof Error ? e.message : "DB check failed" };
  }
}

async function checkRedis(redis: RedisLike): Promise<ComponentCheck> {
  const started = process.hrtime.bigint();
  try {
    const pong = await redis.ping();
    return { ok: pong === "PONG", latencyMs: msSince(started), message: pong === "PONG" ? undefined : `Unexpected PING response: ${pong}` };
  } catch (e) {
    return { ok: false, latencyMs: msSince(started), message: e instanceof Error ? e.message : "Redis check failed" };
  }
}

async function checkS3(): Promise<ComponentCheck> {
  const started = process.hrtime.bigint();
  const bucket = (process.env.S3_BUCKET ?? "").trim();
  const region = (process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "").trim() || "us-east-1";

  if (!bucket) {
    return { ok: true, latencyMs: msSince(started), message: "S3 check skipped (S3_BUCKET not set)" };
  }

  try {
    const client = new S3Client({
      region,
      endpoint: process.env.S3_ENDPOINT ? String(process.env.S3_ENDPOINT) : undefined,
      forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? "").toLowerCase() === "true",
    });
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return { ok: true, latencyMs: msSince(started), details: { bucket, region } };
  } catch (e) {
    return {
      ok: false,
      latencyMs: msSince(started),
      message: e instanceof Error ? e.message : "S3 check failed",
      details: { bucket, region },
    };
  }
}

type MigrationRow = {
  migration_name: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
  started_at?: Date | null;
};

async function checkMigrations(prisma: PrismaClient): Promise<ComponentCheck> {
  const started = process.hrtime.bigint();
  try {
    // Prisma uses `_prisma_migrations` for relational databases.
    const rows = (await prisma.$queryRaw<
      MigrationRow[]
    >`SELECT migration_name, finished_at, rolled_back_at, started_at FROM _prisma_migrations ORDER BY started_at DESC`) as MigrationRow[];

    const pending = rows.filter((r) => r.finished_at == null && r.rolled_back_at == null);
    const rolledBack = rows.filter((r) => r.rolled_back_at != null);

    if (pending.length > 0) {
      return {
        ok: false,
        latencyMs: msSince(started),
        message: "Pending database migrations",
        details: { pending: pending.map((p) => p.migration_name).slice(0, 10) },
      };
    }

    return {
      ok: true,
      latencyMs: msSince(started),
      details: {
        count: rows.length,
        rolledBackCount: rolledBack.length,
        latest: rows[0]?.migration_name ?? null,
      },
    };
  } catch (e) {
    return { ok: false, latencyMs: msSince(started), message: e instanceof Error ? e.message : "Migration check failed" };
  }
}

async function checkDisk(): Promise<DetailedHealthResponse["disk"] | undefined> {
  const diskPath = (process.env.DISK_CHECK_PATH ?? "").trim() || process.cwd();
  try {
    // Node 18+ supports statfs; Node 22 is fine.
    const stat = await fs.statfs(diskPath);
    const total = stat.bsize * stat.blocks;
    const free = stat.bsize * stat.bavail;
    const used = Math.max(0, total - free);
    const freePct = total > 0 ? (free / total) * 100 : undefined;

    const minFreePct = Number(process.env.DISK_MIN_FREE_PCT ?? 5);
    const ok = freePct == null ? true : freePct >= minFreePct;

    return {
      path: diskPath,
      ok,
      freeBytes: free,
      totalBytes: total,
      usedBytes: used,
      freePct,
      message: ok ? undefined : `Low disk space (< ${minFreePct}% free)`,
    };
  } catch (e) {
    return {
      path: diskPath,
      ok: false,
      message: e instanceof Error ? e.message : "Disk check failed",
    };
  }
}

async function readVersionInfo(): Promise<{ service: string; version: string }> {
  try {
    // Best-effort: read backend/package.json from cwd or nearest known location.
    // In dev, cwd may be /backend; in prod it might be project root.
    const candidates = [
      path.join(process.cwd(), "package.json"),
      path.join(process.cwd(), "backend", "package.json"),
    ];
    for (const p of candidates) {
      const raw = await fs.readFile(p, "utf8").catch(() => null);
      if (!raw) continue;
      const json = JSON.parse(raw) as { name?: string; version?: string };
      if (json?.name && json?.version) return { service: json.name, version: json.version };
    }
  } catch {
    // ignore
  }
  return { service: "backend", version: "unknown" };
}

export function createHealthController(deps: HealthControllerDeps): Router {
  const router = express.Router();

  const healthGauge = getOrCreateGauge(
    deps.metrics.registry,
    "healthcheck_up",
    "Healthcheck status (1=ok, 0=fail)",
    ["check"] as const,
  );

  router.get("/", async (_req, res: Response<BasicHealthResponse>) => {
    healthGauge.labels("basic").set(1);
    return res.status(200).json({ ok: true, status: "ok", timestamp: nowIso() });
  });

  router.get("/live", async (_req, res: Response<LiveHealthResponse>) => {
    healthGauge.labels("live").set(1);
    return res.status(200).json({
      ok: true,
      timestamp: nowIso(),
      pid: process.pid,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  router.get("/ready", async (_req, res: Response<ReadyHealthResponse>) => {
    const trafficOk = acceptingTraffic();

    const [db, mig] = await Promise.all([checkDatabase(deps.prisma), checkMigrations(deps.prisma)]);
    healthGauge.labels("db").set(db.ok ? 1 : 0);
    healthGauge.labels("migrations").set(mig.ok ? 1 : 0);

    const ok = trafficOk && db.ok && mig.ok;
    healthGauge.labels("ready").set(ok ? 1 : 0);

    return res.status(ok ? 200 : 503).json({
      ok,
      acceptingTraffic: trafficOk,
      timestamp: nowIso(),
      checks: { database: db, migrations: mig },
    });
  });

  router.get(
    "/detailed",
    deps.requireAdmin,
    async (_req, res: Response<DetailedHealthResponse>) => {
      const [db, r, s3, mig, disk, ver] = await Promise.all([
        checkDatabase(deps.prisma),
        checkRedis(deps.redis),
        checkS3(),
        checkMigrations(deps.prisma),
        checkDisk(),
        readVersionInfo(),
      ]);

      healthGauge.labels("db").set(db.ok ? 1 : 0);
      healthGauge.labels("redis").set(r.ok ? 1 : 0);
      healthGauge.labels("s3").set(s3.ok ? 1 : 0);
      healthGauge.labels("migrations").set(mig.ok ? 1 : 0);

      const memory = process.memoryUsage();
      const ok = db.ok && r.ok && s3.ok && mig.ok && (disk?.ok ?? true);
      const status: DetailedHealthResponse["status"] = ok ? "ok" : "degraded";

      healthGauge.labels("detailed").set(ok ? 1 : 0);

      return res.status(ok ? 200 : 503).json({
        ok,
        status,
        timestamp: nowIso(),
        uptimeSeconds: Math.floor(process.uptime()),
        version: {
          service: ver.service,
          version: ver.version,
          node: process.version,
          env: process.env.NODE_ENV ?? "unknown",
        },
        memory: {
          rssBytes: memory.rss,
          heapUsedBytes: memory.heapUsed,
          heapTotalBytes: memory.heapTotal,
          externalBytes: memory.external,
          arrayBuffersBytes: memory.arrayBuffers,
          osTotalBytes: os.totalmem(),
          osFreeBytes: os.freemem(),
        },
        disk,
        components: {
          database: db,
          redis: r,
          s3,
          migrations: mig,
        },
      });
    },
  );

  router.get("/metrics", async (_req, res) => {
    res.setHeader("Content-Type", deps.metrics.registry.contentType);
    res.send(await deps.metrics.registry.metrics());
  });

  return router;
}

