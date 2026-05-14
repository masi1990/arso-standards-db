import type { PrismaClient } from "@prisma/client";

import type { MemoryKv } from "../lib/memoryKv.js";
import type { PublicHsMappingAnalyticsResponse } from "../controllers/publicAnalytics.controller.js";

type Deps = {
  prisma: PrismaClient;
  kv: MemoryKv;
  buildPayload: () => Promise<PublicHsMappingAnalyticsResponse>;
};

const CACHE_KEY = "public:analytics:hs-mapping:daily-snapshot:v1";

async function ensureTable(prisma: PrismaClient) {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS metrics_history (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      metric_date DATE NOT NULL UNIQUE,
      payload JSONB NOT NULL,
      approved_unmapped_count INTEGER NOT NULL,
      execution_ms INTEGER NOT NULL,
      status TEXT NOT NULL,
      alert_triggered BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
}

export async function runHsMappingMetricsJob(deps: Deps): Promise<void> {
  const started = Date.now();
  const { prisma, kv, buildPayload } = deps;
  await ensureTable(prisma);

  try {
    const payload = await buildPayload();
    const approvedUnmapped = payload.metrics.approved.unmapped;
    const todayIso = new Date().toISOString().slice(0, 10);

    const previousRows = (await prisma.$queryRawUnsafe(`
      SELECT approved_unmapped_count
      FROM metrics_history
      WHERE metric_date < CURRENT_DATE
      ORDER BY metric_date DESC
      LIMIT 1
    `)) as Array<{ approved_unmapped_count: number }>;

    const previousApprovedUnmapped = previousRows[0]?.approved_unmapped_count ?? null;
    const increaseRatio =
      previousApprovedUnmapped && previousApprovedUnmapped > 0
        ? (approvedUnmapped - previousApprovedUnmapped) / previousApprovedUnmapped
        : 0;
    const alertTriggered = increaseRatio > 0.05;

    const executionMs = Date.now() - started;
    await prisma.$executeRawUnsafe(
      `
        INSERT INTO metrics_history
          (metric_date, payload, approved_unmapped_count, execution_ms, status, alert_triggered)
        VALUES ($1::date, $2::jsonb, $3::int, $4::int, $5::text, $6::boolean)
        ON CONFLICT (metric_date)
        DO UPDATE SET
          payload = EXCLUDED.payload,
          approved_unmapped_count = EXCLUDED.approved_unmapped_count,
          execution_ms = EXCLUDED.execution_ms,
          status = EXCLUDED.status,
          alert_triggered = EXCLUDED.alert_triggered
      `,
      todayIso,
      JSON.stringify(payload),
      approvedUnmapped,
      executionMs,
      "SUCCESS",
      alertTriggered,
    );

    await prisma.$executeRawUnsafe(`
      DELETE FROM metrics_history
      WHERE metric_date < CURRENT_DATE - INTERVAL '30 days'
    `);

    await kv.set(CACHE_KEY, JSON.stringify(payload), { EX: 24 * 60 * 60 }).catch(() => {});

    if (alertTriggered) {
      // eslint-disable-next-line no-console
      console.warn(
        `[hs-mapping-metrics] Alert: approved unmapped increased by ${(increaseRatio * 100).toFixed(1)}% (prev=${previousApprovedUnmapped}, current=${approvedUnmapped})`,
      );
    }
  } catch (error) {
    const executionMs = Date.now() - started;
    await prisma.$executeRawUnsafe(
      `
        INSERT INTO metrics_history
          (metric_date, payload, approved_unmapped_count, execution_ms, status, alert_triggered)
        VALUES (CURRENT_DATE, '{}'::jsonb, 0, $1::int, $2::text, false)
        ON CONFLICT (metric_date)
        DO UPDATE SET
          execution_ms = EXCLUDED.execution_ms,
          status = EXCLUDED.status
      `,
      executionMs,
      "FAILED",
    );
    throw error;
  }
}
