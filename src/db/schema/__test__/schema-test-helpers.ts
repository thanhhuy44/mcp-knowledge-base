import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

export interface SchemaTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
}

export interface ColumnDefinition {
  columnName: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
}

export interface IndexMetadata {
  indexName: string;
  definition: string;
  isUnique: boolean;
  isPrimary: boolean;
  method: string;
  predicate: string | null;
}

export const initializeSchemaTestContext =
  async (): Promise<SchemaTestContext> => {
    const database = await setupIntegrationDatabase();
    try {
      const { db } = await import("@/db");
      const schema = await import("@/db/schema");
      return { database, db, schema };
    } catch (error) {
      await database.close();
      throw error;
    }
  };

export const requireSchemaTestContext = (
  context: SchemaTestContext | undefined,
): SchemaTestContext => {
  if (!context) {
    throw new Error("Schema integration test database is not initialized");
  }
  return context;
};

export const listColumnDefinitions = async (
  db: SchemaTestContext["db"],
  tableName: string,
): Promise<ColumnDefinition[]> => {
  const result = await db.$client.query<ColumnDefinition>(
    `SELECT a.attname AS "columnName",
            format_type(a.atttypid, a.atttypmod) AS "type",
            a.attnotnull AS "notNull",
            pg_get_expr(d.adbin, d.adrelid) AS "defaultValue"
     FROM pg_attribute a
     LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = $1::regclass
       AND a.attnum > 0
       AND NOT a.attisdropped
     ORDER BY a.attnum`,
    [tableName],
  );
  return result.rows;
};

export const expectDatabaseError = async (
  action: Promise<unknown>,
  pattern: RegExp,
): Promise<void> => {
  let thrown: unknown;
  try {
    await action;
  } catch (error) {
    thrown = error;
  }

  if (thrown === undefined) {
    throw new Error(
      `Expected database error matching ${pattern}, but the query succeeded`,
    );
  }

  const message = thrown instanceof Error ? thrown.message : String(thrown);
  const cause = thrown instanceof Error ? thrown.cause : undefined;
  const causeMessage = cause instanceof Error ? `\n${cause.message}` : "";
  const combined = `${message}${causeMessage}`;

  if (!pattern.test(combined)) {
    throw new Error(
      `Expected database error matching ${pattern}, received: ${combined}`,
    );
  }
};

export const listEnumLabels = async (
  db: SchemaTestContext["db"],
  enumName: string,
): Promise<string[]> => {
  const result = await db.$client.query<{ label: string }>(
    `SELECT e.enumlabel AS label
     FROM pg_enum e
     JOIN pg_type t ON t.oid = e.enumtypid
     JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public' AND t.typname = $1
     ORDER BY e.enumsortorder`,
    [enumName],
  );
  return result.rows.map(({ label }) => label);
};

export const listIndexes = async (
  db: SchemaTestContext["db"],
  tableName: string,
): Promise<IndexMetadata[]> => {
  const result = await db.$client.query<IndexMetadata>(
    `SELECT ci.relname AS "indexName",
            pg_get_indexdef(i.indexrelid) AS definition,
            i.indisunique AS "isUnique",
            i.indisprimary AS "isPrimary",
            am.amname AS method,
            pg_get_expr(i.indpred, i.indrelid) AS predicate
     FROM pg_index i
     JOIN pg_class ci ON ci.oid = i.indexrelid
     JOIN pg_class ct ON ct.oid = i.indrelid
     JOIN pg_namespace n ON n.oid = ct.relnamespace
     JOIN pg_am am ON am.oid = ci.relam
     WHERE n.nspname = 'public' AND ct.relname = $1
     ORDER BY ci.relname`,
    [tableName],
  );
  return result.rows;
};
