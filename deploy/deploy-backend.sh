#!/usr/bin/env bash
# Deploy Backend EC2 (apps/api :3001 in PM2 fork mode)
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

if [ -d .git ]; then
  git rev-parse HEAD > .last_deployed_commit_backend || true
  git pull --ff-only origin main
fi

if [ ! -f apps/api/.env ]; then
  echo "ERROR: apps/api/.env must exist before building."
  exit 1
fi

echo "=== Installing dependencies ==="
npm ci

echo "=== Generating Prisma client & building apps/api ==="
npm run build --workspace=api

echo "=== Reloading PM2 Backend process (fork mode) ==="
pm2 startOrReload ecosystem.config.js --only kandy-api --update-env
pm2 save

echo "=== Verifying Backend /api/health ==="
sleep 3
curl -fsS http://127.0.0.1:3001/api/health
echo ""
