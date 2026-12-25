// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  expectDatabaseError,
  initializeSchemaTestContext,
  listColumnDefinitions,
  listEnumLabels,
  listIndexes,
  requireSchemaTestContext,
  type SchemaTestContext,
} from "./schema-test-helpers";

type DatabaseClient = SchemaTestContext["db"];
type SchemaModule = SchemaTestContext["schema"];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

let context: SchemaTestContext | undefined;

const createWorkspace = async (
  db: DatabaseClient,
  schema: SchemaModule,
  email: string,
): Promise<{ userId: string; workspaceId: string }> => {
  const [insertedUser] = await db
    .insert(schema.user)
    .values({
      id: crypto.randomUUID(),
      name: "Schema Test User",
      email,
    })
    .returning();

  if (!insertedUser) {
    throw new Error("Failed to insert test user");
  }

  const [workspace] = await db
    .insert(schema.workspaces)
    .values({ ownerUserId: insertedUser.id })
    .returning();

  if (!workspace) {
    throw new Error("Failed to insert test workspace");
  }

  return { userId: insertedUser.id, workspaceId: workspace.id };
};

beforeAll(async () => {
  context = await initializeSchemaTestContext();
});

beforeEach(async () => {
  await requireSchemaTestContext(context).database.reset();
});

afterAll(async () => {
  if (!context) {
    return;
  }
  const activeContext = context;
  context = undefined;
  try {
    await activeContext.db.$client.end();
  } finally {
    await activeContext.database.close();
  }
});

