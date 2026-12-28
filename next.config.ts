import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['pdfkit', 'qrcode'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
