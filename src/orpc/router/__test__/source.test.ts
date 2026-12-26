// @vitest-environment node
import {
  call,
  createRouterClient,
  ORPCError,
  type RouterClient,
} from "@orpc/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import type * as MockEmbeddingsApi from "@/lib/ai/mock-embeddings";
import type * as AuthApi from "@/lib/auth";
import type * as WorkerApi from "@/lib/ingest/worker";
import type router from "@/orpc/router";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

type AppRouter = typeof router;
type SourceRouterClient = RouterClient<AppRouter>;

interface SourceRouterTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
  router: AppRouter;
  auth: typeof AuthApi.auth;
  worker: typeof WorkerApi;
  mockEmbeddings: typeof MockEmbeddingsApi;
}

interface SignedUpUser {
  id: string;
  email: string;
  headers: Headers;
}

interface CreatePasteFixture {
  title: string;
  text: string;
  sourceId: string;
}

type RawProcedure = (input: unknown) => Promise<unknown>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

const METADATA_KEYS = [
  "byteSize",
  "chunkCount",
  "createdAt",
  "embeddingModel",
  "embeddingProvider",
  "error",
  "fileName",
  "id",
  "kind",
  "mimeType",
  "readyAt",
  "sourceUrl",
  "status",
  "title",
  "updatedAt",
];

const GET_KEYS = [
  ...METADATA_KEYS,
  "chunks",
  "rawTextPreview",
  "rawTextTruncated",
];

const CHUNK_KEYS = ["charCount", "content", "createdAt", "id", "ordinal"];

let context: SourceRouterTestContext | undefined;

const requireContext = (): SourceRouterTestContext => {
  if (!context) {
    throw new Error(
      "Source router integration test context is not initialized",
    );
  }
  return context;
};

const expectMetadataShape = (value: object): void => {
  expect(Object.keys(value).sort()).toEqual([...METADATA_KEYS]);
  const record = value as Record<string, unknown>;
  expect(record.rawText).toBeUndefined();
  expect(record.fileBytes).toBeUndefined();
  expect(record.workspaceId).toBeUndefined();
};

const expectGetShape = (value: object): void => {
  expect(Object.keys(value).sort()).toEqual([...GET_KEYS].sort());
  const record = value as Record<string, unknown>;
  expect(record.rawText).toBeUndefined();
  expect(record.fileBytes).toBeUndefined();
  expect(record.workspaceId).toBeUndefined();
};

const asRawProcedure = <TProcedure>(procedure: TProcedure): RawProcedure => {
  return procedure as unknown as RawProcedure;
};

const expectORPCError = async (
  promise: Promise<unknown>,
  code: string,
): Promise<ORPCError<string, unknown>> => {
  let caught: unknown;
  let rejected = false;

  try {
    await promise;
  } catch (error) {
    rejected = true;
    caught = error;
  }

  if (!rejected) {
    throw new Error(`Expected ORPCError with code ${code} but call succeeded`);
  }

  expect(caught).toBeInstanceOf(ORPCError);
  const orpcError = caught as ORPCError<string, unknown>;
  expect(orpcError.code).toBe(code);
  expect(orpcError).toBeInstanceOf(Error);
  return orpcError;
};

const createClient = (
  active: SourceRouterTestContext,
  headers: Headers,
): SourceRouterClient => {
  return createRouterClient(active.router, { context: { headers } });
};

const signUp = async (
  active: SourceRouterTestContext,
  email: string,
  name = "Source Test User",
): Promise<SignedUpUser> => {
  const response = await active.auth.api.signUpEmail({
    body: { name, email, password: "password123" },
    asResponse: true,
  });

  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user: { id: string; email: string };
  };

  const cookieHeader = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0]?.trim() ?? "")
    .filter((cookie) => cookie.length > 0)
    .join("; ");

  expect(cookieHeader.length).toBeGreaterThan(0);
  return {
    id: payload.user.id,
    email: payload.user.email,
    headers: new Headers({ cookie: cookieHeader }),
  };
};

const getWorkspaceIdForUser = async (
  active: SourceRouterTestContext,
  userId: string,
): Promise<string> => {
  const [workspace] = await active.db
    .select({ id: active.schema.workspaces.id })
    .from(active.schema.workspaces)
    .where(eq(active.schema.workspaces.ownerUserId, userId))
    .limit(1);

  if (!workspace) {
    throw new Error("Workspace not found for test user");
  }

  return workspace.id;
};

const createPaste = async (
  client: SourceRouterClient,
  title: string,
  text: string,
): Promise<CreatePasteFixture> => {
  const created = await client.source.createPaste({ title, text });
  return { title, text, sourceId: created.id };
};

const setSourceCreatedAt = async (
  active: SourceRouterTestContext,
  sourceId: string,
  createdAt: Date,
): Promise<void> => {
  await active.db
    .update(active.schema.sources)
    .set({ createdAt })
    .where(eq(active.schema.sources.id, sourceId));
};

const sortIdsDescending = (ids: string[]): string[] => {
  return [...ids].sort((left, right) => (left < right ? 1 : -1));
};

const insertChunk = async (
  active: SourceRouterTestContext,
  input: {
    workspaceId: string;
    sourceId: string;
    ordinal: number;
    content: string;
  },
): Promise<{ id: string }> => {
  const [embedding] = await active.mockEmbeddings.mockEmbeddingProvider.embed([
    input.content,
  ]);

  if (!embedding) {
    throw new Error("Failed to embed test chunk");
  }

  const [chunk] = await active.db
    .insert(active.schema.chunks)
    .values({
      workspaceId: input.workspaceId,
      sourceId: input.sourceId,
      ordinal: input.ordinal,
      content: input.content,
      charCount: input.content.length,
      embedding,
    })
    .returning({ id: active.schema.chunks.id });

  if (!chunk) {
    throw new Error("Failed to insert test chunk");
  }

  return chunk;
};

const installFailingJobInsertTrigger = async (
  active: SourceRouterTestContext,
): Promise<void> => {
  await active.db.$client.query(`
    CREATE OR REPLACE FUNCTION source_test_fail_job_insert()
    RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'forced ingestion_jobs insert failure';
    END;
    $$ LANGUAGE plpgsql;
    DROP TRIGGER IF EXISTS source_test_fail_job_insert_trigger
      ON ingestion_jobs;
    CREATE TRIGGER source_test_fail_job_insert_trigger
      BEFORE INSERT ON ingestion_jobs
      FOR EACH ROW EXECUTE FUNCTION source_test_fail_job_insert();
  `);
};

