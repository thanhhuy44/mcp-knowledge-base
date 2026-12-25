// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  expectDatabaseError,
  initializeSchemaTestContext,
  listColumnDefinitions,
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

const createSource = async (
  db: DatabaseClient,
  schema: SchemaModule,
  workspaceId: string,
  title: string,
): Promise<{ id: string }> => {
  const [source] = await db
    .insert(schema.sources)
    .values({ workspaceId, title, kind: "paste" })
    .returning();

  if (!source) {
    throw new Error("Failed to insert test source");
  }

  return { id: source.id };
};

const unitVector = (): number[] => {
  return Array.from({ length: 1536 }, (_, index) => (index === 0 ? 1 : 0));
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

describe("chunks schema", () => {
  it("defines the required columns, vector typmod, nullability, and defaults", async () => {
    const { db } = requireSchemaTestContext(context);

    const columns = await listColumnDefinitions(db, "public.chunks");

    expect(columns).toEqual([
      { columnName: "id", type: "uuid", notNull: true, defaultValue: null },
      {
        columnName: "workspace_id",
        type: "uuid",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "source_id",
        type: "uuid",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "ordinal",
        type: "integer",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "content",
        type: "text",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "char_count",
        type: "integer",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "embedding",
        type: "vector(1536)",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "created_at",
        type: "timestamp with time zone",
        notNull: true,
        defaultValue: "now()",
      },
    ]);
  });

  it("applies application UUID and timestamp defaults and persists 1536-dimensional embeddings", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "chunk-defaults@example.com",
    );
    const source = await createSource(db, schema, workspaceId, "Handbook");

    const embedding = unitVector();
    const [created] = await db
      .insert(schema.chunks)
      .values({
        workspaceId,
        sourceId: source.id,
        ordinal: 0,
        content: "Refund requests are accepted within 30 days.",
        charCount: 45,
        embedding,
      })
      .returning();

    expect(created).toBeDefined();
    expect(created?.id).toMatch(UUID_PATTERN);
    expect(created?.workspaceId).toBe(workspaceId);
    expect(created?.sourceId).toBe(source.id);
    expect(created?.ordinal).toBe(0);
    expect(created?.content).toBe(
      "Refund requests are accepted within 30 days.",
    );
    expect(created?.charCount).toBe(45);
    expect(created?.embedding).toHaveLength(1536);
    expect(created?.embedding[0]).toBe(1);
    expect(created?.embedding[1]).toBe(0);
    expect(created?.createdAt).toBeInstanceOf(Date);
  });

  it("rejects null and wrong-dimension embeddings", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "chunk-vector@example.com",
    );
    const source = await createSource(db, schema, workspaceId, "Handbook");

    await expectDatabaseError(
      db.$client.query(
        `INSERT INTO public.chunks
           (id, workspace_id, source_id, ordinal, content, char_count, embedding)
         VALUES ($1, $2, $3, $4, $5, $6, NULL)`,
        [
          crypto.randomUUID(),
          workspaceId,
          source.id,
          0,
          "Missing embedding",
          17,
        ],
      ),
      /null value in column "embedding"/,
    );

    await expectDatabaseError(
      db.insert(schema.chunks).values({
        workspaceId,
        sourceId: source.id,
        ordinal: 0,
        content: "Wrong dimensions",
        charCount: 17,
        embedding: Array.from({ length: 1535 }, () => 0),
      }),
      /expected 1536 dimensions/,
    );
  });

  it("enforces unique ordinal per source and permits the same ordinal in another source", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "chunk-ordinal@example.com",
    );
    const firstSource = await createSource(db, schema, workspaceId, "First");
    const secondSource = await createSource(db, schema, workspaceId, "Second");

    const [firstChunk] = await db
      .insert(schema.chunks)
      .values({
        workspaceId,
        sourceId: firstSource.id,
        ordinal: 0,
        content: "First chunk",
        charCount: 11,
        embedding: unitVector(),
      })
      .returning();
    expect(firstChunk).toBeDefined();

    await expectDatabaseError(
      db.insert(schema.chunks).values({
        workspaceId,
        sourceId: firstSource.id,
        ordinal: 0,
        content: "Duplicate ordinal",
        charCount: 17,
        embedding: unitVector(),
      }),
      /chunks_source_ordinal_unique/,
    );

    await expect(
      db.insert(schema.chunks).values({
        workspaceId,
        sourceId: firstSource.id,
        ordinal: 1,
        content: "Second ordinal",
        charCount: 14,
        embedding: unitVector(),
      }),
    ).resolves.toBeDefined();

    await expect(
      db.insert(schema.chunks).values({
        workspaceId,
        sourceId: secondSource.id,
        ordinal: 0,
        content: "Other source ordinal",
        charCount: 20,
        embedding: unitVector(),
      }),
    ).resolves.toBeDefined();
  });

  it("enforces workspace/source foreign keys and cascades from sources and workspaces", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "chunk-cascade@example.com",
    );
    const source = await createSource(db, schema, workspaceId, "Cascade");

    await expectDatabaseError(
      db.insert(schema.chunks).values({
        workspaceId: crypto.randomUUID(),
        sourceId: source.id,
        ordinal: 0,
        content: "Orphan workspace",
        charCount: 16,
        embedding: unitVector(),
      }),
      /violates foreign key constraint/,
    );

    await expectDatabaseError(
      db.insert(schema.chunks).values({
        workspaceId,
        sourceId: crypto.randomUUID(),
        ordinal: 0,
        content: "Orphan source",
        charCount: 13,
        embedding: unitVector(),
      }),
      /violates foreign key constraint/,
    );

    const [sourceChunk] = await db
      .insert(schema.chunks)
      .values({
        workspaceId,
        sourceId: source.id,
        ordinal: 0,
        content: "Chunk removed with source",
        charCount: 25,
        embedding: unitVector(),
      })
      .returning();
    const otherSource = await createSource(db, schema, workspaceId, "Other");
    const [workspaceChunk] = await db
      .insert(schema.chunks)
      .values({
        workspaceId,
        sourceId: otherSource.id,
        ordinal: 0,
        content: "Chunk removed with workspace",
        charCount: 28,
        embedding: unitVector(),
      })
      .returning();

    await db.delete(schema.sources).where(eq(schema.sources.id, source.id));

    const afterSourceDelete = await db
      .select()
      .from(schema.chunks)
      .where(eq(schema.chunks.id, sourceChunk?.id ?? crypto.randomUUID()));
    expect(afterSourceDelete).toHaveLength(0);

    await db
      .delete(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId));

    const afterWorkspaceDelete = await db
      .select()
      .from(schema.chunks)
      .where(eq(schema.chunks.id, workspaceChunk?.id ?? crypto.randomUUID()));
    expect(afterWorkspaceDelete).toHaveLength(0);
  });

  it("defines the composite, unique ordinal, and HNSW cosine indexes", async () => {
    const { db } = requireSchemaTestContext(context);

    const indexes = await listIndexes(db, "chunks");

    expect(indexes.map(({ indexName }) => indexName)).toEqual([
      "chunks_embedding_hnsw_idx",
      "chunks_pkey",
      "chunks_source_ordinal_unique",
      "chunks_workspace_source_idx",
    ]);

    const uniqueIndex = indexes.find(
      ({ indexName }) => indexName === "chunks_source_ordinal_unique",
    );
    expect(uniqueIndex).toMatchObject({
      method: "btree",
      isUnique: true,
      isPrimary: false,
      predicate: null,
    });
    expect(uniqueIndex?.definition).toBe(
      "CREATE UNIQUE INDEX chunks_source_ordinal_unique ON public.chunks USING btree (source_id, ordinal)",
    );

    const compositeIndex = indexes.find(
      ({ indexName }) => indexName === "chunks_workspace_source_idx",
    );
    expect(compositeIndex).toMatchObject({
      method: "btree",
      isUnique: false,
      isPrimary: false,
      predicate: null,
    });
    expect(compositeIndex?.definition).toBe(
      "CREATE INDEX chunks_workspace_source_idx ON public.chunks USING btree (workspace_id, source_id)",
    );

    const hnswIndex = indexes.find(
      ({ indexName }) => indexName === "chunks_embedding_hnsw_idx",
    );
    expect(hnswIndex).toMatchObject({
      method: "hnsw",
      isUnique: false,
      isPrimary: false,
      predicate: null,
    });
    expect(hnswIndex?.definition).toBe(
      "CREATE INDEX chunks_embedding_hnsw_idx ON public.chunks USING hnsw (embedding vector_cosine_ops)",
    );
  });
});
