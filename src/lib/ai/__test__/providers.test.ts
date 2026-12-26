import { afterEach, describe, expect, it, vi } from "vitest";

import { mockChatProvider } from "@/lib/ai/mock-chat";
import { mockEmbeddingProvider } from "@/lib/ai/mock-embeddings";
import { getChatProvider, getEmbeddingProvider } from "@/lib/ai/providers";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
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

  it("builds an openai-compatible embedding provider from env", () => {
    vi.stubEnv("EMBEDDING_PROVIDER", "openai-compatible");
    vi.stubEnv("CHAT_PROVIDER", "mock");
    vi.stubEnv("EMBEDDING_BASE_URL", "https://api.example.test/v1");
    vi.stubEnv("EMBEDDING_API_KEY", "test-key");
    vi.stubEnv("EMBEDDING_MODEL", "embed-model");

    const provider = getEmbeddingProvider();

    expect(provider).not.toBe(mockEmbeddingProvider);
    expect(provider.identity).toEqual({
      provider: "openai-compatible",
      model: "embed-model",
    });
    expect(getChatProvider()).toBe(mockChatProvider);
  });

  it("builds an openai-compatible chat provider from env with configured max tokens", async () => {
    vi.stubEnv("EMBEDDING_PROVIDER", "mock");
    vi.stubEnv("CHAT_PROVIDER", "openai-compatible");
    vi.stubEnv("CHAT_BASE_URL", "https://api.example.test/v1/");
    vi.stubEnv("CHAT_API_KEY", "chat-key");
    vi.stubEnv("CHAT_MODEL", "chat-model");
    vi.stubEnv("CHAT_MAX_OUTPUT_TOKENS", "123");
    let capturedBody: unknown;
    const fetchMock = vi.fn(
      async (_url: string, init?: RequestInit): Promise<Response> => {
        capturedBody =
          typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
          { status: 200 },
        );
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = getChatProvider();
    expect(provider).not.toBe(mockChatProvider);
    expect(provider.identity).toEqual({
      provider: "openai-compatible",
      model: "chat-model",
    });

    const result = await provider.complete({
      system: "System",
      messages: [{ role: "user", content: "Hi" }],
    });
    expect(result).toEqual({ text: "ok" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedBody).toMatchObject({
      model: "chat-model",
      temperature: 0,
      max_tokens: 123,
      messages: [
        { role: "system", content: "System" },
        { role: "user", content: "Hi" },
      ],
    });
    expect(getEmbeddingProvider()).toBe(mockEmbeddingProvider);
  });

  it("requires embedding base URL, API key, and model for openai-compatible", () => {
    vi.stubEnv("EMBEDDING_PROVIDER", "openai-compatible");
    vi.stubEnv("EMBEDDING_BASE_URL", "");
    vi.stubEnv("EMBEDDING_API_KEY", "test-key");
    vi.stubEnv("EMBEDDING_MODEL", "embed-model");
    expect(() => getEmbeddingProvider()).toThrow(
      /EMBEDDING_BASE_URL is required/,
    );

    vi.stubEnv("EMBEDDING_BASE_URL", "https://api.example.test/v1");
    vi.stubEnv("EMBEDDING_API_KEY", "");
    expect(() => getEmbeddingProvider()).toThrow(
      /EMBEDDING_API_KEY is required/,
    );

    vi.stubEnv("EMBEDDING_API_KEY", "test-key");
    vi.stubEnv("EMBEDDING_MODEL", "");
    expect(() => getEmbeddingProvider()).toThrow(/EMBEDDING_MODEL is required/);
  });

  it("requires chat base URL, API key, and model for openai-compatible", () => {
    vi.stubEnv("CHAT_PROVIDER", "openai-compatible");
    vi.stubEnv("CHAT_BASE_URL", "");
    vi.stubEnv("CHAT_API_KEY", "chat-key");
    vi.stubEnv("CHAT_MODEL", "chat-model");
    expect(() => getChatProvider()).toThrow(/CHAT_BASE_URL is required/);

    vi.stubEnv("CHAT_BASE_URL", "https://api.example.test/v1");
    vi.stubEnv("CHAT_API_KEY", "");
    expect(() => getChatProvider()).toThrow(/CHAT_API_KEY is required/);

    vi.stubEnv("CHAT_API_KEY", "chat-key");
    vi.stubEnv("CHAT_MODEL", "");
    expect(() => getChatProvider()).toThrow(/CHAT_MODEL is required/);
  });

  it("validates and defaults CHAT_MAX_OUTPUT_TOKENS", async () => {
    vi.stubEnv("CHAT_PROVIDER", "openai-compatible");
    vi.stubEnv("CHAT_BASE_URL", "https://api.example.test/v1");
    vi.stubEnv("CHAT_API_KEY", "chat-key");
    vi.stubEnv("CHAT_MODEL", "chat-model");
    vi.stubEnv("CHAT_MAX_OUTPUT_TOKENS", "invalid");
    expect(() => getChatProvider()).toThrow(/CHAT_MAX_OUTPUT_TOKENS/);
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
