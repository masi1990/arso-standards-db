CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS metrics_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  metric_date DATE NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  approved_unmapped_count INTEGER NOT NULL,
  execution_ms INTEGER NOT NULL,
  status TEXT NOT NULL,
  alert_triggered BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_metrics_history_metric_date
  ON metrics_history (metric_date DESC);