const removeFailingJobInsertTrigger = async (
  active: SourceRouterTestContext,
): Promise<void> => {
  await active.db.$client.query(`
    DROP TRIGGER IF EXISTS source_test_fail_job_insert_trigger
      ON ingestion_jobs;
    DROP FUNCTION IF EXISTS source_test_fail_job_insert();
  `);
};

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const [
      dbModule,
      schemaModule,
      routerModule,
      authModule,
      workerModule,
      mockEmbeddingsModule,
    ] = await Promise.all([
      import("@/db"),
      import("@/db/schema"),
      import("@/orpc/router"),
      import("@/lib/auth"),
      import("@/lib/ingest/worker"),
      import("@/lib/ai/mock-embeddings"),
    ]);

    context = {
      database,
      db: dbModule.db,
      schema: schemaModule,
      router: routerModule.default,
      auth: authModule.auth,
      worker: workerModule,
      mockEmbeddings: mockEmbeddingsModule,
    };
  } catch (error) {
    await database.close();
    throw error;
  }
});

beforeEach(async () => {
  await requireContext().database.reset();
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

describe("source.createPaste", () => {
  it("creates a pending paste source and queued job atomically in the personal workspace", async () => {
    const active = requireContext();
    const alice = await signUp(active, "create-paste@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const rawTitle = "  Refund — Handbook  ";
    const text =
      "Résumé policy: customers may request a refund within 30 days. ✓";
    const expectedByteSize = new TextEncoder().encode(text).byteLength;

    const created = await client.source.createPaste({
      title: rawTitle,
      text,
    });

    expect(created.id).toMatch(UUID_PATTERN);
    expectMetadataShape(created);
    expect(created).toMatchObject({
      title: "Refund — Handbook",
      kind: "paste",
      status: "pending",
      error: null,
      chunkCount: 0,
      byteSize: expectedByteSize,
      sourceUrl: null,
      fileName: null,
      mimeType: null,
      embeddingProvider: null,
      embeddingModel: null,
      readyAt: null,
    });
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toBeInstanceOf(Date);
    expect(expectedByteSize).toBeGreaterThan(text.length);

    const [sourceRow] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, created.id));
    expect(sourceRow).toMatchObject({
      id: created.id,
      workspaceId,
      title: "Refund — Handbook",
      kind: "paste",
      rawText: text,
      byteSize: expectedByteSize,
      fileBytes: null,
      status: "pending",
      error: null,
      chunkCount: 0,
      embeddingProvider: null,
      embeddingModel: null,
      readyAt: null,
    });

    const jobs = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, created.id));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      workspaceId,
      sourceId: created.id,
      status: "queued",
      attempts: 0,
      maxAttempts: 3,
      lockedAt: null,
      lastError: null,
    });
    expect(jobs[0]?.runAt).toBeInstanceOf(Date);
    expect(jobs[0]?.id).toMatch(UUID_PATTERN);
  });

  it("rolls back the source insert when the queued job insert fails", async () => {
    const active = requireContext();
    const alice = await signUp(active, "create-paste-rollback@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);

    await installFailingJobInsertTrigger(active);
    try {
      await expect(
        client.source.createPaste({
          title: "Rollback Handbook",
          text: "This source must not survive a failed job insert.",
        }),
      ).rejects.toBeInstanceOf(Error);
    } finally {
      await removeFailingJobInsertTrigger(active);
    }

    const sourcesAfterFailure = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.workspaceId, workspaceId));
    const jobsAfterFailure = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.workspaceId, workspaceId));
    expect(sourcesAfterFailure).toEqual([]);
    expect(jobsAfterFailure).toEqual([]);

    const retried = await client.source.createPaste({
      title: "Recovered Handbook",
      text: "After trigger cleanup the source and queued job persist together.",
    });
    expect(retried.status).toBe("pending");
    const jobsAfterRetry = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, retried.id));
    expect(jobsAfterRetry).toHaveLength(1);
    expect(jobsAfterRetry[0]?.status).toBe("queued");
  });
});

