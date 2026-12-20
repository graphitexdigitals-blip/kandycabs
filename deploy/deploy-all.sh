#!/usr/bin/env bash
# Single-Instance All-in-One Deploy Script for KANDY CABS (both kandy-dev and kandy-prod)
# Hosts apps/api (:3001 + /ws), apps/web (:3000), and apps/admin (:3002) on ONE EC2 instance.
#
# Usage:
#   bash deploy/deploy-all.sh              # pull origin/main, build sequentially, reload PM2
#   bash deploy/deploy-all.sh --install    # force npm install even if lockfile unchanged
#   bash deploy/deploy-all.sh main --skip-web   # skip rebuilding web when only api/admin changed
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

BRANCH="main"
FORCE_INSTALL=0
SKIP_WEB=0
SKIP_ADMIN=0
SKIP_API=0

for arg in "$@"; do
  case "$arg" in
    --install) FORCE_INSTALL=1 ;;
    --skip-web) SKIP_WEB=1 ;;
    --skip-admin) SKIP_ADMIN=1 ;;
    --skip-api) SKIP_API=1 ;;
    *) BRANCH="$arg" ;;
  esac
done

echo "=== 1. Checking .env files ==="
for envfile in apps/api/.env apps/web/.env apps/admin/.env; do
  if [ ! -f "$envfile" ]; then
    echo "ERROR: $envfile must exist before building."
    exit 1
  fi
done

echo "=== 2. Pulling latest code ($BRANCH) ==="
PREV_COMMIT=""
if [ -d .git ]; then
  PREV_COMMIT="$(git rev-parse HEAD || true)"
  echo "$PREV_COMMIT" > .last_deployed_commit_all || true
  git pull --ff-only origin "$BRANCH"
fi

echo "=== 3. Checking dependencies ==="
NEED_INSTALL=$FORCE_INSTALL
if [ ! -d node_modules ]; then
  NEED_INSTALL=1
elif [ -n "$PREV_COMMIT" ] && git diff --name-only "$PREV_COMMIT" HEAD | grep -Eq '(^package(-lock)?\.json$|^apps/.*/package\.json$|^packages/.*/package\.json$)'; then
  NEED_INSTALL=1
fi

if [ "$NEED_INSTALL" -eq 1 ]; then
  echo "Installing dependencies (npm install)..."
  npm install
else
  echo "No package changes detected — skipping npm install."
fi

# Give Next.js builds safe heap room on t3.micro/t3.small (uses swapfile)
export NODE_OPTIONS="--max-old-space-size=1536"

if [ "$SKIP_API" -eq 0 ]; then
  echo "=== 4a. Building apps/api (Prisma + Next.js + WS server) ==="
  npm run build --workspace=api
fi

if [ "$SKIP_WEB" -eq 0 ]; then
  echo "=== 4b. Building apps/web ==="
  (
    set -a
    source apps/web/.env
    set +a
    npm run build --workspace=web
  )
fi

if [ "$SKIP_ADMIN" -eq 0 ]; then
  echo "=== 4c. Building apps/admin ==="
  (
    set -a
    source apps/admin/.env
    set +a
    npm run build --workspace=admin
  )
fi

unset NODE_OPTIONS

echo "=== 5. Reloading all PM2 processes (api, web, admin) ==="
pm2 startOrReload ecosystem.config.js --only kandy-api,kandy-web,kandy-admin --update-env
pm2 save

echo "=== 6. Verifying local health ==="
sleep 4
curl -fsS http://127.0.0.1:3001/api/health && echo "  [OK] kandy-api (:3001 + /ws)"
curl -fsS -I http://127.0.0.1:3000 >/dev/null && echo "  [OK] kandy-web (:3000)"
curl -fsS -I http://127.0.0.1:3002 >/dev/null && echo "  [OK] kandy-admin (:3002)"
echo "=== All-in-one deployment complete ==="
