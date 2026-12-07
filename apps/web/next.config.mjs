/** @type {import('next').NextConfig} */

// Backend lives in apps/api. The browser keeps calling same-origin /api/* (so the
// kandy_session cookie works unchanged) and Next proxies those calls to API_URL.
const API_URL = (process.env.API_URL || 'http://localhost:3001').replace(/\/+$/, '');
if (!process.env.API_URL && process.env.NODE_ENV === 'production') {
  console.warn('\x1b[33m%s\x1b[0m', '⚠️ API_URL is not set; /api/* will be proxied to http://localhost:3001');
}

// Routes whose website behaviour differs from the shared (admin/mobile) version.
// apps/api serves the website's copy under /api/web/*. Keep in sync with apps/api/app/api/web.
const WEB_VARIANT_ROUTES = [
  'auth/me',
  'auth/send-otp',
  'auth/update-profile',
  'auth/verify-otp',
  'banners',
  'customer/bookings',
  'customer/bookings/:id/invoice',
  'customer/bookings/:id/pay-advance',
  'customer/bookings/list',
  'customer/notifications',
  'driver/dispatches',
  'driver/dispatches/accept',
  'driver/documents',
  'driver/payout',
  'driver/ping',
  'driver/profile',
  'driver/status',
  'driver/trip/complete',
  'driver/trip/en-route',
  'driver/trip/start',
  'driver/trip/waiting',
  'payments/create-order',
  'pricing/quote',
  'settings/cancellation-rates',
  'settings/pet-rates',
];

const nextConfig = {
  transpilePackages: ['@kandy-cabs/shared'],
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      { protocol: 'https', hostname: '**.amazonaws.com' },
      { protocol: 'https', hostname: '**.supabase.co' },
    ],
  },
  async rewrites() {
    return [
      ...WEB_VARIANT_ROUTES.map((route) => ({
        source: `/api/${route}`,
        destination: `${API_URL}/api/web/${route}`,
      })),
      { source: '/api/:path*', destination: `${API_URL}/api/:path*` },
      // Local-disk upload fallback (lib/supabase-storage) is written and served by apps/api
      { source: '/uploads/:path*', destination: `${API_URL}/uploads/:path*` },
    ];
  },
};

export default nextConfig;