describe("sources schema", () => {
  it("defines the required columns, nullability, and defaults", async () => {
    const { db } = requireSchemaTestContext(context);

    const columns = await listColumnDefinitions(db, "public.sources");

    expect(columns).toEqual([
      { columnName: "id", type: "uuid", notNull: true, defaultValue: null },
      {
        columnName: "workspace_id",
        type: "uuid",
        notNull: true,
        defaultValue: null,
      },
      { columnName: "title", type: "text", notNull: true, defaultValue: null },
      {
        columnName: "kind",
        type: "source_kind",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "source_url",
        type: "text",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "file_name",
        type: "text",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "mime_type",
        type: "text",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "byte_size",
        type: "integer",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "file_bytes",
        type: "bytea",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "raw_text",
        type: "text",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "status",
        type: "source_status",
        notNull: true,
        defaultValue: "'pending'::source_status",
      },
      {
        columnName: "error",
        type: "text",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "embedding_provider",
        type: "text",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "embedding_model",
        type: "text",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "chunk_count",
        type: "integer",
        notNull: true,
        defaultValue: "0",
      },
      {
        columnName: "created_at",
        type: "timestamp with time zone",
        notNull: true,
        defaultValue: "now()",
      },
      {
        columnName: "updated_at",
        type: "timestamp with time zone",
        notNull: true,
        defaultValue: "now()",
      },
      {
        columnName: "ready_at",
        type: "timestamp with time zone",
        notNull: false,
        defaultValue: null,
      },
    ]);
  });

  it("defines the source enums and rejects invalid values", async () => {
    const { db, schema } = requireSchemaTestContext(context);

    expect(await listEnumLabels(db, "source_kind")).toEqual([
      "upload",
      "paste",
      "url",
    ]);
    expect(await listEnumLabels(db, "source_status")).toEqual([
      "pending",
      "processing",
      "ready",
      "failed",
    ]);

    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "enums@example.com",
    );

    await expectDatabaseError(
      db.$client.query(
        `INSERT INTO public.sources (id, workspace_id, title, kind)
         VALUES ($1, $2, $3, $4)`,
        [crypto.randomUUID(), workspaceId, "Invalid kind", "ftp"],
      ),
      /invalid input value for enum source_kind/,
    );

    await expectDatabaseError(
      db.$client.query(
        `INSERT INTO public.sources (id, workspace_id, title, kind, status)
         VALUES ($1, $2, $3, $4, $5)`,
        [crypto.randomUUID(), workspaceId, "Invalid status", "paste", "stuck"],
      ),
      /invalid input value for enum source_status/,
    );
  });

  it("applies application UUID, status, count, and timestamp defaults and round-trips file bytes", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "defaults@example.com",
    );

    const [created] = await db
      .insert(schema.sources)
      .values({
        workspaceId,
        title: "Refund Policy",
        kind: "paste",
      })
      .returning();

    expect(created).toBeDefined();
    expect(created?.id).toMatch(UUID_PATTERN);
    expect(created?.workspaceId).toBe(workspaceId);
    expect(created?.title).toBe("Refund Policy");
    expect(created?.kind).toBe("paste");
    expect(created?.sourceUrl).toBeNull();
    expect(created?.fileName).toBeNull();
    expect(created?.mimeType).toBeNull();
    expect(created?.byteSize).toBeNull();
    expect(created?.fileBytes).toBeNull();
    expect(created?.rawText).toBeNull();
    expect(created?.status).toBe("pending");
    expect(created?.error).toBeNull();
    expect(created?.embeddingProvider).toBeNull();
    expect(created?.embeddingModel).toBeNull();
    expect(created?.chunkCount).toBe(0);
    expect(created?.createdAt).toBeInstanceOf(Date);
    expect(created?.updatedAt).toBeInstanceOf(Date);
    expect(created?.readyAt).toBeNull();

    const bytes = Buffer.from([0, 1, 2, 127, 128, 255]);
    const [withBytes] = await db
      .insert(schema.sources)
      .values({
        workspaceId,
        title: "Uploaded Handbook",
        kind: "upload",
        fileName: "handbook.pdf",
        mimeType: "application/pdf",
        byteSize: bytes.length,
        fileBytes: bytes,
        rawText: "Extracted handbook text",
      })
      .returning();

    expect(withBytes).toBeDefined();
    expect(Buffer.isBuffer(withBytes?.fileBytes)).toBe(true);
    expect(withBytes?.fileBytes).toEqual(bytes);
    expect(withBytes?.rawText).toBe("Extracted handbook text");

    const typeResult = await db.$client.query<{ type: string }>(
      `SELECT pg_typeof(file_bytes)::text AS type
       FROM public.sources
       WHERE id = $1`,
      [withBytes?.id],
    );
    expect(typeResult.rows).toEqual([{ type: "bytea" }]);
  });

  it("enforces workspace ownership and cascades source deletion from the workspace", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "ownership@example.com",
    );

    await expectDatabaseError(
      db.insert(schema.sources).values({
        workspaceId: crypto.randomUUID(),
        title: "Orphan source",
        kind: "paste",
      }),
      /violates foreign key constraint/,
    );

    await expectDatabaseError(
      db.$client.query(
        `INSERT INTO public.sources (id, workspace_id, title, kind)
         VALUES ($1, NULL, $2, $3)`,
        [crypto.randomUUID(), "Missing workspace", "paste"],
      ),
      /null value in column "workspace_id"/,
    );

    const [source] = await db
      .insert(schema.sources)
      .values({
        workspaceId,
        title: "Cascade source",
        kind: "url",
        sourceUrl: "https://example.com/guide",
      })
      .returning();

    expect(source).toBeDefined();

    await db
      .delete(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId));

    const remaining = await db
      .select()
      .from(schema.sources)
      .where(eq(schema.sources.id, source?.id ?? crypto.randomUUID()));
    expect(remaining).toHaveLength(0);
  });

  it("defines workspace composite indexes with descending created_at order", async () => {
    const { db } = requireSchemaTestContext(context);

    const indexes = await listIndexes(db, "sources");

    expect(indexes.map(({ indexName }) => indexName)).toEqual([
      "sources_pkey",
      "sources_workspace_created_at_idx",
      "sources_workspace_status_idx",
    ]);

    const createdAtIndex = indexes.find(
      ({ indexName }) => indexName === "sources_workspace_created_at_idx",
    );
    expect(createdAtIndex).toMatchObject({
      method: "btree",
      isUnique: false,
      isPrimary: false,
      predicate: null,
    });
    expect(createdAtIndex?.definition).toBe(
      "CREATE INDEX sources_workspace_created_at_idx ON public.sources USING btree (workspace_id, created_at DESC NULLS LAST)",
    );

    const statusIndex = indexes.find(
      ({ indexName }) => indexName === "sources_workspace_status_idx",
    );
    expect(statusIndex).toMatchObject({
      method: "btree",
      isUnique: false,
      isPrimary: false,
      predicate: null,
    });
    expect(statusIndex?.definition).toBe(
      "CREATE INDEX sources_workspace_status_idx ON public.sources USING btree (workspace_id, status)",
    );
  });
});
