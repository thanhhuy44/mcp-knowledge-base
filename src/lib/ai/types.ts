export const EMBEDDING_DIMENSIONS = 1536;

export type ProviderIdentity = {
  provider: string;
  model: string;
};

export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

export type EmbeddingProvider = {
  identity: ProviderIdentity;
  embed: (texts: string[], signal?: AbortSignal) => Promise<number[][]>;
};

export type ChatProvider = {
  identity: ProviderIdentity;
  complete: (input: {
    system: string;
    messages: ChatMessage[];
    signal?: AbortSignal;
  }) => Promise<{ text: string; inputTokens?: number; outputTokens?: number }>;
};