describe("source.list", () => {
  it("lists metadata newest first with a stable id tie-break and paginates totals", async () => {
    const active = requireContext();
    const alice = await signUp(active, "list-pagination@example.com");
    const client = createClient(active, alice.headers);

    const first = await createPaste(
      client,
      "First",
      "First source text content.",
    );
    const second = await createPaste(
      client,
      "Second",
      "Second source text content.",
    );
    const equalOld = await createPaste(
      client,
      "Equal Old",
      "Equal old source text content.",
    );
    const equalNew = await createPaste(
      client,
      "Equal New",
      "Equal new source text content.",
    );
    const newest = await createPaste(
      client,
      "Newest",
      "Newest source text content.",
    );

    await setSourceCreatedAt(
      active,
      first.sourceId,
      new Date("2026-01-01T00:00:00Z"),
    );
    await setSourceCreatedAt(
      active,
      second.sourceId,
      new Date("2026-01-02T00:00:00Z"),
    );
    await setSourceCreatedAt(
      active,
      equalOld.sourceId,
      new Date("2026-01-03T00:00:00Z"),
    );
    await setSourceCreatedAt(
      active,
      equalNew.sourceId,
      new Date("2026-01-03T00:00:00Z"),
    );
    await setSourceCreatedAt(
      active,
      newest.sourceId,
      new Date("2026-01-04T00:00:00Z"),
    );

    const [tiedFirst, tiedSecond] = sortIdsDescending([
      equalOld.sourceId,
      equalNew.sourceId,
    ]);
    const expectedOrder = [
      newest.sourceId,
      tiedFirst,
      tiedSecond,
      second.sourceId,
      first.sourceId,
    ];

    const defaultPage = await client.source.list({});
    expect(Object.keys(defaultPage).sort()).toEqual(["data", "pagination"]);
    expect(defaultPage.pagination).toEqual({ page: 1, limit: 10, total: 5 });
    expect(defaultPage.data.map((item) => item.id)).toEqual(expectedOrder);
    for (const item of defaultPage.data) {
      expectMetadataShape(item);
      expect(item.status).toBe("pending");
      expect(item.kind).toBe("paste");
    }

    const pageOne = await client.source.list({ page: 1, limit: 2 });
    expect(pageOne.pagination).toEqual({ page: 1, limit: 2, total: 5 });
    expect(pageOne.data.map((item) => item.id)).toEqual(
      expectedOrder.slice(0, 2),
    );

    const pageTwo = await client.source.list({ page: 2, limit: 2 });
    expect(pageTwo.pagination).toEqual({ page: 2, limit: 2, total: 5 });
    expect(pageTwo.data.map((item) => item.id)).toEqual(
      expectedOrder.slice(2, 4),
    );

    const pageThree = await client.source.list({ page: 3, limit: 2 });
    expect(pageThree.pagination).toEqual({ page: 3, limit: 2, total: 5 });
    expect(pageThree.data.map((item) => item.id)).toEqual(
      expectedOrder.slice(4),
    );

    const pageBeyond = await client.source.list({ page: 4, limit: 2 });
    expect(pageBeyond).toEqual({
      data: [],
      pagination: { page: 4, limit: 2, total: 5 },
    });

    const maxLimit = await client.source.list({ page: 1, limit: 100 });
    expect(maxLimit.pagination).toEqual({ page: 1, limit: 100, total: 5 });
    expect(maxLimit.data).toHaveLength(5);
  });

  it("filters by status, kind, case-insensitive trimmed title q, and scoped totals", async () => {
    const active = requireContext();
    const alice = await signUp(active, "list-filters@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);

    const pendingPaste = await createPaste(
      client,
      "Refund Policy Guide",
      "Pending paste text content.",
    );
    const readyPaste = await createPaste(
      client,
      "refund FAQ",
      "Ready paste text content.",
    );
    const urlSource = await createPaste(
      client,
      "Billing handbook",
      "Body mentions refund but title does not.",
    );
    const uploadSource = await createPaste(
      client,
      "REFUND upload",
      "Upload placeholder text content.",
    );
    const processingPaste = await createPaste(
      client,
      "Refund old",
      "Processing paste text content.",
    );

    await active.db
      .update(active.schema.sources)
      .set({
        status: "ready",
        embeddingProvider: "mock",
        embeddingModel: "mock-hash-v1",
      })
      .where(eq(active.schema.sources.id, readyPaste.sourceId));
    await active.db
      .update(active.schema.sources)
      .set({
        kind: "url",
        status: "pending",
        sourceUrl: "https://example.com/billing",
      })
      .where(eq(active.schema.sources.id, urlSource.sourceId));
    await active.db
      .update(active.schema.sources)
      .set({
        kind: "upload",
        status: "failed",
        error: "Unsupported upload in P0 slice",
        fileName: "refund.pdf",
        mimeType: "application/pdf",
        byteSize: 1234,
      })
      .where(eq(active.schema.sources.id, uploadSource.sourceId));
    await active.db
      .update(active.schema.sources)
      .set({ status: "processing" })
      .where(eq(active.schema.sources.id, processingPaste.sourceId));

    const readyOnly = await client.source.list({ status: "ready" });
    expect(readyOnly.pagination).toEqual({ page: 1, limit: 10, total: 1 });
    expect(readyOnly.data.map((item) => item.id)).toEqual([
      readyPaste.sourceId,
    ]);
    expect(readyOnly.data[0]).toMatchObject({
      status: "ready",
      chunkCount: 0,
      embeddingProvider: "mock",
      embeddingModel: "mock-hash-v1",
    });
    expectMetadataShape(readyOnly.data[0] ?? {});

    const urlOnly = await client.source.list({ kind: "url" });
    expect(urlOnly.pagination).toEqual({ page: 1, limit: 10, total: 1 });
    expect(urlOnly.data.map((item) => item.id)).toEqual([urlSource.sourceId]);
    expect(urlOnly.data[0]?.sourceUrl).toBe("https://example.com/billing");

    const failedUploads = await client.source.list({
      kind: "upload",
      status: "failed",
    });
    expect(failedUploads.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 1,
    });
    expect(failedUploads.data.map((item) => item.id)).toEqual([
      uploadSource.sourceId,
    ]);
    expect(failedUploads.data[0]).toMatchObject({
      fileName: "refund.pdf",
      mimeType: "application/pdf",
      byteSize: 1234,
      error: "Unsupported upload in P0 slice",
    });

    const refundTitleMatches = await client.source.list({ q: "  REFUND  " });
    expect(refundTitleMatches.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 4,
    });
    expect(refundTitleMatches.data.map((item) => item.id).sort()).toEqual(
      [
        pendingPaste.sourceId,
        readyPaste.sourceId,
        uploadSource.sourceId,
        processingPaste.sourceId,
      ].sort(),
    );
    expect(refundTitleMatches.data.map((item) => item.id)).not.toContain(
      urlSource.sourceId,
    );

    const blankQuery = await client.source.list({ q: "   " });
    expect(blankQuery.pagination).toEqual({ page: 1, limit: 10, total: 5 });
    expect(blankQuery.data).toHaveLength(5);

    const combined = await client.source.list({
      q: "refund",
      status: "pending",
      kind: "paste",
    });
    expect(combined.pagination).toEqual({ page: 1, limit: 10, total: 1 });
    expect(combined.data.map((item) => item.id)).toEqual([
      pendingPaste.sourceId,
    ]);

    const filteredPage = await client.source.list({
      q: "refund",
      page: 2,
      limit: 2,
    });
    expect(filteredPage.pagination).toEqual({ page: 2, limit: 2, total: 4 });
    expect(filteredPage.data).toHaveLength(2);
    expect(filteredPage.data.map((item) => item.id)).not.toContain(
      urlSource.sourceId,
    );

    const allWorkspaceSources = await active.db
      .select({ id: active.schema.sources.id })
      .from(active.schema.sources)
      .where(eq(active.schema.sources.workspaceId, workspaceId));
    expect(allWorkspaceSources).toHaveLength(5);
  });

  it("exposes ready status and chunkCount after real worker ingestion", async () => {
    const active = requireContext();
    const alice = await signUp(active, "list-worker-ready@example.com");
    const client = createClient(active, alice.headers);
    const created = await createPaste(
      client,
      "Refund Ready",
      "Refund requests are accepted within 30 days of purchase.",
    );

    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);

    const readyList = await client.source.list({ status: "ready" });
    expect(readyList.pagination).toEqual({ page: 1, limit: 10, total: 1 });
    const [readyItem] = readyList.data;
    expect(readyItem).toBeDefined();
    expectMetadataShape(readyItem ?? {});
    expect(readyItem).toMatchObject({
      id: created.sourceId,
      title: "Refund Ready",
      kind: "paste",
      status: "ready",
      error: null,
      embeddingProvider: "mock",
      embeddingModel: "mock-hash-v1",
    });
    expect(readyItem?.chunkCount).toBeGreaterThan(0);
    expect(readyItem?.readyAt).toBeInstanceOf(Date);
  });

  it("isolates list items and totals from another workspace", async () => {
    const active = requireContext();
    const alice = await signUp(active, "list-isolation-alice@example.com");
    const bob = await signUp(active, "list-isolation-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);

    const aliceSource = await createPaste(
      aliceClient,
      "Zebra Refund Secret",
      "Alice only refund policy content.",
    );
    const bobSource = await createPaste(
      bobClient,
      "Bob Refund Public",
      "Bob only refund policy content.",
    );

    const aliceList = await aliceClient.source.list({});
    expect(aliceList.pagination).toEqual({ page: 1, limit: 10, total: 1 });
    expect(aliceList.data.map((item) => item.id)).toEqual([
      aliceSource.sourceId,
    ]);

    const bobList = await bobClient.source.list({});
    expect(bobList.pagination).toEqual({ page: 1, limit: 10, total: 1 });
    expect(bobList.data.map((item) => item.id)).toEqual([bobSource.sourceId]);

    const bobFiltered = await bobClient.source.list({ q: "Zebra" });
    expect(bobFiltered).toEqual({
      data: [],
      pagination: { page: 1, limit: 10, total: 0 },
    });

    const bobRefund = await bobClient.source.list({ q: "refund" });
    expect(bobRefund.pagination).toEqual({ page: 1, limit: 10, total: 1 });
    expect(bobRefund.data.map((item) => item.id)).toEqual([bobSource.sourceId]);
    expect(bobRefund.data.map((item) => item.id)).not.toContain(
      aliceSource.sourceId,
    );
  });
});

