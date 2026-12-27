import { afterEach, describe, expect, it, vi } from "vitest";

import { EMBEDDING_DIMENSIONS } from "@/lib/ai/types";

import { createOpenAiCompatibleEmbeddingProvider } from "../openai-embeddings";
import type { FetchLike, SleepFn } from "../openai-http";

type FetchQueueItem =
  | Response
  | Error
  | ((url: string, init: RequestInit) => Response | Promise<Response>);

interface FetchCall {
  url: string;
  init: RequestInit;
  json: unknown;
}

interface FetchHarness {
  fetchImpl: FetchLike;
  calls: FetchCall[];
  delays: number[];
  sleep: SleepFn;
}

const createFetchHarness = (items: FetchQueueItem[]): FetchHarness => {
  const queue = [...items];
  const calls: FetchCall[] = [];
  const delays: number[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({
      url,
      init,
      json: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    });
    const item = queue.shift();
    if (item === undefined) {
      throw new Error("Unexpected extra fetch call");
    }
    if (item instanceof Error) {
      throw item;
    }
    if (typeof item === "function") {
      return await item(url, init);
    }
    return item;
  };
  const sleep: SleepFn = async (ms) => {
    delays.push(ms);
    await Promise.resolve();
  };
  return { fetchImpl, calls, delays, sleep };
};

const jsonResponse = (payload: unknown, status = 200): Response => {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
};

const embeddingVector = (marker: number): number[] => {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  vector[0] = marker;
  vector[1] = 1;
  return vector;
};

