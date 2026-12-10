import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // `server-only` throws outside a React Server environment; tests run plain Node.
      "server-only": path.resolve(import.meta.dirname, "tests/server-only-stub.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    // A throwaway database (created and migrated by tests/setup.ts), and the fixed clock the
    // Rust tests used: today in Dhaka = 2030-01-10.
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://islamstay:islamstay@127.0.0.1:54329/lakeview_test",
      LAKEVIEW_NOW: "2030-01-10T06:00:00Z",
      DB_MAX_CONNECTIONS: "25",
      SITE_URL: "http://localhost:3000",
      COOKIE_SECURE: "false",
      CLIENT_IP_HEADER: "x-forwarded-for",
    },
    globalSetup: ["tests/setup.ts"],
  },
});
