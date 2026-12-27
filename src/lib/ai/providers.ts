import { mockChatProvider } from "./mock-chat";
import { mockEmbeddingProvider } from "./mock-embeddings";
import {
  createOpenAiCompatibleChatProvider,
  DEFAULT_CHAT_MAX_OUTPUT_TOKENS,
} from "./openai-chat";
import { createOpenAiCompatibleEmbeddingProvider } from "./openai-embeddings";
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

const readRequiredEnv = (name: string, label: string): string => {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `${name} is required for the openai-compatible ${label} provider`,
    );
  }
  return value;
};

const readChatMaxOutputTokens = (): number => {
  const rawValue = process.env.CHAT_MAX_OUTPUT_TOKENS?.trim();
  if (!rawValue) {
    return DEFAULT_CHAT_MAX_OUTPUT_TOKENS;
  }
  if (!/^\d+$/u.test(rawValue)) {
    throw new Error(
      `CHAT_MAX_OUTPUT_TOKENS must be a positive integer, received "${rawValue}"`,
    );
  }
  const parsed = Number(rawValue);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(
      `CHAT_MAX_OUTPUT_TOKENS must be a positive integer, received "${rawValue}"`,
    );
  }
  return parsed;
};

export const getEmbeddingProvider = (): EmbeddingProvider => {
  const configuredProvider = readConfiguredProvider(PROVIDER_ENV.embedding);

  if (configuredProvider === "mock") {
    return mockEmbeddingProvider;
  }

  return createOpenAiCompatibleEmbeddingProvider({
    baseUrl: readRequiredEnv("EMBEDDING_BASE_URL", "embedding"),
    apiKey: readRequiredEnv("EMBEDDING_API_KEY", "embedding"),
    model: readRequiredEnv("EMBEDDING_MODEL", "embedding"),
  });
};

export const getChatProvider = (): ChatProvider => {
  const configuredProvider = readConfiguredProvider(PROVIDER_ENV.chat);

  if (configuredProvider === "mock") {
    return mockChatProvider;
  }

  return createOpenAiCompatibleChatProvider({
    baseUrl: readRequiredEnv("CHAT_BASE_URL", "chat"),
    apiKey: readRequiredEnv("CHAT_API_KEY", "chat"),
    model: readRequiredEnv("CHAT_MODEL", "chat"),
    maxOutputTokens: readChatMaxOutputTokens(),
  });
};