describe("source.get", () => {
  it("returns ready metadata, raw preview, and ordered chunk metadata without embeddings after real ingestion", async () => {
    const active = requireContext();
    const alice = await signUp(active, "get-ready@example.com");
    const client = createClient(active, alice.headers);
    const text =
      "Refund requests are accepted within 30 days.\n\nSupport replies within two business days.";
    const created = await createPaste(client, "Refund Policy", text);

    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);

    const detail = await client.source.get({ id: created.sourceId });
    expectGetShape(detail);
    expect(detail).toMatchObject({
      id: created.sourceId,
      title: "Refund Policy",
      kind: "paste",
      status: "ready",
      error: null,
      chunkCount: 1,
      byteSize: new TextEncoder().encode(text).byteLength,
      embeddingProvider: "mock",
      embeddingModel: "mock-hash-v1",
      rawTextPreview: text,
      rawTextTruncated: false,
    });
    expect(detail.readyAt).toBeInstanceOf(Date);
    expect(detail.createdAt).toBeInstanceOf(Date);
    expect(detail.updatedAt).toBeInstanceOf(Date);
    expect(detail.chunks).toHaveLength(1);

    const [chunk] = detail.chunks;
    expect(chunk).toBeDefined();
    expect(Object.keys(chunk ?? {}).sort()).toEqual([...CHUNK_KEYS]);
    expect(chunk).toMatchObject({
      ordinal: 0,
      content: text,
      charCount: text.length,
    });
    expect(chunk?.id).toMatch(UUID_PATTERN);
    expect(chunk?.createdAt).toBeInstanceOf(Date);
    const chunkRecord = chunk as unknown as Record<string, unknown>;
    expect(chunkRecord.embedding).toBeUndefined();
    expect(chunkRecord.workspaceId).toBeUndefined();
    expect(chunkRecord.sourceId).toBeUndefined();
  });

  it("caps rawTextPreview at 5000 characters, flags truncation at boundaries, and orders chunks by ordinal", async () => {
    const active = requireContext();
    const alice = await signUp(active, "get-boundary@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const text5000 = "A".repeat(5000);
    const text5001 = "B".repeat(5001);

    const exactly5000 = await createPaste(client, "Exactly 5000", text5000);
    const over5000 = await createPaste(client, "Over 5000", text5001);

    const [nullTextSource] = await active.db
      .insert(active.schema.sources)
      .values({
        workspaceId,
        title: "No Text Yet",
        kind: "paste",
        rawText: null,
        status: "pending",
      })
      .returning({ id: active.schema.sources.id });
    if (!nullTextSource) {
      throw new Error("Failed to insert null-text source fixture");
    }

    await insertChunk(active, {
      workspaceId,
      sourceId: exactly5000.sourceId,
      ordinal: 2,
      content: "Chunk ordinal two content.",
    });
    await insertChunk(active, {
      workspaceId,
      sourceId: exactly5000.sourceId,
      ordinal: 0,
      content: "Chunk ordinal zero content.",
    });
    await insertChunk(active, {
      workspaceId,
      sourceId: exactly5000.sourceId,
      ordinal: 1,
      content: "Chunk ordinal one content.",
    });
    await active.db
      .update(active.schema.sources)
      .set({ chunkCount: 3 })
      .where(eq(active.schema.sources.id, exactly5000.sourceId));

    const exactlyDetail = await client.source.get({
      id: exactly5000.sourceId,
    });
    expectGetShape(exactlyDetail);
    expect(exactlyDetail.rawTextPreview).toBe(text5000);
    expect(exactlyDetail.rawTextPreview).toHaveLength(5000);
    expect(exactlyDetail.rawTextTruncated).toBe(false);
    expect(exactlyDetail.chunkCount).toBe(3);
    expect(exactlyDetail.chunks.map((chunk) => chunk.ordinal)).toEqual([
      0, 1, 2,
    ]);
    expect(exactlyDetail.chunks.map((chunk) => chunk.content)).toEqual([
      "Chunk ordinal zero content.",
      "Chunk ordinal one content.",
      "Chunk ordinal two content.",
    ]);
    for (const chunk of exactlyDetail.chunks) {
      expect(Object.keys(chunk).sort()).toEqual([...CHUNK_KEYS]);
      const chunkRecord = chunk as unknown as Record<string, unknown>;
      expect(chunkRecord.embedding).toBeUndefined();
      expect(chunkRecord.workspaceId).toBeUndefined();
    }

    const overDetail = await client.source.get({ id: over5000.sourceId });
    expect(overDetail.rawTextPreview).toBe(text5001.slice(0, 5000));
    expect(overDetail.rawTextPreview).toHaveLength(5000);
    expect(overDetail.rawTextTruncated).toBe(true);
    expect(overDetail.chunks).toEqual([]);

    const nullDetail = await client.source.get({ id: nullTextSource.id });
    expect(nullDetail.rawTextPreview).toBeNull();
    expect(nullDetail.rawTextTruncated).toBe(false);
    expect(nullDetail.chunks).toEqual([]);
  });

  it("returns NOT_FOUND for missing and cross-workspace sources without leaking data", async () => {
    const active = requireContext();
    const alice = await signUp(active, "get-isolation-alice@example.com");
    const bob = await signUp(active, "get-isolation-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);
    const aliceSource = await createPaste(
      aliceClient,
      "Alice Handbook",
      "Alice only handbook contents for lookup.",
    );

    const crossWorkspace = await expectORPCError(
      bobClient.source.get({ id: aliceSource.sourceId }),
      "NOT_FOUND",
    );
    expect(crossWorkspace.message).toBe("Source not found");

    const missing = await expectORPCError(
      bobClient.source.get({ id: crypto.randomUUID() }),
      "NOT_FOUND",
    );
    expect(missing.message).toBe("Source not found");

    const aliceDetail = await aliceClient.source.get({
      id: aliceSource.sourceId,
    });
    expect(aliceDetail.title).toBe("Alice Handbook");
    expect(aliceDetail.rawTextPreview).toBe(
      "Alice only handbook contents for lookup.",
    );
  });
});

describe("source.delete", () => {
  it("deletes ready and queued sources, cascading chunks and jobs, and returns NOT_FOUND when already deleted", async () => {
    const active = requireContext();
    const alice = await signUp(active, "delete-cascade@example.com");
    const client = createClient(active, alice.headers);
    const readySource = await createPaste(
      client,
      "Ready To Delete",
      "Refund policy content that will be ingested before deletion.",
    );
    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);

    const readyChunksBefore = await active.db
      .select()
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.sourceId, readySource.sourceId));
    const readyJobsBefore = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, readySource.sourceId));
    expect(readyChunksBefore.length).toBeGreaterThan(0);
    expect(readyJobsBefore).toHaveLength(1);
    expect(readyJobsBefore[0]?.status).toBe("done");

    const queuedSource = await createPaste(
      client,
      "Queued To Delete",
      "Queued paste source that has not been processed yet.",
    );
    const queuedJobsBefore = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, queuedSource.sourceId));
    expect(queuedJobsBefore).toHaveLength(1);
    expect(queuedJobsBefore[0]?.status).toBe("queued");

    const readyDeleteResult = await client.source.delete({
      id: readySource.sourceId,
    });
    expect(readyDeleteResult).toEqual({ success: true });
    expect(Object.keys(readyDeleteResult)).toEqual(["success"]);

    expect(
      await active.db
        .select()
        .from(active.schema.sources)
        .where(eq(active.schema.sources.id, readySource.sourceId)),
    ).toEqual([]);
    expect(
      await active.db
        .select()
        .from(active.schema.chunks)
        .where(eq(active.schema.chunks.sourceId, readySource.sourceId)),
    ).toEqual([]);
    expect(
      await active.db
        .select()
        .from(active.schema.ingestionJobs)
        .where(eq(active.schema.ingestionJobs.sourceId, readySource.sourceId)),
    ).toEqual([]);

    const queuedDeleteResult = await client.source.delete({
      id: queuedSource.sourceId,
    });
    expect(queuedDeleteResult).toEqual({ success: true });
    expect(
      await active.db
        .select()
        .from(active.schema.sources)
        .where(eq(active.schema.sources.id, queuedSource.sourceId)),
    ).toEqual([]);
    expect(
      await active.db
        .select()
        .from(active.schema.ingestionJobs)
        .where(eq(active.schema.ingestionJobs.sourceId, queuedSource.sourceId)),
    ).toEqual([]);

    const repeated = await expectORPCError(
      client.source.delete({ id: readySource.sourceId }),
      "NOT_FOUND",
    );
    expect(repeated.message).toBe("Source not found");
    const missing = await expectORPCError(
      client.source.delete({ id: crypto.randomUUID() }),
      "NOT_FOUND",
    );
    expect(missing.message).toBe("Source not found");
  });

  it("returns NOT_FOUND for cross-workspace delete and leaves both workspaces untouched", async () => {
    const active = requireContext();
    const alice = await signUp(active, "delete-isolation-alice@example.com");
    const bob = await signUp(active, "delete-isolation-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);
    const aliceSource = await createPaste(
      aliceClient,
      "Alice Keep",
      "Alice source content must remain after Bob attempts delete.",
    );
    const bobSource = await createPaste(
      bobClient,
      "Bob Keep",
      "Bob source content must remain after cross-workspace delete fails.",
    );

    const crossDelete = await expectORPCError(
      bobClient.source.delete({ id: aliceSource.sourceId }),
      "NOT_FOUND",
    );
    expect(crossDelete.message).toBe("Source not found");

    const aliceRemaining = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, aliceSource.sourceId));
    const aliceJobsRemaining = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, aliceSource.sourceId));
    expect(aliceRemaining).toHaveLength(1);
    expect(aliceJobsRemaining).toHaveLength(1);

    const bobRemaining = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, bobSource.sourceId));
    expect(bobRemaining).toHaveLength(1);

    const aliceDetail = await aliceClient.source.get({
      id: aliceSource.sourceId,
    });
    expect(aliceDetail.title).toBe("Alice Keep");
    const bobList = await bobClient.source.list({});
    expect(bobList.pagination).toEqual({ page: 1, limit: 10, total: 1 });
    expect(bobList.data.map((item) => item.id)).toEqual([bobSource.sourceId]);
  });
});

