// @vitest-environment node
import { asc, eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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
  fileName?: string | null;
  mimeType?: string | null;
  sourceUrl?: string | null;
  byteSize?: number | null;
  status?: SourceStatus;
}

interface CreateJobInput {
  workspaceId: string;
  sourceId: string;
  status?: "queued" | "running" | "done" | "failed";
  runAt?: Date;
  attempts?: number;
  maxAttempts?: number;
  lockedAt?: Date | null;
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
      fileName: input.fileName ?? null,
      mimeType: input.mimeType ?? null,
      sourceUrl: input.sourceUrl ?? null,
      byteSize: input.byteSize ?? null,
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
      attempts: input.attempts ?? 0,
      maxAttempts: input.maxAttempts ?? 3,
      lockedAt: input.lockedAt ?? null,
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

const readFixtureBytes = (fileName: string): Buffer => {
  const url = new URL(`../../../../seed/fixtures/${fileName}`, import.meta.url);
  return readFileSync(fileURLToPath(url));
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

afterEach(() => {
  vi.unstubAllEnvs();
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
      maxAttempts: 1,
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
      maxAttempts: 1,
      attempts: 1,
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

  it("rejects missing sources and sources without required URL/upload inputs", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-unsupported@example.com",
    );

    await expect(
      active.pipeline.ingestSourceSync(crypto.randomUUID()),
    ).rejects.toThrow("Source not found");

    const urlSource = await createSource(active, {
      workspaceId,
      kind: "url",
      sourceUrl: null,
      rawText: "Stale URL text that should not be processed.",
    });

    await expect(
      active.pipeline.ingestSourceSync(urlSource.id),
    ).rejects.toThrow("URL source is missing its URL");
    const failedUrlSource = await getSource(active, urlSource.id);
    expect(failedUrlSource.status).toBe("failed");
    expect(failedUrlSource.error).toBe("URL source is missing its URL");
    expect(await getChunks(active, urlSource.id)).toEqual([]);

    const uploadSource = await createSource(active, {
      workspaceId,
      kind: "upload",
      fileBytes: null,
      fileName: "notes.md",
      mimeType: "text/markdown",
    });
    await expect(
      active.pipeline.ingestSourceSync(uploadSource.id),
    ).rejects.toThrow("Uploaded file bytes are missing");
    const failedUploadSource = await getSource(active, uploadSource.id);
    expect(failedUploadSource.status).toBe("failed");
    expect(failedUploadSource.error).toBe("Uploaded file bytes are missing");
    expect(await getChunks(active, uploadSource.id)).toEqual([]);
  });
});

type UrlFetcher = PipelineApi.UrlFetcher;

