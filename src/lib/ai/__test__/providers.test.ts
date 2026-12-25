import { afterEach, describe, expect, it, vi } from "vitest";

import { mockChatProvider } from "@/lib/ai/mock-chat";
import { mockEmbeddingProvider } from "@/lib/ai/mock-embeddings";
import { getChatProvider, getEmbeddingProvider } from "@/lib/ai/providers";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("provider factory", () => {
  it("defaults both providers to mock singletons when env vars are unset", () => {
    vi.stubEnv("EMBEDDING_PROVIDER", undefined);
    vi.stubEnv("CHAT_PROVIDER", undefined);

    expect(getEmbeddingProvider()).toBe(mockEmbeddingProvider);
    expect(getEmbeddingProvider().identity).toEqual({
      provider: "mock",
      model: "mock-hash-v1",
    });
    expect(getChatProvider()).toBe(mockChatProvider);
    expect(getChatProvider().identity).toEqual({
      provider: "mock",
      model: "mock-extractive-v1",
    });
  });

  it("defaults both providers to mock singletons when env vars are empty", () => {
    vi.stubEnv("EMBEDDING_PROVIDER", "");
    vi.stubEnv("CHAT_PROVIDER", "");

    expect(getEmbeddingProvider()).toBe(mockEmbeddingProvider);
    expect(getChatProvider()).toBe(mockChatProvider);
  });

  it("returns mock singletons when both providers are explicitly configured as mock", () => {
    vi.stubEnv("EMBEDDING_PROVIDER", "mock");
    vi.stubEnv("CHAT_PROVIDER", "mock");

    expect(getEmbeddingProvider()).toBe(mockEmbeddingProvider);
    expect(getEmbeddingProvider().identity).toEqual({
      provider: "mock",
      model: "mock-hash-v1",
    });
    expect(getChatProvider()).toBe(mockChatProvider);
    expect(getChatProvider().identity).toEqual({
      provider: "mock",
      model: "mock-extractive-v1",
    });
  });

  it("throws an explicit not-implemented error for an openai-compatible embedding provider", () => {
    vi.stubEnv("EMBEDDING_PROVIDER", "openai-compatible");
    vi.stubEnv("CHAT_PROVIDER", "mock");

    expect(() => getEmbeddingProvider()).toThrow(
      new Error(
        "The openai-compatible embedding provider is not implemented yet",
      ),
    );
    expect(getChatProvider()).toBe(mockChatProvider);
  });

  it("throws an explicit not-implemented error for an openai-compatible chat provider", () => {
    vi.stubEnv("EMBEDDING_PROVIDER", "mock");
    vi.stubEnv("CHAT_PROVIDER", "openai-compatible");

    expect(() => getChatProvider()).toThrow(
      new Error("The openai-compatible chat provider is not implemented yet"),
    );
    expect(getEmbeddingProvider()).toBe(mockEmbeddingProvider);
  });

  it("throws an explicit validation error for an invalid embedding provider", () => {
    vi.stubEnv("EMBEDDING_PROVIDER", "invalid");
    vi.stubEnv("CHAT_PROVIDER", "mock");

    expect(() => getEmbeddingProvider()).toThrow(
      new Error(
        'EMBEDDING_PROVIDER must be "mock" or "openai-compatible", received "invalid"',
      ),
    );
    expect(getChatProvider()).toBe(mockChatProvider);
  });

  it("throws an explicit validation error for an invalid chat provider", () => {
    vi.stubEnv("EMBEDDING_PROVIDER", "mock");
    vi.stubEnv("CHAT_PROVIDER", "invalid");

    expect(() => getChatProvider()).toThrow(
      new Error(
        'CHAT_PROVIDER must be "mock" or "openai-compatible", received "invalid"',
      ),
    );
    expect(getEmbeddingProvider()).toBe(mockEmbeddingProvider);
  });

  it("restores preexisting provider env values with unstubAllEnvs", () => {
    const originalEmbedding = process.env.EMBEDDING_PROVIDER;
    const originalChat = process.env.CHAT_PROVIDER;

    vi.stubEnv("EMBEDDING_PROVIDER", "invalid");
    vi.stubEnv("CHAT_PROVIDER", "openai-compatible");
    vi.unstubAllEnvs();

    expect(process.env.EMBEDDING_PROVIDER).toBe(originalEmbedding);
    expect(process.env.CHAT_PROVIDER).toBe(originalChat);
  });
});
