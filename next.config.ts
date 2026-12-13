import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Nothing about the response should name the framework or its version (ADR 0036).
  poweredByHeader: false,
  // The custom server owns Socket.io; these must stay require()-able at runtime.
  serverExternalPackages: [
    '@prisma/client',
    'prisma',
    'bcryptjs',
    'exceljs',
    'qrcode',
    'socket.io',
  ],
};


export default nextConfig;
