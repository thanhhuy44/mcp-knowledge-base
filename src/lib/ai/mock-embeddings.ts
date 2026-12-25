import {
  EMBEDDING_DIMENSIONS,
  type EmbeddingProvider,
  type ProviderIdentity,
} from "./types";

const FNV_OFFSET_BASIS = 2166136261;
const FNV_PRIME = 16777619;
const TOKEN_PATTERN = /[\p{L}\p{N}]+/gu;
const textEncoder = new TextEncoder();

const fnv1a32 = (value: string): number => {
  let hash = FNV_OFFSET_BASIS;
  for (const byte of textEncoder.encode(value)) {
    hash = Math.imul(hash ^ byte, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
};

const addHashedValue = (value: string, vector: number[]): void => {
  const index = fnv1a32(value) % EMBEDDING_DIMENSIONS;
  vector[index] = (vector[index] ?? 0) + 1;
};

const tokenize = (text: string): string[] => {
  const normalized = text.normalize("NFKC").toLowerCase();
  return normalized.match(TOKEN_PATTERN) ?? [];
};

const embedText = (text: string): number[] => {
  const tokens = tokenize(text);

  if (tokens.length === 0) {
    return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, index) =>
      index === 0 ? 1 : 0,
    );
  }

  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    addHashedValue(token, vector);

    if (index > 0) {
      const previousToken = tokens[index - 1] ?? "";
      // The token regex excludes whitespace, so one space is an unambiguous bigram delimiter.
      addHashedValue(`${previousToken} ${token}`, vector);
    }
  }

  const magnitude = Math.sqrt(
    vector.reduce((sum, value) => sum + value * value, 0),
  );

  return vector.map((value) => value / magnitude);
};

const mockEmbeddingIdentity: ProviderIdentity = {
  provider: "mock",
  model: "mock-hash-v1",
};

export const mockEmbeddingProvider: EmbeddingProvider = {
  identity: mockEmbeddingIdentity,
  embed: async (
    texts: string[],
    _signal?: AbortSignal,
  ): Promise<number[][]> => {
    return texts.map(embedText);
  },
};
