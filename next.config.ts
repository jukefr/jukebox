import type { NextConfig } from 'next';

// The standalone server is only needed for the rsync deploy. Local builds
// stay normal so `next start` and the smoke test work as expected.
const standalone = process.env.BUILD_STANDALONE === '1';

const nextConfig: NextConfig = {
  ...(standalone ? { output: 'standalone' as const } : {}),
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;