describe("source authentication and validation", () => {
  it("rejects missing or invalid session cookies for all source procedures", async () => {
    const active = requireContext();
    const anonymous = createClient(active, new Headers());
    const invalidSession = createClient(
      active,
      new Headers({
        cookie: "better-auth.session_token=invalid-session-token",
      }),
    );
    const missingSourceId = crypto.randomUUID();
    const createInput = {
      title: "Unauthenticated Handbook",
      text: "This request should be rejected before storage.",
    };
    const uploadInput = {
      fileName: "unauth.md",
      mimeType: "text/markdown",
      fileBase64: Buffer.from("unauthenticated upload").toString("base64"),
    };

    const clients: SourceRouterClient[] = [anonymous, invalidSession];
    for (const client of clients) {
      await expectORPCError(client.source.list({}), "UNAUTHORIZED");
      await expectORPCError(
        client.source.createPaste(createInput),
        "UNAUTHORIZED",
      );
      await expectORPCError(
        client.source.createUpload(uploadInput),
        "UNAUTHORIZED",
      );
      await expectORPCError(
        client.source.createUrl({ url: "https://example.com/" }),
        "UNAUTHORIZED",
      );
      await expectORPCError(
        client.source.retry({ id: missingSourceId }),
        "UNAUTHORIZED",
      );
      await expectORPCError(
        client.source.get({ id: missingSourceId }),
        "UNAUTHORIZED",
      );
      await expectORPCError(
        client.source.delete({ id: missingSourceId }),
        "UNAUTHORIZED",
      );
    }

    const missingHeaders = await expectORPCError(
      call(active.router.source.list, {}, { context: {} }),
      "UNAUTHORIZED",
    );
    expect(missingHeaders.message).toBe("Missing request headers");
  });

  it("rejects invalid createPaste, list, get, and delete inputs", async () => {
    const active = requireContext();
    const alice = await signUp(active, "validation@example.com");
    const client = createClient(active, alice.headers);
    const rawCreate = asRawProcedure(client.source.createPaste);
    const rawList = asRawProcedure(client.source.list);
    const rawGet = asRawProcedure(client.source.get);
    const rawDelete = asRawProcedure(client.source.delete);

    const invalidCreateInputs: unknown[] = [
      { title: "", text: "valid text" },
      { title: "   ", text: "valid text" },
      { title: "a".repeat(201), text: "valid text" },
      { title: "valid", text: "" },
      { title: "valid" },
      { text: "valid text" },
      { title: 123, text: "valid text" },
      { title: "valid", text: null },
    ];
    for (const input of invalidCreateInputs) {
      await expectORPCError(rawCreate(input), "BAD_REQUEST");
    }

    const oversizedPaste = await expectORPCError(
      rawCreate({ title: "valid", text: "x".repeat(1_000_001) }),
      "PAYLOAD_TOO_LARGE",
    );
    expect(oversizedPaste.message).toContain("1000000");

    const invalidListInputs: unknown[] = [
      { page: 0 },
      { page: -1 },
      { page: 1.5 },
      { page: "1" },
      { limit: 0 },
      { limit: 101 },
      { limit: 1.5 },
      { status: "archived" },
      { kind: "pdf" },
      { q: "q".repeat(201) },
      { q: 123 },
    ];
    for (const input of invalidListInputs) {
      await expectORPCError(rawList(input), "BAD_REQUEST");
    }

    await expectORPCError(
      client.source.get({ id: "not-a-uuid" }),
      "BAD_REQUEST",
    );
    await expectORPCError(rawGet({}), "BAD_REQUEST");
    await expectORPCError(
      client.source.delete({ id: "not-a-uuid" }),
      "BAD_REQUEST",
    );
    await expectORPCError(rawDelete({}), "BAD_REQUEST");

    const boundaryTitle = "t".repeat(200);
    const boundaryText = "valid text";
    const createdWithBoundaryInputs = await client.source.createPaste({
      title: boundaryTitle,
      text: boundaryText,
    });
    expect(createdWithBoundaryInputs.title).toBe(boundaryTitle);
    const listAtBoundaries = await client.source.list({
      page: 1,
      limit: 100,
      q: "q".repeat(200),
    });
    expect(listAtBoundaries.pagination).toEqual({
      page: 1,
      limit: 100,
      total: 0,
    });
  });
});

