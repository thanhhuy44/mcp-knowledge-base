import { eq } from "drizzle-orm";

import { db } from "@/db";
import { chunks, ingestionJobs, type Source, sources } from "@/db/schema";
import { getEmbeddingProvider } from "@/lib/ai/providers";
import { EMBEDDING_DIMENSIONS, type EmbeddingProvider } from "@/lib/ai/types";
import {
  type FetchedUrlResponse,
  fetchPublicUrl,
  type FetchPublicUrlOptions,
} from "@/lib/http/guard";

import { chunkText, normalizeText, type TextChunk } from "./chunk";
import { extractHtml, extractUpload } from "./extract";

export const EMBEDDING_BATCH_SIZE = 64;
export const MAX_ERROR_LENGTH = 1000;
export const DEFAULT_RETRY_BASE_MS = 2000;
export const DEFAULT_URL_FETCH_TIMEOUT_MS = 10_000;

export type UrlFetcher = (
  url: string,
  options?: FetchPublicUrlOptions,
) => Promise<FetchedUrlResponse>;

export type IngestSourceOptions = {
  embeddingProvider?: EmbeddingProvider;
  urlFetch?: UrlFetcher;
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
  urlFetch?: UrlFetcher;
};

type ExtractedSourceContent = {
  rawText: string;
  title: string;
  byteSize: number | null;
};

const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};

const readPositiveIntEnv = (name: string, fallback: number): number => {
  const rawValue = process.env[name]?.trim();
  if (!rawValue || !/^\d+$/u.test(rawValue)) {
    return fallback;
  }
  const parsed = Number(rawValue);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const readAllowPrivateUrlsEnv = (): boolean => {
  return process.env.ALLOW_PRIVATE_URLS?.trim().toLowerCase() === "true";
};

const resolveUrlTitle = (
  extractedTitle: string | null,
  finalUrl: string,
): string => {
  const candidate = extractedTitle?.trim();
  if (candidate && candidate.length > 0) {
    return candidate.slice(0, 200);
  }
  try {
    return new URL(finalUrl).hostname.slice(0, 200);
  } catch {
    return finalUrl.slice(0, 200);
  }
};

const extractSourceContent = async (
  source: Source,
  input: { urlFetch?: UrlFetcher },
): Promise<ExtractedSourceContent> => {
  if (source.kind === "paste") {
    return {
      rawText: source.rawText ?? "",
      title: source.title,
      byteSize: source.byteSize,
    };
  }

  if (source.kind === "upload") {
    if (source.fileBytes === null) {
      throw new Error("Uploaded file bytes are missing");
    }
    const rawText = await extractUpload(
      source.fileBytes,
      source.fileName ?? "",
      source.mimeType ?? "",
    );
    return { rawText, title: source.title, byteSize: source.byteSize };
  }

  if (source.kind === "url") {
    if (!source.sourceUrl) {
      throw new Error("URL source is missing its URL");
    }
    const fetchUrl = input.urlFetch ?? fetchPublicUrl;
    const fetched = await fetchUrl(source.sourceUrl, {
      allowPrivateUrls: readAllowPrivateUrlsEnv(),
      timeoutMs: readPositiveIntEnv(
        "URL_FETCH_TIMEOUT_MS",
        DEFAULT_URL_FETCH_TIMEOUT_MS,
      ),
    });

    let decoded: string;
    try {
      decoded = new TextDecoder("utf-8", { fatal: true }).decode(fetched.body);
    } catch {
      throw new Error("URL content is not valid UTF-8 text");
    }

    let rawText = decoded;
    let extractedTitle: string | null = null;
    if (fetched.contentType === "text/html") {
      const extracted = extractHtml(decoded);
      rawText = extracted.text;
      extractedTitle = extracted.title;
    }

    const title =
      source.title.trim().length > 0
        ? source.title
        : resolveUrlTitle(extractedTitle, fetched.url);

    return {
      rawText,
      title,
      byteSize: fetched.body.byteLength,
    };
  }

  throw new Error(`Unsupported source kind: ${String(source.kind)}`);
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

const handleProcessingFailure = async (input: {
  sourceId: string;
  jobId?: string;
  errorMessage: string;
}): Promise<void> => {
  const truncatedError = input.errorMessage.slice(0, MAX_ERROR_LENGTH);
  const now = new Date();

  await db.transaction(async (tx) => {
    const markSourceFailed = async (): Promise<void> => {
      await tx
        .update(sources)
        .set({
          status: "failed",
          error: truncatedError,
          updatedAt: now,
        })
        .where(eq(sources.id, input.sourceId));
    };

    if (input.jobId === undefined) {
      await markSourceFailed();
      return;
    }

    const [job] = await tx
      .select()
      .from(ingestionJobs)
      .where(eq(ingestionJobs.id, input.jobId))
      .limit(1)
      .for("update");

    if (!job) {
      await markSourceFailed();
      return;
    }

    if (job.attempts < job.maxAttempts) {
      const retryBaseMs = readPositiveIntEnv(
        "INGEST_RETRY_BASE_MS",
        DEFAULT_RETRY_BASE_MS,
      );
      const delayMs = retryBaseMs * 4 ** Math.max(job.attempts - 1, 0);
      await tx
        .update(ingestionJobs)
        .set({
          status: "queued",
          lockedAt: null,
          lastError: truncatedError,
          runAt: new Date(now.getTime() + delayMs),
          updatedAt: now,
        })
        .where(eq(ingestionJobs.id, job.id));
      await tx
        .update(sources)
        .set({
          status: "pending",
          error: null,
          updatedAt: now,
        })
        .where(eq(sources.id, input.sourceId));
      return;
    }

    await tx
      .update(ingestionJobs)
      .set({
        status: "failed",
        lockedAt: null,
        lastError: truncatedError,
        updatedAt: now,
      })
      .where(eq(ingestionJobs.id, job.id));
    await markSourceFailed();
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

    const extracted = await extractSourceContent(source, {
      urlFetch: input.urlFetch,
    });
    const normalizedText = normalizeText(extracted.rawText);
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
          title: extracted.title,
          rawText: normalizedText,
          fileBytes: null,
          byteSize: extracted.byteSize,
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
      await handleProcessingFailure({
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
    urlFetch: options?.urlFetch,
  });
};

export const ingestClaimedJobSource = async (input: {
  jobId: string;
  sourceId: string;
  embeddingProvider?: EmbeddingProvider;
  urlFetch?: UrlFetcher;
}): Promise<void> => {
  await ingestSourceCore({
    sourceId: input.sourceId,
    jobId: input.jobId,
    embeddingProvider: input.embeddingProvider,
    urlFetch: input.urlFetch,
  });
};
