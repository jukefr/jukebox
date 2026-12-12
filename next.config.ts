import type { NextConfig } from 'next';

// The standalone server is only needed for the rsync deploy. Local builds
// stay normal so `next start` and the smoke test work as expected.
const standalone = process.env.BUILD_STANDALONE === '1';

// The room service owns the API and Socket.IO. It listens on loopback only;
// the browser talks to this Next server and the rewrite keeps it same-origin.
const roomOrigin = `http://127.0.0.1:${process.env.ROOM_PORT || 3101}`;

const nextConfig: NextConfig = {
  ...(standalone ? { output: 'standalone' as const } : {}),
  agentRules: false,
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    // Two root layouts (English at the root, every other locale under
    // /<locale>) mean no single layout can render an unmatched URL. This hands
    // that job to app/global-not-found.tsx, which brings its own document.
    globalNotFound: true,
  },
  async rewrites() {
    return [
      { source: '/api/rooms', destination: `${roomOrigin}/api/rooms` },
      { source: '/api/rooms/:path*', destination: `${roomOrigin}/api/rooms/:path*` },
      { source: '/api/media', destination: `${roomOrigin}/api/media` },
      { source: '/api/media/:path*', destination: `${roomOrigin}/api/media/:path*` },
      { source: '/api/stats', destination: `${roomOrigin}/api/stats` },
      { source: '/healthz', destination: `${roomOrigin}/healthz` },
      { source: '/socket.io', destination: `${roomOrigin}/socket.io` },
      { source: '/socket.io/:path*', destination: `${roomOrigin}/socket.io/:path*` },
    ];
  },
};

export default nextConfig;
