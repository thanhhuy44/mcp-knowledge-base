// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { setupIntegrationDatabase } from "@/test/integration-db";

const harness = vi.hoisted(() => ({
  currentDatabases: ["mcp_kb_test"],
  migrateError: null as Error | null,
  unlockError: null as Error | null,
  releaseError: null as Error | null,
  poolEndError: null as Error | null,
  calls: [] as string[],
  poolConnectionStrings: [] as string[],
}));

vi.mock("pg", () => {
  const client = {
    query: async (sql: string): Promise<{ rows: Array<{ name?: string }> }> => {
      harness.calls.push(`query:${sql}`);
      if (sql.includes("current_database")) {
        const nextName = harness.currentDatabases.shift();
        return {
          rows: nextName === undefined ? [] : [{ name: nextName }],
        };
      }
      if (sql.includes("pg_advisory_unlock") && harness.unlockError) {
        throw harness.unlockError;
      }
      return { rows: [] };
    },
    release: (): void => {
      harness.calls.push("release");
      if (harness.releaseError) {
        throw harness.releaseError;
      }
    },
  };

  class MockPool {
    constructor(config: { connectionString?: string }) {
      harness.poolConnectionStrings.push(config.connectionString ?? "");
    }

    connect = async (): Promise<typeof client> => {
      harness.calls.push("connect");
      return client;
    };

    end = async (): Promise<void> => {
      harness.calls.push("end");
      if (harness.poolEndError) {
        throw harness.poolEndError;
      }
    };
  }

  return { Pool: MockPool };
});

vi.mock("drizzle-orm/node-postgres", () => ({
  drizzle: () => ({}),
}));

vi.mock("drizzle-orm/node-postgres/migrator", () => ({
  migrate: async (): Promise<void> => {
    harness.calls.push("migrate");
    if (harness.migrateError) {
      throw harness.migrateError;
    }
  },
}));

const TEST_DATABASE_URL =
  "postgresql://user:secret-password@localhost:5432/mcp_kb_test";
const PREVIOUS_DATABASE_URL =
  "postgresql://user:secret-password@localhost:5432/dev_db";
const originalTestDatabaseUrl = process.env.TEST_DATABASE_URL;
const originalDatabaseUrl = process.env.DATABASE_URL;

const resetHarness = (): void => {
  harness.currentDatabases = ["mcp_kb_test", "mcp_kb_test", "mcp_kb_test"];
  harness.migrateError = null;
  harness.unlockError = null;
  harness.releaseError = null;
  harness.poolEndError = null;
  harness.calls = [];
  harness.poolConnectionStrings = [];
  process.env.TEST_DATABASE_URL = TEST_DATABASE_URL;
  process.env.DATABASE_URL = PREVIOUS_DATABASE_URL;
};

beforeEach(() => {
  resetHarness();
});

afterAll(() => {
  if (originalTestDatabaseUrl === undefined) {
    delete process.env.TEST_DATABASE_URL;
  } else {
    process.env.TEST_DATABASE_URL = originalTestDatabaseUrl;
  }
  if (originalDatabaseUrl === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = originalDatabaseUrl;
  }
});

describe("integration database failure cleanup", () => {
  it("restores DATABASE_URL and preserves the migration error when cleanup also fails", async () => {
    harness.migrateError = new Error("migration failed");
    harness.unlockError = new Error("unlock failed");
    harness.releaseError = new Error("release failed");
    harness.poolEndError = new Error("end failed");

    await expect(setupIntegrationDatabase()).rejects.toThrow(
      "migration failed",
    );

    expect(process.env.DATABASE_URL).toBe(PREVIOUS_DATABASE_URL);
    expect(harness.calls).toContain("migrate");
    expect(
      harness.calls.some((call) =>
        call.startsWith("query:SELECT pg_advisory_unlock"),
      ),
    ).toBe(true);
    expect(harness.calls).toContain("release");
    expect(harness.calls).toContain("end");
  });

  it("rejects a mismatched connected _test database before migrate and restores DATABASE_URL", async () => {
    process.env.TEST_DATABASE_URL =
      "postgresql://user:secret-password@localhost:5432/mcp%5Fkb_test";
    harness.currentDatabases = [
      "other_kb_test",
      "other_kb_test",
      "other_kb_test",
    ];

    let message = "";
    try {
      await setupIntegrationDatabase();
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toBe(
      "Connected database does not match the requested test database",
    );
    expect(message).not.toContain("other_kb_test");
    expect(message).not.toContain("mcp_kb_test");
    expect(message).not.toContain("secret-password");
    expect(process.env.DATABASE_URL).toBe(PREVIOUS_DATABASE_URL);
    expect(harness.calls).not.toContain("migrate");
    expect(harness.calls).toContain("release");
    expect(harness.calls).toContain("end");
  });

  it("restores DATABASE_URL when pool.end fails during close", async () => {
    const database = await setupIntegrationDatabase();
    expect(process.env.DATABASE_URL).toBe(TEST_DATABASE_URL);
    harness.poolEndError = new Error("end failed");

    await expect(database.close()).rejects.toThrow("end failed");

    expect(process.env.DATABASE_URL).toBe(PREVIOUS_DATABASE_URL);
    expect(harness.calls).toContain("release");
    expect(harness.calls).toContain("end");
  });

  it("restores DATABASE_URL and attempts pool cleanup when client release fails", async () => {
    const database = await setupIntegrationDatabase();
    expect(process.env.DATABASE_URL).toBe(TEST_DATABASE_URL);
    harness.releaseError = new Error("release failed");

    await expect(database.close()).rejects.toThrow("release failed");

    expect(process.env.DATABASE_URL).toBe(PREVIOUS_DATABASE_URL);
    expect(harness.calls).toContain("release");
    expect(harness.calls).toContain("end");
  });
});
