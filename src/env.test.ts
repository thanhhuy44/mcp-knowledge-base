import { describe, expect, it, vi } from "vitest";

import { createAppEnv } from "@/env";

const baseServerEnv = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/mcp_kb_test",
  BETTER_AUTH_SECRET: "test-better-auth-secret",
};

type RuntimeEnvOverrides = Record<string, string | undefined>;

const createServerEnv = (
  overrides: RuntimeEnvOverrides = {},
): ReturnType<typeof createAppEnv> => {
  return createAppEnv({
    isServer: true,
    runtimeEnv: { ...baseServerEnv, ...overrides },
  });
};

const expectInvalidServerEnv = (overrides: RuntimeEnvOverrides): void => {
  const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(() => createServerEnv(overrides)).toThrow(
      "Invalid environment variables",
    );
  } finally {
    consoleSpy.mockRestore();
  }
};

describe("createAppEnv server defaults", () => {
  it("applies the documented defaults with only required variables", () => {
    const env = createServerEnv();

    expect(env.BETTER_AUTH_URL).toBe("http://localhost:3000");
    expect(env.PORT).toBe(3000);
    expect(env.EMBEDDING_PROVIDER).toBe("mock");
    expect(env.CHAT_PROVIDER).toBe("mock");
    expect(env.CHAT_MAX_OUTPUT_TOKENS).toBe(600);
    expect(env.INGEST_POLL_MS).toBe(1000);
    expect(env.INGEST_MAX_ATTEMPTS).toBe(3);
    expect(env.INGEST_RETRY_BASE_MS).toBe(2000);
    expect(env.URL_FETCH_TIMEOUT_MS).toBe(10000);
    expect(env.ALLOW_PRIVATE_URLS).toBe(false);
    expect(env.SEED_DEMO_EMAIL).toBe("demo@mcp-kb.local");
    expect(env.SEED_DEMO_PASSWORD).toBe("demo-password-2027");
    expect(env.EMBEDDING_BASE_URL).toBeUndefined();
    expect(env.EMBEDDING_API_KEY).toBeUndefined();
    expect(env.EMBEDDING_MODEL).toBeUndefined();
    expect(env.CHAT_BASE_URL).toBeUndefined();
    expect(env.CHAT_API_KEY).toBeUndefined();
    expect(env.CHAT_MODEL).toBeUndefined();
  });

  it("requires DATABASE_URL and BETTER_AUTH_SECRET", () => {
    expectInvalidServerEnv({ DATABASE_URL: undefined });
    expectInvalidServerEnv({ BETTER_AUTH_SECRET: undefined });
  });
});

describe("createAppEnv strict coercion", () => {
  it("keeps false false and accepts true for ALLOW_PRIVATE_URLS", () => {
    expect(createServerEnv().ALLOW_PRIVATE_URLS).toBe(false);
    expect(
      createServerEnv({ ALLOW_PRIVATE_URLS: "false" }).ALLOW_PRIVATE_URLS,
    ).toBe(false);
    expect(
      createServerEnv({ ALLOW_PRIVATE_URLS: "true" }).ALLOW_PRIVATE_URLS,
    ).toBe(true);
  });

  it("rejects non-boolean strings for ALLOW_PRIVATE_URLS", () => {
    expectInvalidServerEnv({ ALLOW_PRIVATE_URLS: "1" });
    expectInvalidServerEnv({ ALLOW_PRIVATE_URLS: "0" });
    expectInvalidServerEnv({ ALLOW_PRIVATE_URLS: "yes" });
    expectInvalidServerEnv({ ALLOW_PRIVATE_URLS: "TRUE" });
  });

  it("parses valid numeric overrides into numbers", () => {
    const env = createServerEnv({
      PORT: "4301",
      EMBEDDING_PROVIDER: "mock",
      CHAT_MAX_OUTPUT_TOKENS: "800",
      INGEST_POLL_MS: "250",
      INGEST_MAX_ATTEMPTS: "5",
      INGEST_RETRY_BASE_MS: "500",
      URL_FETCH_TIMEOUT_MS: "3000",
    });

    expect(env.PORT).toBe(4301);
    expect(env.CHAT_MAX_OUTPUT_TOKENS).toBe(800);
    expect(env.INGEST_POLL_MS).toBe(250);
    expect(env.INGEST_MAX_ATTEMPTS).toBe(5);
    expect(env.INGEST_RETRY_BASE_MS).toBe(500);
    expect(env.URL_FETCH_TIMEOUT_MS).toBe(3000);
  });

  const invalidNumericCases: Array<[string, string]> = [
    ["PORT", "0"],
    ["PORT", "65536"],
    ["PORT", "3000.5"],
    ["PORT", "not-a-port"],
    ["CHAT_MAX_OUTPUT_TOKENS", "0"],
    ["INGEST_POLL_MS", "-1"],
    ["INGEST_MAX_ATTEMPTS", "0"],
    ["INGEST_RETRY_BASE_MS", "1.5"],
    ["URL_FETCH_TIMEOUT_MS", "abc"],
  ];

  it.each(invalidNumericCases)(
    "rejects invalid %s value %s",
    (key: string, value: string): void => {
      expectInvalidServerEnv({ [key]: value });
    },
  );

  it("validates URL, email, and provider enum fields", () => {
    expectInvalidServerEnv({ BETTER_AUTH_URL: "not-a-url" });
    expectInvalidServerEnv({ SEED_DEMO_EMAIL: "not-an-email" });
    expectInvalidServerEnv({ EMBEDDING_PROVIDER: "openai" });
    expectInvalidServerEnv({ CHAT_PROVIDER: "anthropic" });
  });
});

