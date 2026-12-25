import type { NextConfig } from 'next';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  // Put every page's title and preview tags in <head> before anything is sent: the apps that read
  // links for previews are many, and not all are on Next.js's list of ones that need this.
  htmlLimitedBots: /.*/,
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'] },
    },
  },
  // The browser talks to one origin; the API sits behind /api (cookies stay first-party).
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        // The Content-Security-Policy is set per request in src/proxy.ts (it carries a nonce).
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          // The microphone only for this site's own pages (the voice recorder); never for embeds.
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
