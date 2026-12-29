import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  // Pages render per request (they read cookies), from data cached in src/server/cache.ts;
  // we use the classic dynamic rendering model rather than Cache Components.
  cacheComponents: false,
  poweredByHeader: false,
  images: {
    // Photos are resized by our own /api/images/{id}?w=... (see src/lib/image-loader.ts),
    // not by Vercel Image Optimization: its free quota ran out and new sizes failed with 402.
    loader: "custom",
    loaderFile: "./src/lib/image-loader.ts",
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/admin/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "no-store" }] },
      // Exported photos never change under the same name (a new upload gets a new id).
      { source: "/photos/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      // The admin service worker lives in /admin/ but must also control the /admin page itself
      // (the inbox and the installed app's start page), so it is allowed the wider scope "/admin".
      { source: "/admin/sw.js", headers: [{ key: "Service-Worker-Allowed", value: "/admin" }, { key: "Content-Type", value: "application/javascript; charset=utf-8" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Only with a token: uploads source maps so Sentry shows the real file and line. A failed upload never stops a deploy.
export default process.env.SENTRY_AUTH_TOKEN
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      silent: true,
      telemetry: false,
      errorHandler: (e) => console.warn("Sentry source maps were not uploaded:", e.message),
    })
  : nextConfig;
