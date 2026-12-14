import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 產生精簡的 standalone server，適合 ARM64 Docker 映像。
  output: "standalone",
  async rewrites() {
    // 區網設備透過前端連線，由伺服器轉送至後端。
    const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8000';
    return [{
      source: '/api/v1/:path*',
      destination: `${backendUrl.replace(/\/$/, '')}/api/v1/:path*`,
    }];
  },
  allowedDevOrigins: [
    "localhost:3000",
    "172.17.160.1:3000",
    "192.168.2.221:3000",
    "192.168.2.221",
    "0.0.0.0:3000"
  ],
  productionBrowserSourceMaps: false,
};

export default nextConfig;