describe("ingestion pipeline P2 extraction, retries and URL", () => {
  it("processes upload Markdown bytes and clears fileBytes only after ready", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-upload-md@example.com",
    );
    const bytes = readFixtureBytes("rate-limits.md");
    const source = await createSource(active, {
      workspaceId,
      kind: "upload",
      title: "Rate Limits",
      fileName: "rate-limits.md",
      mimeType: "text/markdown",
      fileBytes: bytes,
      byteSize: bytes.length,
    });
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
    });

    const processed = await active.worker.runIngestionOnce();

    expect(processed).toBe(true);
    const updatedSource = await getSource(active, source.id);
    expect(updatedSource.status).toBe("ready");
    expect(updatedSource.rawText).toContain("120 API requests per minute");
    expect(updatedSource.fileBytes).toBeNull();
    expect(updatedSource.chunkCount).toBeGreaterThan(0);
    expect(updatedSource.embeddingProvider).toBe("mock");
    expect(updatedSource.embeddingModel).toBe("mock-hash-v1");
    const chunks = await getChunks(active, source.id);
    expect(chunks).toHaveLength(updatedSource.chunkCount);
    expect(chunks[0]?.content).toContain("120 API requests per minute");
    const updatedJob = await getJob(active, job.id);
    expect(updatedJob.status).toBe("done");
    expect(updatedJob.attempts).toBe(1);
    expect(updatedJob.lockedAt).toBeNull();
  });

  it("extracts PDF upload text and fails scanned PDFs with the exact error while keeping bytes", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-upload-pdf@example.com",
    );
    const pdfBytes = readFixtureBytes("sample-handbook.pdf");
    const pdfSource = await createSource(active, {
      workspaceId,
      kind: "upload",
      title: "Handbook PDF",
      fileName: "sample-handbook.pdf",
      mimeType: "application/pdf",
      fileBytes: pdfBytes,
      byteSize: pdfBytes.length,
    });
    const pdfJob = await createJob(active, {
      workspaceId,
      sourceId: pdfSource.id,
    });

    expect(await active.worker.runIngestionOnce()).toBe(true);
    const readyPdf = await getSource(active, pdfSource.id);
    expect(readyPdf.status).toBe("ready");
    expect(readyPdf.rawText).toContain("Refund Policy");
    expect(readyPdf.rawText).toContain("30 days of purchase");
    expect(readyPdf.fileBytes).toBeNull();
    expect(readyPdf.chunkCount).toBeGreaterThan(0);
    expect((await getJob(active, pdfJob.id)).status).toBe("done");

    const scannedBytes = readFixtureBytes("scanned-empty.pdf");
    const scannedSource = await createSource(active, {
      workspaceId,
      kind: "upload",
      title: "Scanned PDF",
      fileName: "scanned-empty.pdf",
      mimeType: "application/pdf",
      fileBytes: scannedBytes,
      byteSize: scannedBytes.length,
    });
    const scannedJob = await createJob(active, {
      workspaceId,
      sourceId: scannedSource.id,
      maxAttempts: 1,
    });

    expect(await active.worker.runIngestionOnce()).toBe(true);
    const failedScanned = await getSource(active, scannedSource.id);
    expect(failedScanned.status).toBe("failed");
    expect(failedScanned.error).toBe("PDF has no extractable text");
    expect(failedScanned.fileBytes).toEqual(scannedBytes);
    expect(failedScanned.readyAt).toBeNull();
    expect(await getChunks(active, scannedSource.id)).toEqual([]);
    const failedJob = await getJob(active, scannedJob.id);
    expect(failedJob.status).toBe("failed");
    expect(failedJob.lastError).toBe("PDF has no extractable text");
  });

  it("fetches URL HTML, extracts an empty title, sets byteSize, and forwards guard options", async () => {
    vi.stubEnv("ALLOW_PRIVATE_URLS", "true");
    vi.stubEnv("URL_FETCH_TIMEOUT_MS", "1234");
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-url-html@example.com",
    );
    const htmlBytes = new TextEncoder().encode(
      readFixtureBytes("handbook-page.html").toString("utf8"),
    );
    const seen: Array<{
      url: string;
      options?: { allowPrivateUrls?: boolean; timeoutMs?: number };
    }> = [];
    const urlFetch: UrlFetcher = async (url, options) => {
      seen.push({ url, options });
      return {
        url,
        contentType: "text/html",
        body: htmlBytes,
      };
    };
    const source = await createSource(active, {
      workspaceId,
      kind: "url",
      title: "",
      sourceUrl: "https://example.com/handbook",
      rawText: null,
    });

    await active.pipeline.ingestSourceSync(source.id, { urlFetch });

    expect(seen).toEqual([
      {
        url: "https://example.com/handbook",
        options: { allowPrivateUrls: true, timeoutMs: 1234 },
      },
    ]);
    const updatedSource = await getSource(active, source.id);
    expect(updatedSource.status).toBe("ready");
    expect(updatedSource.title).toBe("Acme Cloud & Refund Policy");
    expect(updatedSource.rawText).toContain("30 days");
    expect(updatedSource.rawText).toContain("billing");
    expect(updatedSource.rawText).not.toContain("SCRIPT_SECRET");
    expect(updatedSource.rawText).not.toContain("STYLE_SECRET");
    expect(updatedSource.rawText).not.toContain("NOSCRIPT_SECRET");
    expect(updatedSource.rawText).not.toContain("<h1>");
    expect(updatedSource.byteSize).toBe(htmlBytes.byteLength);
    expect(updatedSource.fileBytes).toBeNull();
    expect(updatedSource.chunkCount).toBeGreaterThan(0);
    expect(await getChunks(active, source.id)).toHaveLength(
      updatedSource.chunkCount,
    );
  });

  it("preserves an explicit URL title for plain text and falls back to the hostname when missing", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-url-plain@example.com",
    );
    const body = new TextEncoder().encode(
      "Refund policy text: customers have 30 days to request a refund from Acme Cloud.",
    );
    const urlFetch: UrlFetcher = async (url) => ({
      url,
      contentType: "text/plain",
      body,
    });

    const titledSource = await createSource(active, {
      workspaceId,
      kind: "url",
      title: "Custom Handbook Title",
      sourceUrl: "https://docs.example.com/refund",
    });
    await active.pipeline.ingestSourceSync(titledSource.id, { urlFetch });
    const readyTitled = await getSource(active, titledSource.id);
    expect(readyTitled.status).toBe("ready");
    expect(readyTitled.title).toBe("Custom Handbook Title");
    expect(readyTitled.rawText).toBe(new TextDecoder().decode(body));
    expect(readyTitled.byteSize).toBe(body.byteLength);

    const untitledSource = await createSource(active, {
      workspaceId,
      kind: "url",
      title: "",
      sourceUrl: "https://docs.example.com/page",
    });
    await active.pipeline.ingestSourceSync(untitledSource.id, { urlFetch });
    const readyUntitled = await getSource(active, untitledSource.id);
    expect(readyUntitled.status).toBe("ready");
    expect(readyUntitled.title).toBe("docs.example.com");
    expect(readyUntitled.chunkCount).toBeGreaterThan(0);
  });

  it("rejects URL sources through the SSRF guard for private literal addresses without network", async () => {
    vi.stubEnv("ALLOW_PRIVATE_URLS", "false");
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-url-ssrf@example.com",
    );
    const source = await createSource(active, {
      workspaceId,
      kind: "url",
      title: "Private URL",
      sourceUrl: "http://127.0.0.1:55435/secret",
    });

    await expect(active.pipeline.ingestSourceSync(source.id)).rejects.toThrow(
      /not allowed|private/i,
    );

    const updatedSource = await getSource(active, source.id);
    expect(updatedSource.status).toBe("failed");
    expect(updatedSource.error).toMatch(/not allowed|private/i);
    expect(updatedSource.readyAt).toBeNull();
    expect(await getChunks(active, source.id)).toEqual([]);
  });

  it("retries a failed job with backoff, keeps upload bytes, then succeeds without re-upload", async () => {
    vi.stubEnv("INGEST_RETRY_BASE_MS", "1234");
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-retry-success@example.com",
    );
    const bytes = readFixtureBytes("rate-limits.md");
    const source = await createSource(active, {
      workspaceId,
      kind: "upload",
      fileName: "rate-limits.md",
      mimeType: "text/markdown",
      fileBytes: bytes,
      byteSize: bytes.length,
    });
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
      maxAttempts: 3,
    });
    let embeddingCalls = 0;
    const flakyProvider: EmbeddingProvider = {
      identity: active.mockEmbeddings.mockEmbeddingProvider.identity,
      embed: async (
        texts: string[],
        signal?: AbortSignal,
      ): Promise<number[][]> => {
        embeddingCalls += 1;
        if (embeddingCalls === 1) {
          throw new Error("temporary embedding failure");
        }
        return active.mockEmbeddings.mockEmbeddingProvider.embed(texts, signal);
      },
    };

    expect(
      await active.worker.runIngestionOnce({
        embeddingProvider: flakyProvider,
      }),
    ).toBe(true);
    expect(embeddingCalls).toBe(1);

    const pendingSource = await getSource(active, source.id);
    expect(pendingSource.status).toBe("pending");
    expect(pendingSource.error).toBeNull();
    expect(pendingSource.fileBytes).toEqual(bytes);
    expect(pendingSource.chunkCount).toBe(0);
    expect(await getChunks(active, source.id)).toEqual([]);

    const retryJob = await getJob(active, job.id);
    expect(retryJob.status).toBe("queued");
    expect(retryJob.attempts).toBe(1);
    expect(retryJob.lockedAt).toBeNull();
    expect(retryJob.lastError).toBe("temporary embedding failure");
    expect(retryJob.runAt.getTime() - retryJob.updatedAt.getTime()).toBe(1234);

    await active.db
      .update(active.schema.ingestionJobs)
      .set({ runAt: new Date(Date.now() - 1000) })
      .where(eq(active.schema.ingestionJobs.id, job.id));

    expect(
      await active.worker.runIngestionOnce({
        embeddingProvider: flakyProvider,
      }),
    ).toBe(true);
    expect(embeddingCalls).toBe(2);

    const readySource = await getSource(active, source.id);
    expect(readySource.status).toBe("ready");
    expect(readySource.rawText).toContain("120 API requests per minute");
    expect(readySource.fileBytes).toBeNull();
    expect(readySource.chunkCount).toBeGreaterThan(0);
    expect(await getChunks(active, source.id)).toHaveLength(
      readySource.chunkCount,
    );
    const doneJob = await getJob(active, job.id);
    expect(doneJob.status).toBe("done");
    expect(doneJob.attempts).toBe(2);
    expect(doneJob.lockedAt).toBeNull();
    expect(doneJob.lastError).toBeNull();

    expect(
      await active.worker.runIngestionOnce({
        embeddingProvider: flakyProvider,
      }),
    ).toBe(false);
  });

  it("requeues with base and 4x backoff, then marks job and source failed after maxAttempts while keeping chunks and bytes", async () => {
    vi.stubEnv("INGEST_RETRY_BASE_MS", "250");
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "pipeline-retry-exhausted@example.com",
    );
    const fileBytes = Buffer.from("keep these upload bytes until ready");
    const source = await createSource(active, {
      workspaceId,
      rawText: "Fresh refund policy content long enough to chunk.",
      fileBytes,
    });
    const oldContent = "Existing chunk content stays untouched on failure.";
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
      maxAttempts: 3,
    });
    const failingProvider: EmbeddingProvider = {
      identity: active.mockEmbeddings.mockEmbeddingProvider.identity,
      embed: async (): Promise<number[][]> => {
        throw new Error("provider down");
      },
    };
    const forceRetryDue = async (): Promise<void> => {
      await active.db
        .update(active.schema.ingestionJobs)
        .set({ runAt: new Date(Date.now() - 1000) })
        .where(eq(active.schema.ingestionJobs.id, job.id));
    };

    expect(
      await active.worker.runIngestionOnce({
        embeddingProvider: failingProvider,
      }),
    ).toBe(true);
    const firstFailureJob = await getJob(active, job.id);
    expect(firstFailureJob.status).toBe("queued");
    expect(firstFailureJob.attempts).toBe(1);
    expect(firstFailureJob.lockedAt).toBeNull();
    expect(firstFailureJob.lastError).toBe("provider down");
    expect(
      firstFailureJob.runAt.getTime() - firstFailureJob.updatedAt.getTime(),
    ).toBe(250);
    let currentSource = await getSource(active, source.id);
    expect(currentSource.status).toBe("pending");
    expect(currentSource.error).toBeNull();
    expect(currentSource.fileBytes).toEqual(fileBytes);
    expect(await getChunks(active, source.id)).toHaveLength(1);

    await forceRetryDue();
    expect(
      await active.worker.runIngestionOnce({
        embeddingProvider: failingProvider,
      }),
    ).toBe(true);
    const secondFailureJob = await getJob(active, job.id);
    expect(secondFailureJob.status).toBe("queued");
    expect(secondFailureJob.attempts).toBe(2);
    expect(
      secondFailureJob.runAt.getTime() - secondFailureJob.updatedAt.getTime(),
    ).toBe(1000);
    currentSource = await getSource(active, source.id);
    expect(currentSource.status).toBe("pending");
    expect(currentSource.fileBytes).toEqual(fileBytes);
    expect(await getChunks(active, source.id)).toHaveLength(1);

    await forceRetryDue();
    expect(
      await active.worker.runIngestionOnce({
        embeddingProvider: failingProvider,
      }),
    ).toBe(true);
    const terminalJob = await getJob(active, job.id);
    expect(terminalJob.status).toBe("failed");
    expect(terminalJob.attempts).toBe(3);
    expect(terminalJob.lockedAt).toBeNull();
    expect(terminalJob.lastError).toBe("provider down");
    currentSource = await getSource(active, source.id);
    expect(currentSource.status).toBe("failed");
    expect(currentSource.error).toBe("provider down");
    expect(currentSource.readyAt).toBeNull();
    expect(currentSource.fileBytes).toEqual(fileBytes);
    const remainingChunks = await getChunks(active, source.id);
    expect(remainingChunks).toHaveLength(1);
    expect(remainingChunks[0]?.content).toBe(oldContent);

    expect(
      await active.worker.runIngestionOnce({
        embeddingProvider: failingProvider,
      }),
    ).toBe(false);
  });
});
