import viteReact from "@vitejs/plugin-react";
import { config } from "dotenv";
import { defineConfig } from "vitest/config";

// Integration tests read TEST_DATABASE_URL from local env; existing environment
// variables (such as CI values) take precedence because dotenv does not override.
config({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [viteReact()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Integration suites share one guarded _test DB, truncating between tests;
    // run files serially to avoid advisory-lock wait timeouts in beforeAll.
    fileParallelism: false,
  },
});
