/**
 * PM2 — ARSO Standards DB only (new deployment names; do not reuse for Scorecard / ACAP).
 *
 * Server port map:
 *   Scorecard     → 3000  (other PM2 / other repo)
 *   ACAP          → 4000  (other PM2 / other repo)
 *   arso-standards-api  → 8000  (Express API — this repo, backend/.env PORT)
 *   arso-standards-web  → 8010  (Next.js — IIS reverse-proxies here)
 *
 * API uses an in-process KV store (memory) for caching and token rate windows.
 *
 * Run: npm run pm2:start
 * After changes: npm run pm2:save
 *
 * If you still have old processes named arso-backend / arso-frontend, remove them once:
 *   scripts\pm2.cmd delete arso-backend arso-frontend
 */
const path = require("node:path");

const root = __dirname;
const nextCli = path.join(root, "node_modules/next/dist/bin/next");

/** Next.js production port (must match iis/web.config and frontend/package.json). */
const ARSO_WEB_PORT = "8010";

module.exports = {
  apps: [
    {
      name: "arso-standards-api",
      cwd: path.join(root, "backend"),
      script: "dist/index.js",
      interpreter: "node",
      env: { NODE_ENV: "production", PORT: "8000" },
      autorestart: true,
      max_restarts: 50,
      min_uptime: "10s",
      exp_backoff_restart_delay: 200,
    },
    {
      name: "arso-standards-web",
      cwd: path.join(root, "frontend"),
      script: "node",
      args: [nextCli, "start", "-p", ARSO_WEB_PORT, "-H", "0.0.0.0"],
      env: { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", PORT: ARSO_WEB_PORT },
      autorestart: true,
      max_restarts: 50,
      min_uptime: "10s",
      exp_backoff_restart_delay: 200,
    },
  ],
};