describe("source.createUpload", () => {
  it("stores uploaded bytes and a queued job without parsing inline, then the worker ingests it", async () => {
    const active = requireContext();
    const alice = await signUp(active, "upload-happy@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const bytes = Buffer.from(
      "# Uploaded Handbook\n\nCustomers may request a refund within 30 days of purchase.\n",
      "utf8",
    );

    const created = await client.source.createUpload({
      fileName: "refund-handbook.md",
      mimeType: "text/markdown",
      fileBase64: bytes.toString("base64"),
    });

    expectMetadataShape(created);
    expect(created).toMatchObject({
      title: "refund-handbook.md",
      kind: "upload",
      status: "pending",
      error: null,
      chunkCount: 0,
      byteSize: bytes.length,
      sourceUrl: null,
      fileName: "refund-handbook.md",
      mimeType: "text/markdown",
      embeddingProvider: null,
      embeddingModel: null,
      readyAt: null,
    });

    const [row] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, created.id));
    expect(row?.workspaceId).toBe(workspaceId);
    expect(row?.fileBytes).toEqual(bytes);
    expect(row?.rawText).toBeNull();
    expect(row?.status).toBe("pending");

    const jobs = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, created.id));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      workspaceId,
      sourceId: created.id,
      status: "queued",
      attempts: 0,
      maxAttempts: 3,
      lockedAt: null,
      lastError: null,
    });

    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);

    const detail = await client.source.get({ id: created.id });
    expect(detail.status).toBe("ready");
    expect(detail.error).toBeNull();
    expect(detail.rawTextPreview).toContain("30 days of purchase");
    expect(detail.rawTextTruncated).toBe(false);
    expect(detail.chunkCount).toBeGreaterThan(0);
    expect(detail.chunks).toHaveLength(detail.chunkCount);
    const [readyRow] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, created.id));
    expect(readyRow?.fileBytes).toBeNull();
    const [doneJob] = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, created.id));
    expect(doneJob?.status).toBe("done");
    expect(doneJob?.attempts).toBe(1);
    expect(doneJob?.lockedAt).toBeNull();

    const bob = await signUp(active, "upload-isolation-bob@example.com");
    const bobClient = createClient(active, bob.headers);
    const bobList = await bobClient.source.list({});
    expect(bobList.data).toEqual([]);
    await expectORPCError(
      bobClient.source.get({ id: created.id }),
      "NOT_FOUND",
    );
  });

  it("uses an explicit trimmed title and never parses corrupt PDF bytes during upload", async () => {
    const active = requireContext();
    const alice = await signUp(active, "upload-title-pdf@example.com");
    const client = createClient(active, alice.headers);

    const titled = await client.source.createUpload({
      title: "  My Uploaded Handbook  ",
      fileName: "notes.txt",
      mimeType: "text/plain",
      fileBase64: Buffer.from("Uploaded text long enough to ingest.").toString(
        "base64",
      ),
    });
    expect(titled.title).toBe("My Uploaded Handbook");
    expect(titled.kind).toBe("upload");

    const corruptPdfBytes = Buffer.from("this is not actually a pdf file");
    const corruptPdf = await client.source.createUpload({
      fileName: "broken.pdf",
      mimeType: "application/pdf",
      fileBase64: corruptPdfBytes.toString("base64"),
    });
    expect(corruptPdf).toMatchObject({
      kind: "upload",
      status: "pending",
      title: "broken.pdf",
      fileName: "broken.pdf",
      mimeType: "application/pdf",
      byteSize: corruptPdfBytes.length,
      error: null,
    });
    expectMetadataShape(corruptPdf);
    const [row] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, corruptPdf.id));
    expect(row?.fileBytes).toEqual(corruptPdfBytes);
    expect(row?.rawText).toBeNull();
    const jobs = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, corruptPdf.id));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.status).toBe("queued");
  });

  it("validates file type, base64 data, size limits, and inputs", async () => {
    const active = requireContext();
    const alice = await signUp(active, "upload-validation@example.com");
    const client = createClient(active, alice.headers);
    const rawCreateUpload = asRawProcedure(client.source.createUpload);
    const validBase64 = Buffer.from("valid upload content").toString("base64");

    for (const input of [
      { fileName: "page.html", mimeType: "text/html", fileBase64: validBase64 },
      {
        fileName: "notes.md",
        mimeType: "application/pdf",
        fileBase64: validBase64,
      },
      { fileName: "doc.pdf", mimeType: "text/plain", fileBase64: validBase64 },
    ]) {
      const error = await expectORPCError(
        client.source.createUpload(input),
        "UNPROCESSABLE_CONTENT",
      );
      expect(error.message).toBe("Unsupported upload file type");
    }

    for (const badBase64 of ["%%%%", "abc", "ab=c", "a===", "a b c"]) {
      const error = await expectORPCError(
        client.source.createUpload({
          fileName: "notes.md",
          mimeType: "text/markdown",
          fileBase64: badBase64,
        }),
        "UNPROCESSABLE_CONTENT",
      );
      expect(error.message).toBe("Invalid base64 file data");
    }

    const oversizedBase64 = Buffer.alloc(10 * 1024 * 1024 + 1).toString(
      "base64",
    );
    const oversizeError = await expectORPCError(
      client.source.createUpload({
        fileName: "large.txt",
        mimeType: "text/plain",
        fileBase64: oversizedBase64,
      }),
      "PAYLOAD_TOO_LARGE",
    );
    expect(oversizeError.message).toContain("10485760");

    for (const invalidInput of [
      {},
      { fileName: "", mimeType: "text/markdown", fileBase64: validBase64 },
      {
        fileName: "a".repeat(256),
        mimeType: "text/markdown",
        fileBase64: validBase64,
      },
      {
        fileName: "a.md",
        title: "t".repeat(201),
        mimeType: "text/markdown",
        fileBase64: validBase64,
      },
      { fileName: "a.md", mimeType: "text/markdown" },
    ]) {
      await expectORPCError(rawCreateUpload(invalidInput), "BAD_REQUEST");
    }

    const emptyFile = await client.source.createUpload({
      fileName: "empty.txt",
      mimeType: "text/plain",
      fileBase64: "",
    });
    expect(emptyFile.byteSize).toBe(0);
    expect(emptyFile.status).toBe("pending");

    const list = await client.source.list({ kind: "upload" });
    expect(list.pagination.total).toBe(1);
    expect(list.data[0]?.id).toBe(emptyFile.id);
  });
});

