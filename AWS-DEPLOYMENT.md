# KANDY CABS – AWS EC2 Deployment Guide (Ubuntu 24.04)

## 1. Architecture Overview

| Node | Instance Type (Recommended) | Ports (Private) | Public Ports (SG) | Domains |
|---|---|---|---|---|
| **Frontend EC2** | `t3.micro` (1 GB RAM + 2 GB Swap) | `3000` (`web`), `3002` (`admin`) | `22`, `80`, `443` | `kandycabs.in`, `www.kandycabs.in`, `admin.kandycabs.in` |
| **Backend EC2** | `t3.small` (2 GB RAM) or `t3.micro` + 2 GB Swap | `3001` (`api`) | `22`, `80`, `443` | `api.kandycabs.in` |
| **Database** | Existing Supabase PostgreSQL | External | Managed by Supabase | `DATABASE_URL` (`:6543` pooler) + `DIRECT_URL` (`:5432`) |
| **Storage** | Amazon S3 (`ap-south-1`) | — | Private Bucket | EC2 IAM Instance Role + Presigned URLs |

> **Never expose ports `3000`, `3001`, or `3002` in AWS Security Groups.** Nginx binds on `80`/`443` and proxies to `127.0.0.1`.

---

## 2. AWS EC2 Security Groups

### Frontend EC2 Security Group (`kandy-frontend-sg`)
| Type | Port | Source | Purpose |
|---|---|---|---|
| SSH | `22` | Your Admin IP (`/32`) | SSH deployment & maintenance |
| HTTP | `80` | `0.0.0.0/0` | Redirect to HTTPS + Certbot ACME challenge |
| HTTPS | `443` | `0.0.0.0/0` | `kandycabs.in`, `admin.kandycabs.in` |

### Backend EC2 Security Group (`kandy-backend-sg`)
| Type | Port | Source | Purpose |
|---|---|---|---|
| SSH | `22` | Your Admin IP (`/32`) | SSH deployment & maintenance |
| HTTP | `80` | `0.0.0.0/0` | Redirect to HTTPS + Certbot ACME challenge |
| HTTPS | `443` | `0.0.0.0/0` | `api.kandycabs.in` (Mobile apps, Razorpay webhooks, Frontend proxy) |

---

## 3. Initial EC2 Setup (Both Instances)

```bash
git clone <YOUR_GITHUB_REPO_URL> kandycabs
cd kandycabs
sudo bash deploy/setup-ec2.sh
```

`deploy/setup-ec2.sh` installs Node.js 20 LTS, PM2 + `pm2-logrotate`, Nginx, Certbot, creates `/var/log/kandycabs`, configures a **2 GB `/swapfile`**, and enables UFW (`OpenSSH` + `Nginx Full`).

Enable PM2 startup on reboot:
```bash
pm2 startup systemd -u ubuntu --hp /home/ubuntu
# Run the sudo command printed by PM2
```

---

## 4. Production Environment Variables (Templates Only)

Create `.env` files on each EC2 instance from `.env.example` (never commit `.env` to git):

### Frontend EC2: `apps/web/.env`
- `API_URL=https://api.kandycabs.in` *(required during both `next build` and `next start`)*
- `NEXT_PUBLIC_WEB_URL=https://kandycabs.in`
- `NEXT_PUBLIC_ADMIN_URL=https://admin.kandycabs.in`
- `NEXT_PUBLIC_RAZORPAY_KEY_ID=<public_key>`
- `NEXT_PUBLIC_SUPABASE_URL=<supabase_url>`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY=<supabase_anon_key>`

### Frontend EC2: `apps/admin/.env`
- `API_URL=https://api.kandycabs.in` *(required during both `next build` and `next start`)*
- `JWT_SECRET=<same_jwt_secret_as_api>`
- `NEXT_PUBLIC_WEB_URL=https://kandycabs.in`
- `NEXT_PUBLIC_SUPABASE_URL=<supabase_url>`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY=<supabase_anon_key>`

### Backend EC2: `apps/api/.env`
- `NODE_ENV=production`
- `DATABASE_URL=<supabase_pooler_url_port_6543_pgbouncer=true>`
- `DIRECT_URL=<supabase_direct_url_port_5432>`
- `JWT_SECRET=<strong_random_secret>`
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`
- `RAZORPAYX_KEY_ID`, `RAZORPAYX_KEY_SECRET`, `RAZORPAYX_ACCOUNT_NUMBER`
- `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`
- `OLA_MAPS_API_KEY`, `OLA_MAPS_CLIENT_ID`, `OLA_MAPS_CLIENT_SECRET`
- `CRON_SECRET=<strong_random_secret>`
- `FCM_SERVER_KEY=<firebase_server_key>`
- `NEXT_PUBLIC_WEB_URL=https://kandycabs.in`
- `NEXT_PUBLIC_ADMIN_URL=https://admin.kandycabs.in`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `AWS_REGION=ap-south-1`, `AWS_S3_BUCKET=<private_bucket_name>` *(credentials provided via EC2 IAM Instance Role)*

---

## 5. Nginx & Certbot HTTPS Setup

### On Frontend EC2
```bash
sudo cp nginx/frontend.conf /etc/nginx/sites-available/kandycabs-frontend
sudo ln -s /etc/nginx/sites-available/kandycabs-frontend /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d kandycabs.in -d www.kandycabs.in -d admin.kandycabs.in
```

### On Backend EC2
```bash
sudo cp nginx/backend.conf /etc/nginx/sites-available/kandycabs-backend
sudo ln -s /etc/nginx/sites-available/kandycabs-backend /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.kandycabs.in
```

Verify auto-renewal: `sudo certbot renew --dry-run`.

---

## 6. Deploying, Cron & Monitoring

### Deploy Commands
- **Frontend EC2:** `bash deploy/deploy-frontend.sh`
- **Backend EC2:** `bash deploy/deploy-backend.sh`
- **Health Check:** `bash deploy/health-check.sh frontend` / `bash deploy/health-check.sh backend`
- **Rollback:** `bash deploy/rollback.sh frontend` / `bash deploy/rollback.sh backend`

### Backend Cron (Expiring Driver Documents)
Add to Backend EC2 `crontab -e` (runs daily at 08:00 IST / 02:30 UTC):
```cron
30 2 * * * curl -fsS -H "Authorization: Bearer YOUR_CRON_SECRET" http://127.0.0.1:3001/api/cron/check-expiring-documents >> /var/log/kandycabs/cron.log 2>&1
```

### Logs & Monitoring
- PM2 logs: `/var/log/kandycabs/{web,admin,api}-{out,error}.log` (auto-rotated at 20 MB, 14 files retained).
- Health endpoint: `GET https://api.kandycabs.in/api/health` (verifies PostgreSQL connectivity via `SELECT 1`).
