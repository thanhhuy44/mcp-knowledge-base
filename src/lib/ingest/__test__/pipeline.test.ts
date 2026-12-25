// @vitest-environment node
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import type * as MockEmbeddingsApi from "@/lib/ai/mock-embeddings";
import type { EmbeddingProvider } from "@/lib/ai/types";
import type * as PipelineApi from "@/lib/ingest/pipeline";
import type * as WorkerApi from "@/lib/ingest/worker";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

interface PipelineTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
  pipeline: typeof PipelineApi;
  worker: typeof WorkerApi;
  mockEmbeddings: typeof MockEmbeddingsApi;
}

type SourceKind = "upload" | "paste" | "url";
type SourceStatus = "pending" | "processing" | "ready" | "failed";

interface CreateSourceInput {
  workspaceId: string;
  title?: string;
  kind?: SourceKind;
  rawText?: string | null;
  fileBytes?: Buffer | null;
  status?: SourceStatus;
}

interface CreateJobInput {
  workspaceId: string;
  sourceId: string;
  status?: "queued" | "running" | "done" | "failed";
  runAt?: Date;
}

let context: PipelineTestContext | undefined;

const requireContext = (): PipelineTestContext => {
  if (!context) {
    throw new Error("Pipeline integration test context is not initialized");
  }
  return context;
};

const createWorkspace = async (
  active: PipelineTestContext,
  email: string,
): Promise<{ userId: string; workspaceId: string }> => {
  const [insertedUser] = await active.db
    .insert(active.schema.user)
    .values({
      id: crypto.randomUUID(),
      name: "Pipeline Test User",
      email,
    })
    .returning();

  if (!insertedUser) {
    throw new Error("Failed to insert test user");
  }

  const [workspace] = await active.db
    .insert(active.schema.workspaces)
    .values({ ownerUserId: insertedUser.id })
    .returning();

  if (!workspace) {
    throw new Error("Failed to insert test workspace");
  }

  return { userId: insertedUser.id, workspaceId: workspace.id };
};

const createSource = async (
  active: PipelineTestContext,
  input: CreateSourceInput,
): Promise<SchemaApi.Source> => {
  const [source] = await active.db
    .insert(active.schema.sources)
    .values({
      workspaceId: input.workspaceId,
      title: input.title ?? "Handbook",
      kind: input.kind ?? "paste",
      rawText: input.rawText ?? null,
      fileBytes: input.fileBytes ?? null,
      status: input.status ?? "pending",
    })
    .returning();

  if (!source) {
    throw new Error("Failed to insert test source");
  }

  return source;
};

const createJob = async (
  active: PipelineTestContext,
  input: CreateJobInput,
): Promise<SchemaApi.IngestionJob> => {
  const [job] = await active.db
    .insert(active.schema.ingestionJobs)
    .values({
      workspaceId: input.workspaceId,
      sourceId: input.sourceId,
      status: input.status ?? "queued",
      runAt: input.runAt ?? new Date(Date.now() - 1000),
    })
    .returning();

  if (!job) {
    throw new Error("Failed to insert test job");
  }

  return job;
};

const getSource = async (
  active: PipelineTestContext,
  sourceId: string,
): Promise<SchemaApi.Source> => {
  const [source] = await active.db
    .select()
    .from(active.schema.sources)
    .where(eq(active.schema.sources.id, sourceId));

  if (!source) {
    throw new Error("Source not found in test database");
  }

  return source;
};

const getJob = async (
  active: PipelineTestContext,
  jobId: string,
): Promise<SchemaApi.IngestionJob> => {
  const [job] = await active.db
    .select()
    .from(active.schema.ingestionJobs)
    .where(eq(active.schema.ingestionJobs.id, jobId));

  if (!job) {
    throw new Error("Job not found in test database");
  }

  return job;
};

const getChunks = async (
  active: PipelineTestContext,
  sourceId: string,
): Promise<SchemaApi.Chunk[]> => {
  return active.db
    .select()
    .from(active.schema.chunks)
    .where(eq(active.schema.chunks.sourceId, sourceId))
    .orderBy(asc(active.schema.chunks.ordinal));
};

