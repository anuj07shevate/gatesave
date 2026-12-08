import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@gatesave/shared', '@gatesave/db'],
  serverExternalPackages: ['@libsql/client'],
};

export default nextConfig;
