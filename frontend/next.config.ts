import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Keep the dev-mode badge out of client demos.
  devIndicators: false,
};

export default nextConfig;
