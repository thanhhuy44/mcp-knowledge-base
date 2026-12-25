import { mockChatProvider } from "./mock-chat";
import { mockEmbeddingProvider } from "./mock-embeddings";
import type { ChatProvider, EmbeddingProvider } from "./types";

type ConfiguredProvider = "mock" | "openai-compatible";

const PROVIDER_ENV = {
  embedding: "EMBEDDING_PROVIDER",
  chat: "CHAT_PROVIDER",
} as const;

const readConfiguredProvider = (
  variableName: (typeof PROVIDER_ENV)[keyof typeof PROVIDER_ENV],
): ConfiguredProvider => {
  const rawValue = process.env[variableName];
  const value = rawValue === undefined || rawValue === "" ? "mock" : rawValue;

  if (value === "mock" || value === "openai-compatible") {
    return value;
  }

  throw new Error(
    `${variableName} must be "mock" or "openai-compatible", received "${value}"`,
  );
};

export const getEmbeddingProvider = (): EmbeddingProvider => {
  const configuredProvider = readConfiguredProvider(PROVIDER_ENV.embedding);

  if (configuredProvider === "mock") {
    return mockEmbeddingProvider;
  }

  throw new Error(
    "The openai-compatible embedding provider is not implemented yet",
  );
};

export const getChatProvider = (): ChatProvider => {
  const configuredProvider = readConfiguredProvider(PROVIDER_ENV.chat);

  if (configuredProvider === "mock") {
    return mockChatProvider;
  }

  throw new Error("The openai-compatible chat provider is not implemented yet");
};