describe("source.createUrl", () => {
  it("creates a pending URL source with an optional title and queued job, then ingests with an injected fetcher", async () => {
    const active = requireContext();
    const alice = await signUp(active, "url-happy@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);

    const created = await client.source.createUrl({
      url: "https://example.com/handbook",
      title: "  Refund Handbook  ",
    });

    expectMetadataShape(created);
    expect(created).toMatchObject({
      title: "Refund Handbook",
      kind: "url",
      status: "pending",
      error: null,
      chunkCount: 0,
      byteSize: null,
      sourceUrl: "https://example.com/handbook",
      fileName: null,
      mimeType: null,
      embeddingProvider: null,
      embeddingModel: null,
      readyAt: null,
    });

    const [row] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, created.id));
    expect(row?.workspaceId).toBe(workspaceId);
    expect(row?.sourceUrl).toBe("https://example.com/handbook");
    expect(row?.rawText).toBeNull();
    expect(row?.fileBytes).toBeNull();
    const jobs = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, created.id));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      workspaceId,
      sourceId: created.id,
      status: "queued",
      attempts: 0,
      maxAttempts: 3,
      lockedAt: null,
      lastError: null,
    });

    const untitled = await client.source.createUrl({
      url: "https://example.com",
    });
    expect(untitled.title).toBe("");
    expect(untitled.sourceUrl).toBe("https://example.com/");
    expectMetadataShape(untitled);

    const fetchedText =
      "Fetched URL refund policy: customers may request a refund within 30 days of purchase.";
    const body = new TextEncoder().encode(fetchedText);
    const processed = await active.worker.runIngestionOnce({
      urlFetch: async (url: string) => ({
        url,
        contentType: "text/plain",
        body,
      }),
    });
    expect(processed).toBe(true);

    const detail = await client.source.get({ id: created.id });
    expect(detail.status).toBe("ready");
    expect(detail.title).toBe("Refund Handbook");
    expect(detail.rawTextPreview).toBe(fetchedText);
    expect(detail.byteSize).toBe(body.byteLength);
    expect(detail.chunkCount).toBeGreaterThan(0);
    const [readyRow] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, created.id));
    expect(readyRow?.fileBytes).toBeNull();
  });

  it("rejects invalid URL schemes, credentials, long URLs, and inputs", async () => {
    const active = requireContext();
    const alice = await signUp(active, "url-validation@example.com");
    const client = createClient(active, alice.headers);
    const rawCreateUrl = asRawProcedure(client.source.createUrl);

    const invalidUrls: Array<{ url: string; pattern: RegExp }> = [
      { url: "ftp://example.com/file", pattern: /http and https/i },
      { url: "file:///etc/passwd", pattern: /http and https/i },
      { url: "javascript:alert(1)", pattern: /http and https/i },
      { url: "not a url", pattern: /invalid url/i },
      { url: "https://user:pass@example.com/", pattern: /credentials/i },
      { url: "https://user@example.com/", pattern: /credentials/i },
      {
        url: `https://example.com/${"a".repeat(2100)}`,
        pattern: /2048/,
      },
    ];
    for (const { url, pattern } of invalidUrls) {
      const error = await expectORPCError(
        client.source.createUrl({ url }),
        "UNPROCESSABLE_CONTENT",
      );
      expect(error.message).toMatch(pattern);
    }

    for (const invalidInput of [
      {},
      { url: "" },
      { url: "   " },
      { url: 123 },
      { url: "https://example.com", title: "t".repeat(201) },
      { url: "https://example.com", title: "   " },
    ]) {
      await expectORPCError(rawCreateUrl(invalidInput), "BAD_REQUEST");
    }

    const privateUrlSource = await client.source.createUrl({
      url: "http://127.0.0.1:55435/private",
    });
    expect(privateUrlSource.kind).toBe("url");
    expect(privateUrlSource.status).toBe("pending");
    expect(privateUrlSource.sourceUrl).toBe("http://127.0.0.1:55435/private");

    const bob = await signUp(active, "url-isolation-bob@example.com");
    const bobClient = createClient(active, bob.headers);
    const bobList = await bobClient.source.list({});
    expect(bobList.data).toEqual([]);
    await expectORPCError(
      bobClient.source.get({ id: privateUrlSource.id }),
      "NOT_FOUND",
    );
  });
});

