import type { NextConfig } from "next";

// Where the FastAPI backend listens, as seen from the Next.js server (not the browser).
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Keep the dev-mode badge out of client demos.
  devIndicators: false,
  // Allow opening the dev server through a tunnel: VS Code dev tunnels (abc123-3001.asse.devtunnels.ms)
  // or Cloudflare quick tunnels (random-words.trycloudflare.com).
  allowedDevOrigins: ["**.devtunnels.ms", "*.trycloudflare.com"],
  // AVIF first: the hero photo drops from 167 KB (WebP) to 117 KB, which matters over a slow tunnel.
  images: { formats: ["image/avif", "image/webp"] },
  // The browser only talks to this one origin; /api/* is proxied to the backend. This works the same
  // on localhost, through a tunnel, or behind a reverse proxy, with no CORS setup.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` }];
  },
};

export default nextConfig;
