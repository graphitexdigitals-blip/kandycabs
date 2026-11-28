/** @type {import('next').NextConfig} */
const nextConfig = {
  // API-only app: every route lives under app/api. Frontends (web, admin) proxy /api/* here.
  transpilePackages: ['@kandy-cabs/db', '@kandy-cabs/shared'],
};

export default nextConfig;