const createProvider = (harness: FetchHarness, timeoutMs?: number) => {
  return createOpenAiCompatibleEmbeddingProvider({
    baseUrl: "https://api.example.test/v1/",
    apiKey: "test-key",
    model: "embed-model",
    fetchImpl: harness.fetchImpl,
    sleep: harness.sleep,
    timeoutMs,
  });
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createOpenAiCompatibleEmbeddingProvider", () => {
  it("sends model/input with bearer auth and reorders embeddings by index", async () => {
    const harness = createFetchHarness([
      jsonResponse({
        data: [
          { index: 1, embedding: embeddingVector(2) },
          { index: 0, embedding: embeddingVector(1) },
        ],
      }),
    ]);
    const provider = createProvider(harness);

    expect(provider.identity).toEqual({
      provider: "openai-compatible",
      model: "embed-model",
    });

    const result = await provider.embed(["alpha", "beta"]);

    expect(result).toEqual([embeddingVector(1), embeddingVector(2)]);
    expect(harness.calls).toHaveLength(1);
    const call = harness.calls[0];
    expect(call?.url).toBe("https://api.example.test/v1/embeddings");
    expect(call?.init.method).toBe("POST");
    const headers = new Headers(call?.init.headers);
    expect(headers.get("authorization")).toBe("Bearer test-key");
    expect(headers.get("content-type")).toBe("application/json");
    expect(call?.json).toEqual({
      model: "embed-model",
      input: ["alpha", "beta"],
    });
    expect(harness.delays).toEqual([]);
  });

  it("returns an empty array without network calls for empty input", async () => {
    const harness = createFetchHarness([]);
    const provider = createProvider(harness);

    await expect(provider.embed([])).resolves.toEqual([]);
    expect(harness.calls).toHaveLength(0);
  });

  it("splits more than 64 inputs into batches of 64 and 1 preserving order", async () => {
    const firstBatch = Array.from({ length: 64 }, (_, index) => ({
      index,
      embedding: embeddingVector(index + 1),
    }));
    const secondBatch = [{ index: 0, embedding: embeddingVector(1000) }];
    const harness = createFetchHarness([
      jsonResponse({ data: firstBatch }),
      jsonResponse({ data: secondBatch }),
    ]);
    const provider = createProvider(harness);
    const texts = Array.from({ length: 65 }, (_, index) => `text-${index}`);

    const result = await provider.embed(texts);

    expect(harness.calls).toHaveLength(2);
    expect(harness.calls[0]?.json).toEqual({
      model: "embed-model",
      input: texts.slice(0, 64),
    });
    expect(harness.calls[1]?.json).toEqual({
      model: "embed-model",
      input: ["text-64"],
    });
    expect(result).toHaveLength(65);
    expect(result[0]?.[0]).toBe(1);
    expect(result[63]?.[0]).toBe(64);
    expect(result[64]?.[0]).toBe(1000);
    expect(
      result.every((vector) => vector.length === EMBEDDING_DIMENSIONS),
    ).toBe(true);
  });

  it("validates response data array, count, indices, dimensions, and finite values", async () => {
    const validEntry = { index: 0, embedding: embeddingVector(1) };
    const cases: Array<{
      name: string;
      response: Response;
      error: RegExp;
    }> = [
      {
        name: "missing data",
        response: jsonResponse({}),
        error: /data array|invalid response/i,
      },
      {
        name: "non-array data",
        response: jsonResponse({ data: "nope" }),
        error: /data array|invalid response/i,
      },
      {
        name: "wrong entry count",
        response: jsonResponse({ data: [validEntry] }),
        error: /returned 1 embeddings/i,
      },
      {
        name: "missing index",
        response: jsonResponse({
          data: [
            { embedding: embeddingVector(1) },
            { index: 1, embedding: embeddingVector(2) },
          ],
        }),
        error: /index/i,
      },
      {
        name: "negative index",
        response: jsonResponse({
          data: [validEntry, { index: -1, embedding: embeddingVector(2) }],
        }),
        error: /index/i,
      },
      {
        name: "out of range index",
        response: jsonResponse({
          data: [validEntry, { index: 2, embedding: embeddingVector(2) }],
        }),
        error: /index/i,
      },
      {
        name: "duplicate index",
        response: jsonResponse({
          data: [validEntry, { index: 0, embedding: embeddingVector(2) }],
        }),
        error: /duplicate|index/i,
      },
      {
        name: "too short embedding",
        response: jsonResponse({
          data: [
            validEntry,
            { index: 1, embedding: embeddingVector(2).slice(0, 1535) },
          ],
        }),
        error: /1536/,
      },
      {
        name: "too long embedding",
        response: jsonResponse({
          data: [
            validEntry,
            { index: 1, embedding: [...embeddingVector(2), 1] },
          ],
        }),
        error: /1536/,
      },
      {
        name: "non-numeric embedding value",
        response: jsonResponse({
          data: [
            validEntry,
            {
              index: 1,
              embedding: embeddingVector(2).map((value, index) =>
                index === 5 ? "bad" : value,
              ),
            },
          ],
        }),
        error: /1536|finite numbers/i,
      },
      {
        name: "infinite embedding value",
        response: new Response(
          `{"data":[{"index":0,"embedding":[1e999${",0".repeat(EMBEDDING_DIMENSIONS - 1)}]},{"index":1,"embedding":[${embeddingVector(2).join(",")}]}]}`,
          { status: 200, headers: { "content-type": "application/json" } },
        ),
        error: /1536|finite numbers/i,
      },
    ];

    for (const testCase of cases) {
      const harness = createFetchHarness([testCase.response]);
      const provider = createProvider(harness);
      await expect(
        provider.embed(["one", "two"]),
        testCase.name,
      ).rejects.toThrow(testCase.error);
      expect(harness.calls, testCase.name).toHaveLength(1);
      expect(harness.delays, testCase.name).toEqual([]);
    }
  });

  it("retries 429 and 5xx twice with 1s and 4s delays then succeeds", async () => {
    const harness = createFetchHarness([
      jsonResponse({ error: "rate limited" }, 429),
      jsonResponse({ error: "unavailable" }, 503),
      jsonResponse({ data: [{ index: 0, embedding: embeddingVector(7) }] }),
    ]);
    const provider = createProvider(harness);

    const result = await provider.embed(["hello"]);

    expect(result).toEqual([embeddingVector(7)]);
    expect(harness.calls).toHaveLength(3);
    expect(harness.delays).toEqual([1000, 4000]);
    for (const call of harness.calls) {
      expect(call.json).toEqual({ model: "embed-model", input: ["hello"] });
    }
  });

  it("stops retrying after three 5xx attempts and reports the HTTP status", async () => {
    const harness = createFetchHarness([
      jsonResponse({ error: "a" }, 500),
      jsonResponse({ error: "b" }, 500),
      jsonResponse({ error: "c" }, 502),
    ]);
    const provider = createProvider(harness);

    await expect(provider.embed(["hello"])).rejects.toThrow(/HTTP 502/);
    expect(harness.calls).toHaveLength(3);
    expect(harness.delays).toEqual([1000, 4000]);
  });

  it("retries network errors twice and reports the failure after three attempts", async () => {
    const harness = createFetchHarness([
      new Error("socket hang up"),
      new Error("socket hang up"),
      new Error("socket hang up"),
    ]);
    const provider = createProvider(harness);

    await expect(provider.embed(["hello"])).rejects.toThrow(
      /failed after 3 attempts.*socket hang up/i,
    );
    expect(harness.calls).toHaveLength(3);
    expect(harness.delays).toEqual([1000, 4000]);

    const recoverHarness = createFetchHarness([
      new Error("temporary network error"),
      jsonResponse({ data: [{ index: 0, embedding: embeddingVector(9) }] }),
    ]);
    const recoveringProvider = createProvider(recoverHarness);
    await expect(recoveringProvider.embed(["hello"])).resolves.toEqual([
      embeddingVector(9),
    ]);
    expect(recoverHarness.calls).toHaveLength(2);
    expect(recoverHarness.delays).toEqual([1000]);
  });

  it("does not retry non-retryable 4xx responses", async () => {
    const harness = createFetchHarness([
      jsonResponse({ error: "bad key" }, 401),
    ]);
    const provider = createProvider(harness);

    await expect(provider.embed(["hello"])).rejects.toThrow(/HTTP 401/);
    expect(harness.calls).toHaveLength(1);
    expect(harness.delays).toEqual([]);
  });

  it("does not retry invalid JSON responses", async () => {
    const harness = createFetchHarness([
      new Response("not json", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ]);
    const provider = createProvider(harness);

    await expect(provider.embed(["hello"])).rejects.toThrow(/invalid JSON/i);
    expect(harness.calls).toHaveLength(1);
    expect(harness.delays).toEqual([]);
  });

  it("rejects with AbortError without retrying when the caller signal is already aborted", async () => {
    const harness = createFetchHarness([]);
    const provider = createProvider(harness);
    const controller = new AbortController();
    controller.abort();

    await expect(
      provider.embed(["hello"], controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(harness.calls).toHaveLength(0);
    expect(harness.delays).toEqual([]);
  });

  it("times out each request attempt, aborts the signal, and retries", async () => {
    const seenSignals: AbortSignal[] = [];
    const hanging: FetchQueueItem = (_url, init) => {
      const signal = init.signal;
      expect(signal).toBeInstanceOf(AbortSignal);
      if (signal) {
        seenSignals.push(signal);
      }
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener(
          "abort",
          () => {
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      });
    };
    const harness = createFetchHarness([hanging, hanging, hanging]);
    const provider = createProvider(harness, 15);

    await expect(provider.embed(["hello"])).rejects.toThrow(/timed out/i);
    expect(harness.calls).toHaveLength(3);
    expect(harness.delays).toEqual([1000, 4000]);
    expect(seenSignals).toHaveLength(3);
    expect(seenSignals.every((signal) => signal.aborted)).toBe(true);
  });
});
