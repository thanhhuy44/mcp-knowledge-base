import { and, asc, cosineDistance, eq, type SQL, sql } from "drizzle-orm";

import { db } from "@/db";
import { chunks, sources } from "@/db/schema";

import { getEmbeddingProvider } from "./providers";
import { EMBEDDING_DIMENSIONS, type EmbeddingProvider } from "./types";

const DEFAULT_TOP_K = 6;
const MIN_TOP_K = 1;
const MAX_TOP_K = 10;

export type RetrievedChunk = {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  sourceUrl: string | null;
  content: string;
  similarity: number;
};

export type RetrieveChunksOptions = {
  workspaceId: string;
  query: string;
  topK?: number;
  sourceId?: string;
  embeddingProvider?: EmbeddingProvider;
};

const resolveTopK = (topK: number | undefined): number => {
  const resolvedTopK = topK ?? DEFAULT_TOP_K;

  if (
    !Number.isInteger(resolvedTopK) ||
    resolvedTopK < MIN_TOP_K ||
    resolvedTopK > MAX_TOP_K
  ) {
    throw new RangeError("topK must be an integer between 1 and 10");
  }

  return resolvedTopK;
};

const embedQuery = async (
  provider: EmbeddingProvider,
  query: string,
): Promise<number[]> => {
  const vectors = await provider.embed([query]);
  const queryVector = vectors[0];

  if (
    !queryVector ||
    queryVector.length !== EMBEDDING_DIMENSIONS ||
    !queryVector.every(
      (value) => typeof value === "number" && Number.isFinite(value),
    )
  ) {
    throw new Error(
      `Embedding provider "${provider.identity.provider}/${provider.identity.model}" must return a query vector of ${EMBEDDING_DIMENSIONS} finite numbers`,
    );
  }

  return queryVector;
};

export const retrieveChunks = async (
  options: RetrieveChunksOptions,
): Promise<RetrievedChunk[]> => {
  const topK = resolveTopK(options.topK);
  const provider = options.embeddingProvider ?? getEmbeddingProvider();
  const queryVector = await embedQuery(provider, options.query);
  const distanceExpression = cosineDistance(chunks.embedding, queryVector);

  const filters: SQL[] = [
    eq(chunks.workspaceId, options.workspaceId),
    eq(sources.workspaceId, options.workspaceId),
    eq(sources.status, "ready"),
    eq(sources.embeddingProvider, provider.identity.provider),
    eq(sources.embeddingModel, provider.identity.model),
  ];

  if (options.sourceId !== undefined) {
    filters.push(eq(sources.id, options.sourceId));
  }

  const rows = await db
    .select({
      chunkId: chunks.id,
      sourceId: sources.id,
      sourceTitle: sources.title,
      sourceUrl: sources.sourceUrl,
      content: chunks.content,
      similarity: sql<number>`(1 - (${distanceExpression}))`,
    })
    .from(chunks)
    .innerJoin(sources, eq(chunks.sourceId, sources.id))
    .where(and(...filters))
    .orderBy(asc(distanceExpression))
    .limit(topK);

  return rows.map((row) => ({
    chunkId: row.chunkId,
    sourceId: row.sourceId,
    sourceTitle: row.sourceTitle,
    sourceUrl: row.sourceUrl,
    content: row.content,
    similarity: Number(row.similarity),
  }));
};
