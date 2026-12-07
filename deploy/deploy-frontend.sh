#!/usr/bin/env bash
# Deploy Frontend EC2 (apps/web :3000 + apps/admin :3002)
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

if [ -d .git ]; then
  git rev-parse HEAD > .last_deployed_commit_frontend || true
  git pull --ff-only origin main
fi

if [ ! -f apps/web/.env ] || [ ! -f apps/admin/.env ]; then
  echo "ERROR: apps/web/.env and apps/admin/.env must exist before building."
  exit 1
fi

set -a
source apps/web/.env
set +a

echo "=== Installing dependencies ==="
npm ci

echo "=== Building apps/web and apps/admin ==="
npm run build --workspace=web
npm run build --workspace=admin

echo "=== Reloading PM2 Frontend processes ==="
pm2 startOrReload ecosystem.config.js --only kandy-web,kandy-admin --update-env
pm2 save

echo "=== Verifying Frontend health ==="
sleep 3
curl -fsS -I http://127.0.0.1:3000 >/dev/null && echo "kandy-web (:3000) OK"
curl -fsS -I http://127.0.0.1:3002 >/dev/null && echo "kandy-admin (:3002) OK"
