#!/usr/bin/env bash
# Health check script for KANDY CABS EC2 nodes
# Usage:
#   bash deploy/health-check.sh frontend
#   bash deploy/health-check.sh backend
set -euo pipefail

ROLE="${1:-backend}"

echo "=== PM2 Status ==="
pm2 status

echo "=== Memory & Swap ==="
free -h

echo "=== Disk Usage ==="
df -h /

if [ "$ROLE" = "frontend" ]; then
  echo "=== Checking Web (:3000) & Admin (:3002) ==="
  curl -fsS -I http://127.0.0.1:3000 | head -n 1
  curl -fsS -I http://127.0.0.1:3002 | head -n 1
else
  echo "=== Checking API Health (:3001/api/health) ==="
  curl -fsS http://127.0.0.1:3001/api/health
  echo ""
fi