describe("createAppEnv conditional provider requirements", () => {
  it("allows mock providers without provider credentials", () => {
    const env = createServerEnv({
      EMBEDDING_PROVIDER: "mock",
      CHAT_PROVIDER: "mock",
    });

    expect(env.EMBEDDING_BASE_URL).toBeUndefined();
    expect(env.CHAT_API_KEY).toBeUndefined();
  });

  it("requires embedding settings for openai-compatible embeddings", () => {
    const valid = {
      EMBEDDING_PROVIDER: "openai-compatible",
      EMBEDDING_BASE_URL: "https://api.openai.com/v1",
      EMBEDDING_API_KEY: "embedding-key",
      EMBEDDING_MODEL: "text-embedding-3-small",
    };

    for (const key of [
      "EMBEDDING_BASE_URL",
      "EMBEDDING_API_KEY",
      "EMBEDDING_MODEL",
    ]) {
      expectInvalidServerEnv({ ...valid, [key]: undefined });
      expectInvalidServerEnv({ ...valid, [key]: "" });
    }

    const env = createServerEnv(valid);
    expect(env.EMBEDDING_BASE_URL).toBe("https://api.openai.com/v1");
    expect(env.EMBEDDING_API_KEY).toBe("embedding-key");
    expect(env.EMBEDDING_MODEL).toBe("text-embedding-3-small");
  });

  it("requires chat settings for openai-compatible chat", () => {
    const valid = {
      CHAT_PROVIDER: "openai-compatible",
      CHAT_BASE_URL: "https://api.inference.example/v1",
      CHAT_API_KEY: "chat-key",
      CHAT_MODEL: "chat-model",
    };

    for (const key of ["CHAT_BASE_URL", "CHAT_API_KEY", "CHAT_MODEL"]) {
      expectInvalidServerEnv({ ...valid, [key]: undefined });
      expectInvalidServerEnv({ ...valid, [key]: "" });
    }

    const env = createServerEnv(valid);
    expect(env.CHAT_BASE_URL).toBe("https://api.inference.example/v1");
    expect(env.CHAT_API_KEY).toBe("chat-key");
    expect(env.CHAT_MODEL).toBe("chat-model");
  });

  it("rejects invalid optional provider URLs", () => {
    expectInvalidServerEnv({ EMBEDDING_BASE_URL: "not-a-url" });
    expectInvalidServerEnv({ CHAT_BASE_URL: "ftp://example.com" });
  });
});

describe("createAppEnv runtime separation", () => {
  it("exposes only VITE_ variables on the client and blocks server access", () => {
    const env = createAppEnv({
      isServer: false,
      runtimeEnv: {
        VITE_APP_TITLE: "MCP Knowledge Base",
        DATABASE_URL: "postgresql://user:secret@localhost:5432/mcp_kb",
        BETTER_AUTH_SECRET: "server-only-secret",
      },
    });

    expect(env.VITE_APP_TITLE).toBe("MCP Knowledge Base");
    expect(Object.keys(env)).toEqual(["VITE_APP_TITLE"]);
    expect(() => env.DATABASE_URL).toThrow(
      /server-side environment variable on the client/,
    );
  });

  it("does not require server variables in the client runtime", () => {
    const env = createAppEnv({
      isServer: false,
      runtimeEnv: {},
    });

    expect(env.VITE_APP_TITLE).toBeUndefined();
  });
});
