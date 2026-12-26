import { defineConfig, devices } from "@playwright/test";
import { config as loadEnv } from "dotenv";

loadEnv({ path: [".env.local", ".env"], quiet: true });

const port = process.env.E2E_PORT ?? "3100";
const origin = `http://127.0.0.1:${port}`;
const databaseUrl =
  process.env.E2E_DATABASE_URL ??
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    "E2E_DATABASE_URL, TEST_DATABASE_URL, or DATABASE_URL is required for Playwright e2e tests",
  );
}
const parsedDatabaseUrl = new URL(databaseUrl);
const databaseName = parsedDatabaseUrl.pathname.replace(/^\/+/u, "");
if (!databaseName.endsWith("_test")) {
  throw new Error(
    `Playwright e2e database must end with _test (received "${databaseName}"); set E2E_DATABASE_URL to a disposable test database`,
  );
}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  expect: {
    timeout: 15_000,
  },
  use: {
    baseURL: origin,
    trace: "on-first-retry",
  },
  webServer: {
    command:
      "bun e2e/prepare-db.ts && bun src/db/seed.ts && bun .output/server/index.mjs",
    url: `${origin}/healthz`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET:
        process.env.BETTER_AUTH_SECRET ??
        "e2e-placeholder-better-auth-secret-for-tests-only",
      HOST: "127.0.0.1",
      PORT: port,
      NODE_ENV: "production",
      EMBEDDING_PROVIDER: "mock",
      CHAT_PROVIDER: "mock",
      INGEST_POLL_MS: "100",
      INGEST_MAX_ATTEMPTS: "3",
      INGEST_RETRY_BASE_MS: "50",
      URL_FETCH_TIMEOUT_MS: "10000",
      ALLOW_PRIVATE_URLS: "false",
      SEED_DEMO_EMAIL: "demo@mcp-kb.local",
      SEED_DEMO_PASSWORD: "demo-password-2027",
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