const isFiniteVector = (vector: number[]): boolean => {
  return (
    vector.length === 1536 &&
    vector.every((value) => typeof value === "number" && Number.isFinite(value))
  );
};

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const [dbModule, schemaModule, pipelineModule, workerModule, mockModule] =
      await Promise.all([
        import("@/db"),
        import("@/db/schema"),
        import("@/lib/ingest/pipeline"),
        import("@/lib/ingest/worker"),
        import("@/lib/ai/mock-embeddings"),
      ]);
    context = {
      database,
      db: dbModule.db,
      schema: schemaModule,
      pipeline: pipelineModule,
      worker: workerModule,
      mockEmbeddings: mockModule,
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

describe("ingestion pipeline", () => {
  it("processes a queued paste source and job atomically through runIngestionOnce", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-happy@example.com",
    );
    const rawText =
      "Refund policy\r\n\r\n\r\nCustomers may request a refund within 30 days.\r\n\r\nSupport replies within two business days.";
    const normalized =
      "Refund policy\n\nCustomers may request a refund within 30 days.\n\nSupport replies within two business days.";
    const source = await createSource(active, {
      workspaceId,
      rawText,
      fileBytes: Buffer.from("original upload bytes"),
    });
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
    });

    const processed = await active.worker.runIngestionOnce();

    expect(processed).toBe(true);

    const updatedSource = await getSource(active, source.id);
    expect(updatedSource.status).toBe("ready");
    expect(updatedSource.rawText).toBe(normalized);
    expect(updatedSource.fileBytes).toBeNull();
    expect(updatedSource.chunkCount).toBe(1);
    expect(updatedSource.embeddingProvider).toBe("mock");
    expect(updatedSource.embeddingModel).toBe("mock-hash-v1");
    expect(updatedSource.error).toBeNull();
    expect(updatedSource.readyAt).toBeInstanceOf(Date);
    expect(updatedSource.updatedAt).toBeInstanceOf(Date);

    const chunks = await getChunks(active, source.id);
    expect(chunks).toHaveLength(1);
    const chunk = chunks[0];
    if (!chunk) {
      throw new Error("Expected one processed chunk");
    }
    expect(chunk.workspaceId).toBe(workspaceId);
    expect(chunk.ordinal).toBe(0);
    expect(chunk.content).toBe(normalized);
    expect(chunk.charCount).toBe(normalized.length);
    expect(isFiniteVector(chunk.embedding)).toBe(true);
    const [expectedEmbedding] =
      await active.mockEmbeddings.mockEmbeddingProvider.embed([chunk.content]);
    if (!expectedEmbedding) {
      throw new Error("Failed to create expected mock embedding");
    }
    // pgvector stores float4, so persisted vectors differ from float64 at ~1e-8.
    for (let index = 0; index < chunk.embedding.length; index += 1) {
      expect(chunk.embedding[index] ?? 0).toBeCloseTo(
        expectedEmbedding[index] ?? 0,
        6,
      );
    }

    const updatedJob = await getJob(active, job.id);
    expect(updatedJob.status).toBe("done");
    expect(updatedJob.attempts).toBe(1);
    expect(updatedJob.lockedAt).toBeNull();
    expect(updatedJob.lastError).toBeNull();
  });

  it("processes directly with ingestSourceSync, replaces prior chunks, and leaves jobs untouched", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-sync@example.com",
    );
    const firstText = `${"refund ".repeat(100)}\n\n${"policy ".repeat(100)}`;
    const secondText =
      "Updated handbook policy: refunds are available within thirty days.";
    const source = await createSource(active, {
      workspaceId,
      rawText: firstText,
    });
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
    });

    await active.pipeline.ingestSourceSync(source.id);

    const firstChunks = await getChunks(active, source.id);
    expect(firstChunks).toHaveLength(2);
    const firstChunkIds = firstChunks.map((chunk) => chunk.id);
    const firstSource = await getSource(active, source.id);
    expect(firstSource.status).toBe("ready");
    expect(firstSource.chunkCount).toBe(2);

    await active.db
      .update(active.schema.sources)
      .set({ rawText: secondText })
      .where(eq(active.schema.sources.id, source.id));
    await active.pipeline.ingestSourceSync(source.id);

    const secondChunks = await getChunks(active, source.id);
    expect(secondChunks).toHaveLength(1);
    const secondChunk = secondChunks[0];
    if (!secondChunk) {
      throw new Error("Expected one replacement chunk");
    }
    expect(firstChunkIds).not.toContain(secondChunk.id);
    expect(secondChunk.ordinal).toBe(0);
    expect(secondChunk.content).toBe(secondText);

    const updatedSource = await getSource(active, source.id);
    expect(updatedSource.status).toBe("ready");
    expect(updatedSource.chunkCount).toBe(1);
    expect(updatedSource.rawText).toBe(secondText);
    expect(updatedSource.embeddingProvider).toBe("mock");
    expect(updatedSource.embeddingModel).toBe("mock-hash-v1");

    const untouchedJob = await getJob(active, job.id);
    expect(untouchedJob.status).toBe("queued");
    expect(untouchedJob.attempts).toBe(0);
    expect(untouchedJob.lockedAt).toBeNull();
    expect(untouchedJob.lastError).toBeNull();
  });

  it("embeds 65 chunks in batches of 64 and 1 with the injected provider", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-batches@example.com",
    );
    const rawText = Array.from(
      { length: 65 },
      (_, index) => `Section ${index} ${"refund policy ".repeat(50)}`,
    ).join("\n\n");
    const source = await createSource(active, { workspaceId, rawText });
    const batchSizes: number[] = [];
    let statusDuringEmbedding: SchemaApi.Source["status"] | undefined;
    const recordingProvider: EmbeddingProvider = {
      identity: active.mockEmbeddings.mockEmbeddingProvider.identity,
      embed: async (
        texts: string[],
        signal?: AbortSignal,
      ): Promise<number[][]> => {
        const [sourceDuringEmbedding] = await active.db
          .select({ status: active.schema.sources.status })
          .from(active.schema.sources)
          .where(eq(active.schema.sources.id, source.id));
        statusDuringEmbedding = sourceDuringEmbedding?.status;
        batchSizes.push(texts.length);
        return active.mockEmbeddings.mockEmbeddingProvider.embed(texts, signal);
      },
    };

    await active.pipeline.ingestSourceSync(source.id, {
      embeddingProvider: recordingProvider,
    });

    expect(statusDuringEmbedding).toBe("processing");
    expect(batchSizes).toEqual([64, 1]);
    const chunks = await getChunks(active, source.id);
    expect(chunks).toHaveLength(65);
    expect(chunks.map((chunk) => chunk.ordinal)).toEqual(
      Array.from({ length: 65 }, (_, index) => index),
    );
    for (const chunk of chunks) {
      expect(isFiniteVector(chunk.embedding)).toBe(true);
    }
    const updatedSource = await getSource(active, source.id);
    expect(updatedSource.status).toBe("ready");
    expect(updatedSource.chunkCount).toBe(65);
  });

  it("marks short paste sources and jobs failed with the exact error and preserves bytes", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-short@example.com",
    );
    const fileBytes = Buffer.from("retained upload bytes");
    const source = await createSource(active, {
      workspaceId,
      rawText: "Too short",
      fileBytes,
    });
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
    });

    const processed = await active.worker.runIngestionOnce();

    expect(processed).toBe(true);
    const updatedSource = await getSource(active, source.id);
    expect(updatedSource.status).toBe("failed");
    expect(updatedSource.error).toBe("Source has no extractable text");
    expect(updatedSource.readyAt).toBeNull();
    expect(updatedSource.chunkCount).toBe(0);
    expect(updatedSource.fileBytes).toEqual(fileBytes);
    expect(await getChunks(active, source.id)).toEqual([]);

    const updatedJob = await getJob(active, job.id);
    expect(updatedJob.status).toBe("failed");
    expect(updatedJob.attempts).toBe(1);
    expect(updatedJob.lockedAt).toBeNull();
    expect(updatedJob.lastError).toBe("Source has no extractable text");
  });

  it("truncates provider errors to 1000 chars, keeps fileBytes, and leaves prior chunks untouched", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-truncate@example.com",
    );
    const oldContent = "Existing chunk content stays untouched on failure.";
    const fileBytes = Buffer.from("keep these bytes");
    const source = await createSource(active, {
      workspaceId,
      rawText: "Fresh refund policy content long enough to chunk.",
      fileBytes,
    });
    const [oldEmbedding] =
      await active.mockEmbeddings.mockEmbeddingProvider.embed([oldContent]);
    if (!oldEmbedding) {
      throw new Error("Failed to create old embedding");
    }
    await active.db.insert(active.schema.chunks).values({
      workspaceId,
      sourceId: source.id,
      ordinal: 0,
      content: oldContent,
      charCount: oldContent.length,
      embedding: oldEmbedding,
    });
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
    });
    const longMessage = `Provider failed: ${"x".repeat(1500)}`;
    const failingProvider: EmbeddingProvider = {
      identity: { provider: "mock", model: "mock-hash-v1" },
      embed: async (): Promise<number[][]> => {
        throw new Error(longMessage);
      },
    };

    await expect(
      active.pipeline.ingestClaimedJobSource({
        jobId: job.id,
        sourceId: source.id,
        embeddingProvider: failingProvider,
      }),
    ).rejects.toThrow(/^Provider failed:/);

    const updatedSource = await getSource(active, source.id);
    expect(updatedSource.status).toBe("failed");
    expect(updatedSource.error).toBe(longMessage.slice(0, 1000));
    expect(updatedSource.error).toHaveLength(1000);
    expect(updatedSource.fileBytes).toEqual(fileBytes);
    expect(updatedSource.readyAt).toBeNull();
    expect(updatedSource.chunkCount).toBe(0);
    const chunks = await getChunks(active, source.id);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.id).toBeDefined();
    expect(chunks[0]?.content).toBe(oldContent);

    const updatedJob = await getJob(active, job.id);
    expect(updatedJob.status).toBe("failed");
    expect(updatedJob.lockedAt).toBeNull();
    expect(updatedJob.lastError).toBe(longMessage.slice(0, 1000));
    expect(updatedJob.lastError).toHaveLength(1000);
  });

  it("validates embedding batch count, dimensions, and finite numbers", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-vector-validation@example.com",
    );
    const cases: Array<{
      name: string;
      provider: EmbeddingProvider;
      pattern: RegExp;
    }> = [
      {
        name: "batch count",
        provider: {
          identity: { provider: "mock", model: "mock-hash-v1" },
          embed: async (): Promise<number[][]> => [],
        },
        pattern: /returned 0 vectors for a batch of 1/,
      },
      {
        name: "dimensions",
        provider: {
          identity: { provider: "mock", model: "mock-hash-v1" },
          embed: async (): Promise<number[][]> => [
            Array.from({ length: 1535 }, () => 0),
          ],
        },
        pattern: /1536 finite numbers/,
      },
      {
        name: "finite values",
        provider: {
          identity: { provider: "mock", model: "mock-hash-v1" },
          embed: async (): Promise<number[][]> => [
            Array.from({ length: 1536 }, (_, index) =>
              index === 0 ? Number.NaN : 0,
            ),
          ],
        },
        pattern: /1536 finite numbers/,
      },
    ];

    for (const testCase of cases) {
      const source = await createSource(active, {
        workspaceId,
        title: `Validation ${testCase.name}`,
        rawText: "Validation source refund policy content is long enough.",
      });

      await expect(
        active.pipeline.ingestSourceSync(source.id, {
          embeddingProvider: testCase.provider,
        }),
      ).rejects.toThrow(testCase.pattern);

      const updatedSource = await getSource(active, source.id);
      expect(updatedSource.status).toBe("failed");
      expect(updatedSource.chunkCount).toBe(0);
      expect(await getChunks(active, source.id)).toEqual([]);
    }
  });

  it("rejects missing sources and non-paste kinds without leaving processing state", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-unsupported@example.com",
    );

    await expect(
      active.pipeline.ingestSourceSync(crypto.randomUUID()),
    ).rejects.toThrow("Source not found");

    const source = await createSource(active, {
      workspaceId,
      kind: "url",
      rawText: "Fetched page content that is long enough to process.",
    });

    await expect(active.pipeline.ingestSourceSync(source.id)).rejects.toThrow(
      "Unsupported source kind for this ingestion slice: url",
    );

    const updatedSource = await getSource(active, source.id);
    expect(updatedSource.status).toBe("failed");
    expect(updatedSource.error).toBe(
      "Unsupported source kind for this ingestion slice: url",
    );
    expect(await getChunks(active, source.id)).toEqual([]);
  });
});
