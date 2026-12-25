import { eq } from "drizzle-orm";

import { db } from "@/db";
import { chunks, ingestionJobs, sources } from "@/db/schema";
import { getEmbeddingProvider } from "@/lib/ai/providers";
import { EMBEDDING_DIMENSIONS, type EmbeddingProvider } from "@/lib/ai/types";

import { chunkText, normalizeText, type TextChunk } from "./chunk";

export const EMBEDDING_BATCH_SIZE = 64;
export const MAX_ERROR_LENGTH = 1000;

export type IngestSourceOptions = {
  embeddingProvider?: EmbeddingProvider;
};

type EmbeddedChunk = {
  ordinal: number;
  content: string;
  charCount: number;
  embedding: number[];
};

type IngestSourceCoreInput = {
  sourceId: string;
  jobId?: string;
  embeddingProvider?: EmbeddingProvider;
};

const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};

const embedChunks = async (
  textChunks: TextChunk[],
  provider: EmbeddingProvider,
): Promise<EmbeddedChunk[]> => {
  const embeddedChunks: EmbeddedChunk[] = [];

  for (
    let offset = 0;
    offset < textChunks.length;
    offset += EMBEDDING_BATCH_SIZE
  ) {
    const batch = textChunks.slice(offset, offset + EMBEDDING_BATCH_SIZE);
    const vectors = await provider.embed(batch.map((chunk) => chunk.content));

    if (vectors.length !== batch.length) {
      throw new Error(
        `Embedding provider "${provider.identity.provider}/${provider.identity.model}" returned ${vectors.length} vectors for a batch of ${batch.length}`,
      );
    }

    for (let index = 0; index < batch.length; index += 1) {
      const chunk = batch[index];
      const vector = vectors[index];

      if (!chunk) {
        continue;
      }

      if (
        !vector ||
        !Array.isArray(vector) ||
        vector.length !== EMBEDDING_DIMENSIONS ||
        !vector.every(
          (value) => typeof value === "number" && Number.isFinite(value),
        )
      ) {
        throw new Error(
          `Embedding provider "${provider.identity.provider}/${provider.identity.model}" must return vectors of ${EMBEDDING_DIMENSIONS} finite numbers`,
        );
      }

      embeddedChunks.push({
        ordinal: offset + index,
        content: chunk.content,
        charCount: chunk.charCount,
        embedding: vector,
      });
    }
  }

  return embeddedChunks;
};

const markSourceAndJobFailed = async (input: {
  sourceId: string;
  jobId?: string;
  errorMessage: string;
}): Promise<void> => {
  const truncatedError = input.errorMessage.slice(0, MAX_ERROR_LENGTH);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(sources)
      .set({
        status: "failed",
        error: truncatedError,
        updatedAt: now,
      })
      .where(eq(sources.id, input.sourceId));

    if (input.jobId !== undefined) {
      await tx
        .update(ingestionJobs)
        .set({
          status: "failed",
          lockedAt: null,
          lastError: truncatedError,
          updatedAt: now,
        })
        .where(eq(ingestionJobs.id, input.jobId));
    }
  });
};

const ingestSourceCore = async (
  input: IngestSourceCoreInput,
): Promise<void> => {
  const [source] = await db
    .select()
    .from(sources)
    .where(eq(sources.id, input.sourceId));

  if (!source) {
    throw new Error("Source not found");
  }

  try {
    await db
      .update(sources)
      .set({
        status: "processing",
        error: null,
        updatedAt: new Date(),
      })
      .where(eq(sources.id, source.id));

    if (source.kind !== "paste") {
      throw new Error(
        `Unsupported source kind for this ingestion slice: ${source.kind}`,
      );
    }

    const normalizedText = normalizeText(source.rawText ?? "");
    const textChunks = chunkText(normalizedText);
    const embeddingProvider = input.embeddingProvider ?? getEmbeddingProvider();
    const embeddedChunks = await embedChunks(textChunks, embeddingProvider);
    const readyAt = new Date();

    await db.transaction(async (tx) => {
      await tx.delete(chunks).where(eq(chunks.sourceId, source.id));

      if (embeddedChunks.length > 0) {
        await tx.insert(chunks).values(
          embeddedChunks.map((chunk) => ({
            workspaceId: source.workspaceId,
            sourceId: source.id,
            ordinal: chunk.ordinal,
            content: chunk.content,
            charCount: chunk.charCount,
            embedding: chunk.embedding,
          })),
        );
      }

      await tx
        .update(sources)
        .set({
          status: "ready",
          rawText: normalizedText,
          fileBytes: null,
          chunkCount: embeddedChunks.length,
          embeddingProvider: embeddingProvider.identity.provider,
          embeddingModel: embeddingProvider.identity.model,
          error: null,
          readyAt,
          updatedAt: readyAt,
        })
        .where(eq(sources.id, source.id));

      if (input.jobId !== undefined) {
        await tx
          .update(ingestionJobs)
          .set({
            status: "done",
            lockedAt: null,
            lastError: null,
            updatedAt: readyAt,
          })
          .where(eq(ingestionJobs.id, input.jobId));
      }
    });
  } catch (error) {
    const errorMessage = getErrorMessage(error);

    try {
      await markSourceAndJobFailed({
        sourceId: source.id,
        jobId: input.jobId,
        errorMessage,
      });
    } catch {
      // Best effort; preserve the original processing error.
    }

    throw error;
  }
};

export const ingestSourceSync = async (
  sourceId: string,
  options?: IngestSourceOptions,
): Promise<void> => {
  await ingestSourceCore({
    sourceId,
    embeddingProvider: options?.embeddingProvider,
  });
};

export const ingestClaimedJobSource = async (input: {
  jobId: string;
  sourceId: string;
  embeddingProvider?: EmbeddingProvider;
}): Promise<void> => {
  await ingestSourceCore({
    sourceId: input.sourceId,
    jobId: input.jobId,
    embeddingProvider: input.embeddingProvider,
  });
};
