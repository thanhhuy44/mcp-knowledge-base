// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  assertTestDatabaseName,
  assertTestDatabaseUrl,
} from "@/test/integration-db";

const readErrorMessage = (action: () => void): string => {
  try {
    action();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
};

describe("integration database guards", () => {
  it("accepts postgres and postgresql URLs targeting a _test database", () => {
    const postgresqlUrl = "postgresql://user:pass@localhost:5432/mcp_kb_test";
    const postgresUrl = "postgres://user:pass@localhost:5432/mcp_kb_test";

    expect(assertTestDatabaseUrl(postgresqlUrl)).toBe(postgresqlUrl);
    expect(assertTestDatabaseUrl(postgresUrl)).toBe(postgresUrl);
  });

  it("rejects a missing URL with a safe error", () => {
    const expected = "TEST_DATABASE_URL is required for integration tests";

    expect(readErrorMessage(() => assertTestDatabaseUrl(undefined))).toBe(
      expected,
    );
    expect(readErrorMessage(() => assertTestDatabaseUrl(""))).toBe(expected);
    expect(readErrorMessage(() => assertTestDatabaseUrl("   "))).toBe(expected);
  });

  it("rejects non-postgres protocols without leaking the URL", () => {
    const raw = "http://user:super-secret-password@localhost/mcp_kb_test";
    const message = readErrorMessage(() => assertTestDatabaseUrl(raw));

    expect(message).toBe(
      "TEST_DATABASE_URL must use the postgres or postgresql protocol",
    );
    expect(message).not.toContain("super-secret-password");
    expect(message).not.toContain(raw);
  });

  it("rejects default or development databases that do not end in _test", () => {
    const raw = "postgresql://user:super-secret-password@localhost:5432/mcp_kb";
    const message = readErrorMessage(() => assertTestDatabaseUrl(raw));

    expect(message).toBe(
      'TEST_DATABASE_URL must target a database name ending with "_test"',
    );
    expect(message).not.toContain("super-secret-password");
    expect(message).not.toContain("mcp_kb");
    expect(message).not.toContain(raw);
  });

  it("rejects malformed URLs without leaking the URL", () => {
    const raw = "postgresql://user:super-secret-password@[bad";
    const message = readErrorMessage(() => assertTestDatabaseUrl(raw));

    expect(message).toBe("TEST_DATABASE_URL must be a valid PostgreSQL URL");
    expect(message).not.toContain("super-secret-password");
    expect(message).not.toContain(raw);
  });

  it("rejects a postgres URL without a _test database name", () => {
    expect(
      readErrorMessage(() =>
        assertTestDatabaseUrl("postgresql://user:pass@localhost:5432/"),
      ),
    ).toBe('TEST_DATABASE_URL must target a database name ending with "_test"');
  });

  it("rejects a connected database name that does not end in _test", () => {
    expect(() => assertTestDatabaseName("mcp_kb_test")).not.toThrow();
    expect(() =>
      assertTestDatabaseName("mcp_kb_test", "mcp_kb_test"),
    ).not.toThrow();

    const raw = "production_database";
    const message = readErrorMessage(() => assertTestDatabaseName(raw));

    expect(message).toBe('Connected database name must end with "_test"');
    expect(message).not.toContain(raw);
    expect(readErrorMessage(() => assertTestDatabaseName(undefined))).toBe(
      'Connected database name must end with "_test"',
    );
    expect(readErrorMessage(() => assertTestDatabaseName(""))).toBe(
      'Connected database name must end with "_test"',
    );
  });

  it("rejects a connected _test database whose name differs from the requested one", () => {
    const actual = "other_kb_test";
    const requested = "mcp_kb_test";
    const message = readErrorMessage(() =>
      assertTestDatabaseName(actual, requested),
    );

    expect(message).toBe(
      "Connected database does not match the requested test database",
    );
    expect(message).not.toContain(actual);
    expect(message).not.toContain(requested);
  });
});