describe("source.retry", () => {
  it("resets a failed source and its failed job, clears the error, and re-ingests on the next worker run", async () => {
    const active = requireContext();
    const alice = await signUp(active, "retry-recover@example.com");
    const client = createClient(active, alice.headers);
    const source = await createPaste(client, "Recoverable", "Too short");
    await active.db
      .update(active.schema.ingestionJobs)
      .set({ maxAttempts: 1 })
      .where(eq(active.schema.ingestionJobs.sourceId, source.sourceId));
    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);

    const failedDetail = await client.source.get({ id: source.sourceId });
    expect(failedDetail.status).toBe("failed");
    expect(failedDetail.error).toBe("Source has no extractable text");
    const [failedJobBefore] = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, source.sourceId));
    expect(failedJobBefore?.status).toBe("failed");
    expect(failedJobBefore?.attempts).toBe(1);
    expect(failedJobBefore?.lastError).toBe("Source has no extractable text");

    const fixedText =
      "Recovered refund policy content: customers may request a refund within 30 days of purchase.";
    await active.db
      .update(active.schema.sources)
      .set({ rawText: fixedText })
      .where(eq(active.schema.sources.id, source.sourceId));

    const beforeRetry = Date.now();
    const retried = await client.source.retry({ id: source.sourceId });
    expectMetadataShape(retried);
    expect(retried).toMatchObject({
      id: source.sourceId,
      status: "pending",
      error: null,
      kind: "paste",
    });

    const [pendingRow] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, source.sourceId));
    expect(pendingRow?.status).toBe("pending");
    expect(pendingRow?.error).toBeNull();
    const [resetJob] = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, source.sourceId));
    expect(resetJob?.id).toBe(failedJobBefore?.id);
    expect(resetJob?.status).toBe("queued");
    expect(resetJob?.attempts).toBe(0);
    expect(resetJob?.maxAttempts).toBe(1);
    expect(resetJob?.lockedAt).toBeNull();
    expect(resetJob?.lastError).toBeNull();
    expect(resetJob?.runAt.getTime()).toBeGreaterThanOrEqual(
      beforeRetry - 1000,
    );
    expect(resetJob?.runAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);

    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);
    const readyDetail = await client.source.get({ id: source.sourceId });
    expect(readyDetail.status).toBe("ready");
    expect(readyDetail.error).toBeNull();
    expect(readyDetail.rawTextPreview).toBe(fixedText);
    expect(readyDetail.chunkCount).toBeGreaterThan(0);
    const [doneJob] = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, source.sourceId));
    expect(doneJob?.status).toBe("done");
    expect(doneJob?.attempts).toBe(1);
    expect(doneJob?.lastError).toBeNull();
  });

  it("inserts a queued job when a failed source has no failed job", async () => {
    const active = requireContext();
    const alice = await signUp(active, "retry-insert-job@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const text =
      "Orphan failed source content that is long enough to chunk and ingest.";
    const [failedSource] = await active.db
      .insert(active.schema.sources)
      .values({
        workspaceId,
        title: "Orphan Failed",
        kind: "paste",
        rawText: text,
        byteSize: new TextEncoder().encode(text).byteLength,
        status: "failed",
        error: "previously failed",
      })
      .returning();
    if (!failedSource) {
      throw new Error("Failed to insert orphan source");
    }

    const retried = await client.source.retry({ id: failedSource.id });
    expectMetadataShape(retried);
    expect(retried).toMatchObject({
      id: failedSource.id,
      status: "pending",
      error: null,
    });

    const jobs = await active.db
      .select()
      .from(active.schema.ingestionJobs)
      .where(eq(active.schema.ingestionJobs.sourceId, failedSource.id));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      workspaceId,
      sourceId: failedSource.id,
      status: "queued",
      attempts: 0,
      maxAttempts: 3,
      lockedAt: null,
      lastError: null,
    });

    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);
    const detail = await client.source.get({ id: failedSource.id });
    expect(detail.status).toBe("ready");
    expect(detail.chunkCount).toBeGreaterThan(0);
  });

  it("rejects non-failed, missing, cross-workspace, invalid, and unauthenticated retry requests", async () => {
    const active = requireContext();
    const alice = await signUp(active, "retry-errors-alice@example.com");
    const bob = await signUp(active, "retry-errors-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);
    const rawRetry = asRawProcedure(aliceClient.source.retry);

    const failed = await createPaste(
      aliceClient,
      "Failed For Bob",
      "Too short",
    );
    await active.db
      .update(active.schema.ingestionJobs)
      .set({ maxAttempts: 1 })
      .where(eq(active.schema.ingestionJobs.sourceId, failed.sourceId));
    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);

    const pending = await createPaste(
      aliceClient,
      "Still Pending",
      "Pending source content that cannot be retried yet.",
    );
    const notFailed = await expectORPCError(
      aliceClient.source.retry({ id: pending.sourceId }),
      "BAD_REQUEST",
    );
    expect(notFailed.message).toBe("Only failed sources can be retried");
    const [pendingRow] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, pending.sourceId));
    expect(pendingRow?.status).toBe("pending");

    const cross = await expectORPCError(
      bobClient.source.retry({ id: failed.sourceId }),
      "NOT_FOUND",
    );
    expect(cross.message).toBe("Source not found");
    const [stillFailed] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, failed.sourceId));
    expect(stillFailed?.status).toBe("failed");

    const missing = await expectORPCError(
      aliceClient.source.retry({ id: crypto.randomUUID() }),
      "NOT_FOUND",
    );
    expect(missing.message).toBe("Source not found");

    await expectORPCError(rawRetry({}), "BAD_REQUEST");
    await expectORPCError(rawRetry({ id: "not-a-uuid" }), "BAD_REQUEST");

    const anonymous = createClient(active, new Headers());
    await expectORPCError(
      anonymous.source.retry({ id: failed.sourceId }),
      "UNAUTHORIZED",
    );
  });
});
