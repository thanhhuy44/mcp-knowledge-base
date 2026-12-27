import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { resolve } from "node:path";
import { Pool, type PoolClient } from "pg";

const TEST_DATABASE_SUFFIX = "_test";
const INTEGRATION_DATABASE_LOCK = "mcp-knowledge-base-integration-tests";

interface ParsedTestDatabaseUrl {
  url: string;
  databaseName: string;
}

export interface IntegrationDatabase {
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

const parseTestDatabaseUrl = (
  rawUrl: string | undefined,
): ParsedTestDatabaseUrl => {
  const url = rawUrl?.trim();

  if (!url) {
    throw new Error("TEST_DATABASE_URL is required for integration tests");
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("TEST_DATABASE_URL must be a valid PostgreSQL URL");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      "TEST_DATABASE_URL must use the postgres or postgresql protocol",
    );
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/u, ""));
  } catch {
    throw new Error("TEST_DATABASE_URL must be a valid PostgreSQL URL");
  }

  if (
    !databaseName ||
    databaseName.includes("/") ||
    !databaseName.endsWith(TEST_DATABASE_SUFFIX)
  ) {
    throw new Error(
      'TEST_DATABASE_URL must target a database name ending with "_test"',
    );
  }

  return { url, databaseName };
};

export const assertTestDatabaseUrl = (rawUrl: string | undefined): string => {
  return parseTestDatabaseUrl(rawUrl).url;
};

export const assertTestDatabaseName = (
  databaseName: string | undefined,
  expectedDatabaseName?: string,
): void => {
  if (
    typeof databaseName !== "string" ||
    !databaseName.endsWith(TEST_DATABASE_SUFFIX)
  ) {
    throw new Error('Connected database name must end with "_test"');
  }

  if (
    expectedDatabaseName !== undefined &&
    databaseName !== expectedDatabaseName
  ) {
    throw new Error(
      "Connected database does not match the requested test database",
    );
  }
};

const assertConnectedTestDatabase = async (
  client: PoolClient,
  expectedDatabaseName: string,
): Promise<void> => {
  const result = await client.query<{ name: string | undefined }>(
    "SELECT current_database() AS name",
  );
  assertTestDatabaseName(result.rows[0]?.name, expectedDatabaseName);
};

export const setupIntegrationDatabase =
  async (): Promise<IntegrationDatabase> => {
    const { url: testUrl, databaseName: expectedDatabaseName } =
      parseTestDatabaseUrl(process.env.TEST_DATABASE_URL);
    const previousDatabaseUrl = process.env.DATABASE_URL;
    const restoreDatabaseUrl = (): void => {
      if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousDatabaseUrl;
      }
    };
    const pool = new Pool({ connectionString: testUrl, max: 4 });
    let lockClient: PoolClient | undefined;
    let lockAcquired = false;

    try {
      lockClient = await pool.connect();
      await assertConnectedTestDatabase(lockClient, expectedDatabaseName);
      await lockClient.query("SELECT pg_advisory_lock(hashtext($1))", [
        INTEGRATION_DATABASE_LOCK,
      ]);
      lockAcquired = true;
      await assertConnectedTestDatabase(lockClient, expectedDatabaseName);

      process.env.DATABASE_URL = testUrl;

      await migrate(drizzle(pool), {
        migrationsFolder: resolve(process.cwd(), "drizzle"),
      });
      await assertConnectedTestDatabase(lockClient, expectedDatabaseName);

      const activeClient = lockClient;
      let closed = false;

      return {
        reset: async (): Promise<void> => {
          await assertConnectedTestDatabase(activeClient, expectedDatabaseName);
          const tables = await activeClient.query<{ tablename: string }>(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
          );
          if (tables.rows.length === 0) {
            return;
          }
          const tableNames = tables.rows.map(
            ({ tablename }) => `"${tablename.replaceAll('"', '""')}"`,
          );
          await activeClient.query(
            `TRUNCATE TABLE ${tableNames.join(", ")} RESTART IDENTITY CASCADE`,
          );
        },
        close: async (): Promise<void> => {
          if (closed) {
            return;
          }
          closed = true;
          let firstError: unknown;
          try {
            await activeClient.query(
              "SELECT pg_advisory_unlock(hashtext($1))",
              [INTEGRATION_DATABASE_LOCK],
            );
          } catch (error) {
            firstError = error;
          }
          try {
            activeClient.release();
          } catch (error) {
            if (firstError === undefined) {
              firstError = error;
            }
          }
          try {
            await pool.end();
          } catch (error) {
            if (firstError === undefined) {
              firstError = error;
            }
          } finally {
            restoreDatabaseUrl();
          }
          if (firstError !== undefined) {
            throw firstError;
          }
        },
      };
    } catch (error) {
      try {
        if (lockAcquired && lockClient) {
          await lockClient.query("SELECT pg_advisory_unlock(hashtext($1))", [
            INTEGRATION_DATABASE_LOCK,
          ]);
        }
      } catch {
        // Best effort; closing the pool connection releases any session lock.
      }
      try {
        lockClient?.release();
      } catch {
        // Preserve the original setup error.
      }
      try {
        await pool.end();
      } catch {
        // Preserve the original setup error.
      } finally {
        restoreDatabaseUrl();
      }
      throw error;
    }
  };
