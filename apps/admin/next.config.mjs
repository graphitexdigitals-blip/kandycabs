/** @type {import('next').NextConfig} */

// Backend lives in apps/api. The admin UI keeps calling same-origin /api/* (so the
// kandy_session cookie works unchanged) and Next proxies those calls to API_URL.
// This also keeps https://<admin-host>/api/* working for mobile builds already shipped.
const API_URL = (process.env.API_URL || 'http://localhost:3001').replace(/\/+$/, '');
if (!process.env.API_URL && process.env.NODE_ENV === 'production') {
  console.warn('\x1b[33m%s\x1b[0m', '⚠️ API_URL is not set; /api/* will be proxied to http://localhost:3001');
}

const nextConfig = {
  transpilePackages: ['@kandy-cabs/shared'],
  async redirects() {
    return [
      {
        source: '/',
        destination: '/dashboard',
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${API_URL}/api/:path*` },
      { source: '/uploads/:path*', destination: `${API_URL}/uploads/:path*` },
    ];
  },
};

export default nextConfig;
