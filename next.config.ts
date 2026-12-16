import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Ensure the Chrome Extension folder is traced into serverless functions on Vercel
  // so /api/extension/files and /api/extension/download-zip work directly on Vercel!
  outputFileTracingIncludes: {
    '/api/extension/files': ['./extension/**/*'],
    '/api/extension/download-zip': ['./extension/**/*'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
