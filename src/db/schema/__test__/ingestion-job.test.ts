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

describe("ingestion jobs schema", () => {
  it("defines the required columns, nullability, and defaults", async () => {
    const { db } = requireSchemaTestContext(context);

    const columns = await listColumnDefinitions(db, "public.ingestion_jobs");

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
        columnName: "status",
        type: "job_status",
        notNull: true,
        defaultValue: "'queued'::job_status",
      },
      {
        columnName: "attempts",
        type: "integer",
        notNull: true,
        defaultValue: "0",
      },
      {
        columnName: "max_attempts",
        type: "integer",
        notNull: true,
        defaultValue: "3",
      },
      {
        columnName: "run_at",
        type: "timestamp with time zone",
        notNull: true,
        defaultValue: "now()",
      },
      {
        columnName: "locked_at",
        type: "timestamp with time zone",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "last_error",
        type: "text",
        notNull: false,
        defaultValue: null,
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
    ]);
  });

  it("defines the job status enum and rejects invalid values", async () => {
    const { db, schema } = requireSchemaTestContext(context);

    expect(await listEnumLabels(db, "job_status")).toEqual([
      "queued",
      "running",
      "done",
      "failed",
    ]);

    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "job-enum@example.com",
    );
    const source = await createSource(db, schema, workspaceId, "Handbook");

    await expectDatabaseError(
      db.$client.query(
        `INSERT INTO public.ingestion_jobs
           (id, workspace_id, source_id, status)
         VALUES ($1, $2, $3, $4)`,
        [crypto.randomUUID(), workspaceId, source.id, "paused"],
      ),
      /invalid input value for enum job_status/,
    );
  });

  it("applies application UUID, status, attempts, and timestamp defaults", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "job-defaults@example.com",
    );
    const source = await createSource(db, schema, workspaceId, "Handbook");

    const [created] = await db
      .insert(schema.ingestionJobs)
      .values({ workspaceId, sourceId: source.id })
      .returning();

    expect(created).toBeDefined();
    expect(created?.id).toMatch(UUID_PATTERN);
    expect(created?.workspaceId).toBe(workspaceId);
    expect(created?.sourceId).toBe(source.id);
    expect(created?.status).toBe("queued");
    expect(created?.attempts).toBe(0);
    expect(created?.maxAttempts).toBe(3);
    expect(created?.runAt).toBeInstanceOf(Date);
    expect(created?.lockedAt).toBeNull();
    expect(created?.lastError).toBeNull();
    expect(created?.createdAt).toBeInstanceOf(Date);
    expect(created?.updatedAt).toBeInstanceOf(Date);
  });

  it("permits only one active queued or running job per source while allowing inactive rows", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "job-partial@example.com",
    );
    const source = await createSource(db, schema, workspaceId, "Handbook");
    const otherSource = await createSource(db, schema, workspaceId, "Other");

    const [firstJob] = await db
      .insert(schema.ingestionJobs)
      .values({ workspaceId, sourceId: source.id })
      .returning();
    if (!firstJob) {
      throw new Error("Failed to insert first ingestion job");
    }

    await expectDatabaseError(
      db.insert(schema.ingestionJobs).values({
        workspaceId,
        sourceId: source.id,
        status: "queued",
      }),
      /ingestion_jobs_active_source_unique/,
    );

    await expectDatabaseError(
      db.insert(schema.ingestionJobs).values({
        workspaceId,
        sourceId: source.id,
        status: "running",
      }),
      /ingestion_jobs_active_source_unique/,
    );

    const [runningJob] = await db
      .update(schema.ingestionJobs)
      .set({ status: "running", lockedAt: new Date() })
      .where(eq(schema.ingestionJobs.id, firstJob.id))
      .returning();
    expect(runningJob?.status).toBe("running");

    await expectDatabaseError(
      db.insert(schema.ingestionJobs).values({
        workspaceId,
        sourceId: source.id,
        status: "queued",
      }),
      /ingestion_jobs_active_source_unique/,
    );
    await expectDatabaseError(
      db.insert(schema.ingestionJobs).values({
        workspaceId,
        sourceId: source.id,
        status: "running",
      }),
      /ingestion_jobs_active_source_unique/,
    );

    await db
      .update(schema.ingestionJobs)
      .set({ status: "done" })
      .where(eq(schema.ingestionJobs.id, firstJob.id));

    await expect(
      db.insert(schema.ingestionJobs).values({
        workspaceId,
        sourceId: source.id,
        status: "done",
      }),
    ).resolves.toBeDefined();

    await expect(
      db.insert(schema.ingestionJobs).values({
        workspaceId,
        sourceId: source.id,
        status: "failed",
      }),
    ).resolves.toBeDefined();

    await expect(
      db.insert(schema.ingestionJobs).values({
        workspaceId,
        sourceId: source.id,
        status: "queued",
      }),
    ).resolves.toBeDefined();

    await expect(
      db.insert(schema.ingestionJobs).values({
        workspaceId,
        sourceId: otherSource.id,
        status: "queued",
      }),
    ).resolves.toBeDefined();
  });

  it("enforces workspace/source foreign keys and cascades from sources and workspaces", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "job-cascade@example.com",
    );
    const source = await createSource(db, schema, workspaceId, "Cascade");

    await expectDatabaseError(
      db.insert(schema.ingestionJobs).values({
        workspaceId: crypto.randomUUID(),
        sourceId: source.id,
      }),
      /violates foreign key constraint/,
    );

    await expectDatabaseError(
      db.insert(schema.ingestionJobs).values({
        workspaceId,
        sourceId: crypto.randomUUID(),
      }),
      /violates foreign key constraint/,
    );

    const [sourceJob] = await db
      .insert(schema.ingestionJobs)
      .values({ workspaceId, sourceId: source.id, status: "done" })
      .returning();

    const otherSource = await createSource(db, schema, workspaceId, "Other");
    const [workspaceJob] = await db
      .insert(schema.ingestionJobs)
      .values({ workspaceId, sourceId: otherSource.id, status: "done" })
      .returning();

    await db.delete(schema.sources).where(eq(schema.sources.id, source.id));
    const afterSourceDelete = await db
      .select()
      .from(schema.ingestionJobs)
      .where(eq(schema.ingestionJobs.id, sourceJob?.id ?? crypto.randomUUID()));
    expect(afterSourceDelete).toHaveLength(0);

    await db
      .delete(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId));
    const afterWorkspaceDelete = await db
      .select()
      .from(schema.ingestionJobs)
      .where(
        eq(schema.ingestionJobs.id, workspaceJob?.id ?? crypto.randomUUID()),
      );
    expect(afterWorkspaceDelete).toHaveLength(0);
  });

  it("defines the status/run_at composite index and partial active-source unique index", async () => {
    const { db } = requireSchemaTestContext(context);

    const indexes = await listIndexes(db, "ingestion_jobs");

    expect(indexes.map(({ indexName }) => indexName)).toEqual([
      "ingestion_jobs_active_source_unique",
      "ingestion_jobs_pkey",
      "ingestion_jobs_status_run_at_idx",
    ]);

    const statusIndex = indexes.find(
      ({ indexName }) => indexName === "ingestion_jobs_status_run_at_idx",
    );
    expect(statusIndex).toMatchObject({
      method: "btree",
      isUnique: false,
      isPrimary: false,
      predicate: null,
    });
    expect(statusIndex?.definition).toBe(
      "CREATE INDEX ingestion_jobs_status_run_at_idx ON public.ingestion_jobs USING btree (status, run_at)",
    );

    const activeIndex = indexes.find(
      ({ indexName }) => indexName === "ingestion_jobs_active_source_unique",
    );
    expect(activeIndex).toMatchObject({
      method: "btree",
      isUnique: true,
      isPrimary: false,
    });
    expect(activeIndex?.predicate).not.toBeNull();
    expect(activeIndex?.predicate).toContain("status");
    expect(activeIndex?.predicate).toContain("'queued'::job_status");
    expect(activeIndex?.predicate).toContain("'running'::job_status");
    expect(activeIndex?.definition).toContain(
      "CREATE UNIQUE INDEX ingestion_jobs_active_source_unique ON public.ingestion_jobs USING btree (source_id) WHERE ",
    );
  });
});
