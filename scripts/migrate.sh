#!/usr/bin/env bash
set -euo pipefail

# Prisma migration helper for this repo.
#
# Usage:
#   ./scripts/migrate.sh dev
#   ./scripts/migrate.sh dev --reset
#   ./scripts/migrate.sh prod
#
# Expectations:
# - DATABASE_URL is set in the environment (or via your shell/.env loader)
# - Prisma schema lives at: prisma/schema.prisma
# - Seed command is configured in backend/package.json ("prisma.seed")

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="${ROOT_DIR}/backend"

MODE="${1:-}"
FLAG="${2:-}"

if [[ -z "${MODE}" ]]; then
  echo "Missing mode. Use: dev|prod"
  exit 2
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is not set."
  echo "Tip: export DATABASE_URL=postgresql://user:pass@host:8079/db?schema=public"
  exit 2
fi

cd "${BACKEND_DIR}"

run_prisma() {
  # Prisma config is defined in backend/prisma.config.ts (points to root schema/migrations).
  npx prisma "$@"
}

seed_if_configured() {
  # Prisma db seed runs only if a seed command is configured OR --command is provided.
  # We configured it in backend/package.json, but keep this defensive.
  if node -e "const p=require('./package.json'); process.exit(p.prisma?.seed?0:1)"; then
    echo "Running seed..."
    run_prisma db seed
  else
    echo "Skipping seed: no prisma.seed configured in backend/package.json"
  fi
}

case "${MODE}" in
  dev)
    if [[ "${FLAG}" == "--reset" ]]; then
      echo "Dev reset: dropping DB + re-applying migrations..."
      run_prisma migrate reset --force
    else
      echo "Dev migrate: creating/applying migration from schema..."
      # If there are no migrations yet, this creates the initial migration.
      # If migrations exist, it creates the next migration (dev only).
      run_prisma migrate dev --name init
    fi

    echo "Generating Prisma client..."
    run_prisma generate

    seed_if_configured
    ;;

  prod)
    # Safety checks to avoid accidental destructive operations in production.
    if [[ "${FLAG}" == "--reset" ]]; then
      echo "Refusing to reset in production mode."
      exit 2
    fi

    if [[ "${NODE_ENV:-}" != "production" ]]; then
      echo "Refusing to run prod migrations unless NODE_ENV=production."
      exit 2
    fi

    echo "Prod deploy: applying existing migrations only (no schema drift)."
    run_prisma migrate deploy

    echo "Generating Prisma client..."
    run_prisma generate

    seed_if_configured
    ;;

  *)
    echo "Unknown mode: ${MODE}. Use: dev|prod"
    exit 2
    ;;
esac

echo "Done."

