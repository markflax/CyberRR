import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // src/proxy.ts runs on every request, so Next.js buffers each request body up to this size and
  // silently truncates beyond it. It must cover the largest evidence upload (10 MB file plus
  // multipart framing) or a valid upload would arrive cut short. The upload route enforces its own limit.
  experimental: { proxyClientMaxBodySize: "11mb" },
  // The Content-Security-Policy is set per request in src/proxy.ts because it carries a nonce.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
