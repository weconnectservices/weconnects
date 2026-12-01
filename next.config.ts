import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  // Keep the server-side PDF parser on its Node export. Bundling it makes
  // Turbopack choose the browser worker and fails on PDF extraction.
  serverExternalPackages: ["pdf-parse", "@napi-rs/canvas", "playwright", "playwright-core", "@sparticuz/chromium"],
  // Sparticuz resolves its compressed Linux browser at runtime, so static
  // analysis cannot discover these assets automatically for the API function.
  outputFileTracingIncludes: {
    "/api/admin/scripts": [
      "./node_modules/pdf-parse/**/*",
      "./node_modules/@napi-rs/canvas/**/*",
      "./node_modules/@napi-rs/canvas-linux-x64-gnu/**/*",
      "./node_modules/@napi-rs/canvas-linux-x64-musl/**/*",
    ],
    "/api/bpo/scripts": [
      "./node_modules/pdf-parse/**/*",
      "./node_modules/@napi-rs/canvas/**/*",
      "./node_modules/@napi-rs/canvas-linux-x64-gnu/**/*",
      "./node_modules/@napi-rs/canvas-linux-x64-musl/**/*",
    ],
    "/api/admin/scraping": [
      "./node_modules/@sparticuz/chromium/bin/**/*",
      // playwright-core reads this JSON through a computed runtime path.
      // Next's static tracer cannot see that require, so include it explicitly.
      "./node_modules/playwright-core/browsers.json",
    ],
  },
};

export default nextConfig;
