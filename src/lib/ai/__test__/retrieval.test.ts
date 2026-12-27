// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import type * as MockEmbeddingsApi from "@/lib/ai/mock-embeddings";
import type * as ProvidersApi from "@/lib/ai/providers";
import type * as RetrievalApi from "@/lib/ai/retrieval";
import type { EmbeddingProvider } from "@/lib/ai/types";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

interface RetrievalTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
  retrieval: typeof RetrievalApi;
  providers: typeof ProvidersApi;
  mockEmbeddings: typeof MockEmbeddingsApi;
}

type SourceStatus = "pending" | "processing" | "ready" | "failed";

interface CreateSourceInput {
  workspaceId: string;
  title: string;
  status?: SourceStatus;
  embeddingProvider?: string | null;
  embeddingModel?: string | null;
  sourceUrl?: string | null;
}

let context: RetrievalTestContext | undefined;

const requireContext = (): RetrievalTestContext => {
  if (!context) {
    throw new Error("Retrieval integration test context is not initialized");
  }
  return context;
};

const createWorkspace = async (
  active: RetrievalTestContext,
  email: string,
): Promise<{ userId: string; workspaceId: string }> => {
  const [insertedUser] = await active.db
    .insert(active.schema.user)
    .values({
      id: crypto.randomUUID(),
      name: "Retrieval Test User",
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
  active: RetrievalTestContext,
  input: CreateSourceInput,
): Promise<{ id: string; workspaceId: string }> => {
  const [source] = await active.db
    .insert(active.schema.sources)
    .values({
      workspaceId: input.workspaceId,
      title: input.title,
      kind: "paste",
      status: input.status ?? "ready",
      embeddingProvider:
        input.embeddingProvider === undefined
          ? "mock"
          : input.embeddingProvider,
      embeddingModel:
        input.embeddingModel === undefined
          ? "mock-hash-v1"
          : input.embeddingModel,
      sourceUrl: input.sourceUrl ?? null,
    })
    .returning();

  if (!source) {
    throw new Error("Failed to insert test source");
  }

  return { id: source.id, workspaceId: source.workspaceId };
};

const embedWithMock = async (
  active: RetrievalTestContext,
  content: string,
): Promise<number[]> => {
  const [embedding] = await active.mockEmbeddings.mockEmbeddingProvider.embed([
    content,
  ]);
  if (!embedding) {
    throw new Error("Failed to create mock embedding");
  }
  return embedding;
};

const createChunk = async (
  active: RetrievalTestContext,
  input: {
    workspaceId: string;
    sourceId: string;
    ordinal: number;
    content: string;
    embedding?: number[];
  },
): Promise<{ id: string }> => {
  const embedding =
    input.embedding ?? (await embedWithMock(active, input.content));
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
    .returning();

  if (!chunk) {
    throw new Error("Failed to insert test chunk");
  }

  return { id: chunk.id };
};

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const [
      dbModule,
      schemaModule,
      retrievalModule,
      providersModule,
      mockModule,
    ] = await Promise.all([
      import("@/db"),
      import("@/db/schema"),
      import("@/lib/ai/retrieval"),
      import("@/lib/ai/providers"),
      import("@/lib/ai/mock-embeddings"),
    ]);
    context = {
      database,
      db: dbModule.db,
      schema: schemaModule,
      retrieval: retrievalModule,
      providers: providersModule,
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

describe("provider factory", () => {
  it("returns the mock embedding and chat provider singletons", () => {
    const active = requireContext();
    const embeddingProvider = active.providers.getEmbeddingProvider();
    const chatProvider = active.providers.getChatProvider();

    expect(embeddingProvider.identity).toEqual({
      provider: "mock",
      model: "mock-hash-v1",
    });
    expect(chatProvider.identity).toEqual({
      provider: "mock",
      model: "mock-extractive-v1",
    });
    expect(active.providers.getEmbeddingProvider()).toBe(embeddingProvider);
    expect(active.providers.getChatProvider()).toBe(chatProvider);
  });
});

describe("retrieveChunks", () => {
  it("isolates workspaces even when content and embeddings are identical", async () => {
    const active = requireContext();
    const workspaceA = await createWorkspace(active, "retrieval-a@example.com");
    const workspaceB = await createWorkspace(active, "retrieval-b@example.com");
    const sharedContent = "Shared refund policy within thirty days.";

    const sourceA = await createSource(active, {
      workspaceId: workspaceA.workspaceId,
      title: "Shared Handbook",
    });
    const sourceB = await createSource(active, {
      workspaceId: workspaceB.workspaceId,
      title: "Shared Handbook",
    });
    const chunkA = await createChunk(active, {
      workspaceId: workspaceA.workspaceId,
      sourceId: sourceA.id,
      ordinal: 0,
      content: sharedContent,
    });
    const chunkB = await createChunk(active, {
      workspaceId: workspaceB.workspaceId,
      sourceId: sourceB.id,
      ordinal: 0,
      content: sharedContent,
    });
    // Independent FKs allow a source in workspace A to own a chunk row that
    // claims workspace B; both workspace filters must reject this stray row.
    const strayChunk = await createChunk(active, {
      workspaceId: workspaceB.workspaceId,
      sourceId: sourceA.id,
      ordinal: 1,
      content: sharedContent,
    });

    const resultsA = await active.retrieval.retrieveChunks({
      workspaceId: workspaceA.workspaceId,
      query: sharedContent,
    });
    const resultsB = await active.retrieval.retrieveChunks({
      workspaceId: workspaceB.workspaceId,
      query: sharedContent,
    });

    expect(resultsA.map((result) => result.chunkId)).toEqual([chunkA.id]);
    expect(resultsB.map((result) => result.chunkId)).toEqual([chunkB.id]);
    expect(resultsA.map((result) => result.chunkId)).not.toContain(
      strayChunk.id,
    );
    expect(resultsB.map((result) => result.chunkId)).not.toContain(
      strayChunk.id,
    );

    const crossWorkspaceSource = await active.retrieval.retrieveChunks({
      workspaceId: workspaceA.workspaceId,
      query: sharedContent,
      sourceId: sourceB.id,
    });
    const crossWorkspaceSourceReverse = await active.retrieval.retrieveChunks({
      workspaceId: workspaceB.workspaceId,
      query: sharedContent,
      sourceId: sourceA.id,
    });

    expect(crossWorkspaceSource).toEqual([]);
    expect(crossWorkspaceSourceReverse).toEqual([]);
  });

  it("excludes non-ready sources and mismatched provider/model identities", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "retrieval-filters@example.com",
    );
    const query = "refund policy within thirty days";

    const expectedSource = await createSource(active, {
      workspaceId,
      title: "Eligible",
    });
    const expectedChunk = await createChunk(active, {
      workspaceId,
      sourceId: expectedSource.id,
      ordinal: 0,
      content: "Eligible refund policy within thirty days.",
    });

    const excludedStatuses: SourceStatus[] = [
      "pending",
      "processing",
      "failed",
    ];
    for (const status of excludedStatuses) {
      const source = await createSource(active, {
        workspaceId,
        title: `Status ${status}`,
        status,
      });
      await createChunk(active, {
        workspaceId,
        sourceId: source.id,
        ordinal: 0,
        content: `Excluded ${status} refund policy within thirty days.`,
      });
    }

    const wrongProviderSource = await createSource(active, {
      workspaceId,
      title: "Wrong provider",
      embeddingProvider: "openai-compatible",
      embeddingModel: "mock-hash-v1",
    });
    await createChunk(active, {
      workspaceId,
      sourceId: wrongProviderSource.id,
      ordinal: 0,
      content: "Wrong provider refund policy within thirty days.",
    });

    const wrongModelSource = await createSource(active, {
      workspaceId,
      title: "Wrong model",
      embeddingProvider: "mock",
      embeddingModel: "other-model",
    });
    await createChunk(active, {
      workspaceId,
      sourceId: wrongModelSource.id,
      ordinal: 0,
      content: "Wrong model refund policy within thirty days.",
    });

    const nullIdentitySource = await createSource(active, {
      workspaceId,
      title: "Null identity",
      embeddingProvider: null,
      embeddingModel: null,
    });
    await createChunk(active, {
      workspaceId,
      sourceId: nullIdentitySource.id,
      ordinal: 0,
      content: "Null identity refund policy within thirty days.",
    });

    const results = await active.retrieval.retrieveChunks({
      workspaceId,
      query,
      topK: 10,
    });

    expect(results.map((result) => result.chunkId)).toEqual([expectedChunk.id]);
  });

  it("applies the optional sourceId filter within the workspace", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "retrieval-source-filter@example.com",
    );
    const sourceOne = await createSource(active, {
      workspaceId,
      title: "Source One",
    });
    const sourceTwo = await createSource(active, {
      workspaceId,
      title: "Source Two",
    });
    const chunkOne = await createChunk(active, {
      workspaceId,
      sourceId: sourceOne.id,
      ordinal: 0,
      content: "Refund policy source one.",
    });
    const chunkTwo = await createChunk(active, {
      workspaceId,
      sourceId: sourceTwo.id,
      ordinal: 0,
      content: "Refund policy source two.",
    });

    const allResults = await active.retrieval.retrieveChunks({
      workspaceId,
      query: "refund policy",
    });
    const filteredResults = await active.retrieval.retrieveChunks({
      workspaceId,
      query: "refund policy",
      sourceId: sourceTwo.id,
    });

    expect(
      allResults
        .map((result) => result.chunkId)
        .sort((left, right) => left.localeCompare(right)),
    ).toEqual(
      [chunkOne.id, chunkTwo.id].sort((left, right) =>
        left.localeCompare(right),
      ),
    );
    expect(filteredResults.map((result) => result.chunkId)).toEqual([
      chunkTwo.id,
    ]);
  });

  it("orders by ascending cosine distance and returns numeric similarity", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "retrieval-ordering@example.com",
    );
    const source = await createSource(active, {
      workspaceId,
      title: "Handbook",
      sourceUrl: "https://example.com/handbook",
    });
    const exactContent = "Refund requests are accepted within 30 days.";
    const partialContent = "Refund policy details for customers.";
    const unrelatedContent = "Quantum banana unicorn galaxy.";

    const exactChunk = await createChunk(active, {
      workspaceId,
      sourceId: source.id,
      ordinal: 0,
      content: exactContent,
    });
    const partialChunk = await createChunk(active, {
      workspaceId,
      sourceId: source.id,
      ordinal: 1,
      content: partialContent,
    });
    const unrelatedChunk = await createChunk(active, {
      workspaceId,
      sourceId: source.id,
      ordinal: 2,
      content: unrelatedContent,
    });

    const results = await active.retrieval.retrieveChunks({
      workspaceId,
      query: exactContent,
    });

    expect(results).toHaveLength(3);
    expect(results.map((result) => result.chunkId)).toEqual([
      exactChunk.id,
      partialChunk.id,
      unrelatedChunk.id,
    ]);
    for (const result of results) {
      expect(typeof result.similarity).toBe("number");
      expect(Number.isFinite(result.similarity)).toBe(true);
    }
    expect(results[0]?.similarity).toBeCloseTo(1, 5);
    expect(results[1]?.similarity ?? -1).toBeGreaterThan(
      results[2]?.similarity ?? -1,
    );
    expect(results[0]).toMatchObject({
      sourceId: source.id,
      sourceTitle: "Handbook",
      sourceUrl: "https://example.com/handbook",
      content: exactContent,
    });
  });

  it("uses topK default 6 and enforces integer bounds 1..10", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "retrieval-topk@example.com",
    );
    const source = await createSource(active, {
      workspaceId,
      title: "Large Source",
    });

    for (let ordinal = 0; ordinal < 12; ordinal += 1) {
      await createChunk(active, {
        workspaceId,
        sourceId: source.id,
        ordinal,
        content: `Refund policy chunk number ${ordinal} about customer requests.`,
      });
    }

    const defaultResults = await active.retrieval.retrieveChunks({
      workspaceId,
      query: "refund policy customer requests",
    });
    const oneResult = await active.retrieval.retrieveChunks({
      workspaceId,
      query: "refund policy customer requests",
      topK: 1,
    });
    const tenResults = await active.retrieval.retrieveChunks({
      workspaceId,
      query: "refund policy customer requests",
      topK: 10,
    });

    expect(defaultResults).toHaveLength(6);
    expect(oneResult).toHaveLength(1);
    expect(tenResults).toHaveLength(10);

    const invalidTopKs = [0, 11, 1.5, -1, Number.NaN];
    for (const topK of invalidTopKs) {
      await expect(
        active.retrieval.retrieveChunks({
          workspaceId,
          query: "refund policy",
          topK,
        }),
      ).rejects.toThrow(
        new RangeError("topK must be an integer between 1 and 10"),
      );
    }

    await expect(
      active.retrieval.retrieveChunks({
        workspaceId,
        query: "refund policy",
        topK: 11,
      }),
    ).rejects.toBeInstanceOf(RangeError);
  });

  it("returns an empty array when there are no matching chunks", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "retrieval-empty@example.com",
    );

    await expect(
      active.retrieval.retrieveChunks({
        workspaceId,
        query: "anything",
      }),
    ).resolves.toEqual([]);

    await expect(
      active.retrieval.retrieveChunks({
        workspaceId: crypto.randomUUID(),
        query: "anything",
      }),
    ).resolves.toEqual([]);
  });

  it("uses an injected embedding provider identity and propagates provider errors", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "retrieval-injected-provider@example.com",
    );
    const source = await createSource(active, {
      workspaceId,
      title: "Current Identity",
    });
    const chunk = await createChunk(active, {
      workspaceId,
      sourceId: source.id,
      ordinal: 0,
      content: "Refund policy within thirty days.",
    });

    const mismatchedProvider: EmbeddingProvider = {
      identity: { provider: "mock", model: "different-model" },
      embed: async (texts: string[]): Promise<number[][]> => {
        const vectors: number[][] = [];
        for (const text of texts) {
          vectors.push(await embedWithMock(active, text));
        }
        return vectors;
      },
    };
    const mismatchedResults = await active.retrieval.retrieveChunks({
      workspaceId,
      query: "Refund policy within thirty days.",
      embeddingProvider: mismatchedProvider,
    });
    expect(mismatchedResults).toEqual([]);

    const matchingProvider: EmbeddingProvider = {
      identity: { provider: "mock", model: "mock-hash-v1" },
      embed: async (texts: string[]): Promise<number[][]> => {
        const vectors: number[][] = [];
        for (const text of texts) {
          vectors.push(await embedWithMock(active, text));
        }
        return vectors;
      },
    };
    const matchingResults = await active.retrieval.retrieveChunks({
      workspaceId,
      query: "Refund policy within thirty days.",
      embeddingProvider: matchingProvider,
    });
    expect(matchingResults.map((result) => result.chunkId)).toEqual([chunk.id]);

    const providerError = new Error("provider failed");
    const failingProvider: EmbeddingProvider = {
      identity: { provider: "mock", model: "mock-hash-v1" },
      embed: async (): Promise<number[][]> => {
        throw providerError;
      },
    };
    await expect(
      active.retrieval.retrieveChunks({
        workspaceId,
        query: "refund",
        embeddingProvider: failingProvider,
      }),
    ).rejects.toBe(providerError);

    const invalidVectorProvider: EmbeddingProvider = {
      identity: { provider: "mock", model: "mock-hash-v1" },
      embed: async (): Promise<number[][]> => [[1, 0, 0]],
    };
    await expect(
      active.retrieval.retrieveChunks({
        workspaceId,
        query: "refund",
        embeddingProvider: invalidVectorProvider,
      }),
    ).rejects.toThrow(/1536/);
  });
});
