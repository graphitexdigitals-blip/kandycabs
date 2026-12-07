/**
 * PM2 Ecosystem Configuration for KANDY CABS (AWS EC2 Ubuntu 24.04)
 *
 * Frontend EC2:
 *   pm2 start ecosystem.config.js --only kandy-web,kandy-admin
 *
 * Backend EC2:
 *   pm2 start ecosystem.config.js --only kandy-api
 *
 * Note: kandy-api MUST run as a single fork-mode instance (instances: 1)
 * because SSE (/api/customer/events, /api/driver/events) uses an in-memory
 * EventEmitter singleton (global.__kandyRealtimeEmitter).
 */

module.exports = {
  apps: [
    {
      name: 'kandy-web',
      cwd: __dirname,
      script: 'npm',
      args: 'run start --workspace=web',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_restarts: 10,
      min_uptime: '10s',
      restart_delay: 4000,
      kill_timeout: 8000,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
      out_file: '/var/log/kandycabs/web-out.log',
      error_file: '/var/log/kandycabs/web-error.log',
      merge_logs: true,
      time: true,
    },
    {
      name: 'kandy-admin',
      cwd: __dirname,
      script: 'npm',
      args: 'run start --workspace=admin',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_restarts: 10,
      min_uptime: '10s',
      restart_delay: 4000,
      kill_timeout: 8000,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3002,
      },
      out_file: '/var/log/kandycabs/admin-out.log',
      error_file: '/var/log/kandycabs/admin-error.log',
      merge_logs: true,
      time: true,
    },
    {
      name: 'kandy-api',
      cwd: __dirname,
      script: 'npm',
      args: 'run start --workspace=api',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_restarts: 15,
      min_uptime: '10s',
      restart_delay: 3000,
      kill_timeout: 10000,
      wait_ready: false,
      max_memory_restart: '900M',
      env: {
        NODE_ENV: 'production',
        PORT: 3001,
      },
      out_file: '/var/log/kandycabs/api-out.log',
      error_file: '/var/log/kandycabs/api-error.log',
      merge_logs: true,
      time: true,
    },
  ],
};
