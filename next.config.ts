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
  // exceljs pulls unzipper; patched unzipper 0.12.x optionally requires @aws-sdk/client-s3 for S3
  // streaming (unused here). Keep both external so Turbopack does not resolve that path.
  serverExternalPackages: ["exceljs", "unzipper"],
  // src/proxy.ts runs on every request, so Next.js buffers each request body up to this size and
  // silently truncates beyond it. It must cover the largest evidence upload (10 MB file plus
  // multipart framing) or a valid upload would arrive cut short. The upload route enforces its own limit.
  //
  // Server actions take a framework import file (at most 900 KB, enforced by the framework
  // service) as text. JSON escaping of quotes and newlines can take that past the 1 MB default, so
  // the action body limit is 2 MB; every other action's input is validated far below this.
  experimental: { proxyClientMaxBodySize: "11mb", serverActions: { bodySizeLimit: "2mb" } },
  // The Content-Security-Policy is set per request in src/proxy.ts because it carries a nonce.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
