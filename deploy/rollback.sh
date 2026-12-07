#!/usr/bin/env bash
# Rollback Frontend or Backend EC2 to previous deployed commit
# Usage:
#   bash deploy/rollback.sh frontend
#   bash deploy/rollback.sh backend
set -euo pipefail

ROLE="${1:-}"
if [ "$ROLE" != "frontend" ] && [ "$ROLE" != "backend" ]; then
  echo "Usage: bash deploy/rollback.sh <frontend|backend>"
  exit 1
fi

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

MARKER=".last_deployed_commit_${ROLE}"
if [ ! -f "$MARKER" ]; then
  echo "ERROR: No rollback marker found ($MARKER)."
  exit 1
fi

TARGET_COMMIT="$(cat "$MARKER")"
echo "=== Rolling back $ROLE to commit $TARGET_COMMIT ==="
git checkout "$TARGET_COMMIT"
npm ci

if [ "$ROLE" = "frontend" ]; then
  npm run build --workspace=web
  npm run build --workspace=admin
  pm2 startOrReload ecosystem.config.js --only kandy-web,kandy-admin --update-env
  sleep 3
  curl -fsS -I http://127.0.0.1:3000 >/dev/null
  curl -fsS -I http://127.0.0.1:3002 >/dev/null
else
  npm run build --workspace=api
  pm2 startOrReload ecosystem.config.js --only kandy-api --update-env
  sleep 3
  curl -fsS http://127.0.0.1:3001/api/health
fi

pm2 save
echo "=== Rollback complete ==="
