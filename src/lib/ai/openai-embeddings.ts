import {
  OPENAI_COMPATIBLE_PROVIDER,
  type OpenAiProviderOptions,
  postOpenAiJson,
  resolveOpenAiTransport,
} from "./openai-http";
import {
  EMBEDDING_DIMENSIONS,
  type EmbeddingProvider,
  type ProviderIdentity,
} from "./types";

export const OPENAI_EMBEDDING_BATCH_SIZE = 64;

export type OpenAiEmbeddingProviderOptions = OpenAiProviderOptions;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

const parseEmbeddingResponse = (
  payload: unknown,
  expectedCount: number,
  providerLabel: string,
): number[][] => {
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error(
      `Embedding provider "${providerLabel}" returned an invalid response: missing data array`,
    );
  }

  const data = payload.data;
  if (data.length !== expectedCount) {
    throw new Error(
      `Embedding provider "${providerLabel}" returned ${data.length} embeddings for a batch of ${expectedCount}`,
    );
  }

  const ordered = new Array<number[] | undefined>(expectedCount);
  for (const entry of data) {
    if (!isRecord(entry)) {
      throw new Error(
        `Embedding provider "${providerLabel}" returned an invalid embedding entry`,
      );
    }

    const index = entry.index;
    if (
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= expectedCount
    ) {
      throw new Error(
        `Embedding provider "${providerLabel}" returned an invalid embedding index`,
      );
    }

    if (ordered[index] !== undefined) {
      throw new Error(
        `Embedding provider "${providerLabel}" returned a duplicate embedding index ${index}`,
      );
    }

    const embedding = entry.embedding;
    if (
      !Array.isArray(embedding) ||
      embedding.length !== EMBEDDING_DIMENSIONS ||
      !embedding.every(
        (value) => typeof value === "number" && Number.isFinite(value),
      )
    ) {
      throw new Error(
        `Embedding provider "${providerLabel}" returned an invalid embedding at index ${index}: expected ${EMBEDDING_DIMENSIONS} finite numbers`,
      );
    }

    ordered[index] = embedding;
  }

  if (ordered.some((embedding) => embedding === undefined)) {
    throw new Error(
      `Embedding provider "${providerLabel}" returned an incomplete embedding batch`,
    );
  }

  return ordered as number[][];
};

export const createOpenAiCompatibleEmbeddingProvider = (
  options: OpenAiEmbeddingProviderOptions,
): EmbeddingProvider => {
  const transport = resolveOpenAiTransport(options);
  const identity: ProviderIdentity = {
    provider: OPENAI_COMPATIBLE_PROVIDER,
    model: options.model,
  };
  const providerLabel = `${identity.provider}/${identity.model}`;

  return {
    identity,
    embed: async (
      texts: string[],
      signal?: AbortSignal,
    ): Promise<number[][]> => {
      if (texts.length === 0) {
        return [];
      }

      const embeddings: number[][] = [];
      for (
        let offset = 0;
        offset < texts.length;
        offset += OPENAI_EMBEDDING_BATCH_SIZE
      ) {
        const batch = texts.slice(offset, offset + OPENAI_EMBEDDING_BATCH_SIZE);
        const payload = await postOpenAiJson({
          transport,
          path: "/embeddings",
          body: {
            model: options.model,
            input: batch,
          },
          signal,
          label: `OpenAI-compatible embedding request (${providerLabel})`,
        });
        embeddings.push(
          ...parseEmbeddingResponse(payload, batch.length, providerLabel),
        );
      }

      return embeddings;
    },
  };
};
