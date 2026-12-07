#!/usr/bin/env bash
# Initial EC2 Ubuntu 24.04 Setup Script for KANDY CABS (Frontend & Backend EC2)
# Run once with sudo: sudo bash deploy/setup-ec2.sh
set -euo pipefail

echo "=== 1. Updating system packages ==="
apt-get update -y && apt-get upgrade -y
apt-get install -y curl git build-essential ufw nginx certbot python3-certbot-nginx

echo "=== 2. Installing Node.js 20 LTS ==="
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v)" != v20* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
node -v
npm -v

echo "=== 3. Installing PM2 & logrotate ==="
npm install -g pm2
pm2 install pm2-logrotate || true
pm2 set pm2-logrotate:max_size 20M
pm2 set pm2-logrotate:retain 14
pm2 set pm2-logrotate:compress true

echo "=== 4. Creating log directory ==="
mkdir -p /var/log/kandycabs
chown -R "${SUDO_USER:-ubuntu}:${SUDO_USER:-ubuntu}" /var/log/kandycabs

echo "=== 5. Configuring 2 GB Swap File ==="
if ! swapon --show | grep -q '/swapfile'; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  sysctl vm.swappiness=10
  if ! grep -q '^vm.swappiness=' /etc/sysctl.conf; then
    echo 'vm.swappiness=10' >> /etc/sysctl.conf
  fi
fi
free -h

echo "=== 6. Configuring UFW Firewall (only 22, 80, 443) ==="
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable
ufw status

echo "=== Setup complete ==="
echo "Next: Configure .env files, copy nginx/*.conf, obtain SSL via Certbot, and run deploy-frontend.sh or deploy-backend.sh."
