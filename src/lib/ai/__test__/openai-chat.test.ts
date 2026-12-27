import { afterEach, describe, expect, it, vi } from "vitest";

import { createOpenAiCompatibleChatProvider } from "../openai-chat";
import {
  type FetchLike,
  OPENAI_REQUEST_TIMEOUT_MS,
  type SleepFn,
} from "../openai-http";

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

const createProvider = (
  harness: FetchHarness,
  options?: { maxOutputTokens?: number; timeoutMs?: number },
) => {
  return createOpenAiCompatibleChatProvider({
    baseUrl: "https://api.example.test/v1/",
    apiKey: "chat-key",
    model: "chat-model",
    fetchImpl: harness.fetchImpl,
    sleep: harness.sleep,
    timeoutMs: options?.timeoutMs,
    maxOutputTokens: options?.maxOutputTokens,
  });
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createOpenAiCompatibleChatProvider", () => {
  it("sends system, history, and user messages with bearer auth and temperature 0", async () => {
    const harness = createFetchHarness([
      jsonResponse({
        choices: [{ message: { content: "Final answer [1]" } }],
        usage: { prompt_tokens: 42, completion_tokens: 7 },
      }),
    ]);
    const provider = createProvider(harness);

    expect(provider.identity).toEqual({
      provider: "openai-compatible",
      model: "chat-model",
    });

    const result = await provider.complete({
      system: "You answer only from context.",
      messages: [
        { role: "user", content: "First question" },
        { role: "assistant", content: "First answer" },
        { role: "user", content: "Follow-up question" },
      ],
    });

    expect(result).toEqual({
      text: "Final answer [1]",
      inputTokens: 42,
      outputTokens: 7,
    });
    expect(harness.calls).toHaveLength(1);
    const call = harness.calls[0];
    expect(call?.url).toBe("https://api.example.test/v1/chat/completions");
    expect(call?.init.method).toBe("POST");
    const headers = new Headers(call?.init.headers);
    expect(headers.get("authorization")).toBe("Bearer chat-key");
    expect(headers.get("content-type")).toBe("application/json");
    expect(call?.json).toEqual({
      model: "chat-model",
      temperature: 0,
      max_tokens: 600,
      messages: [
        { role: "system", content: "You answer only from context." },
        { role: "user", content: "First question" },
        { role: "assistant", content: "First answer" },
        { role: "user", content: "Follow-up question" },
      ],
    });
    expect(harness.delays).toEqual([]);
    expect(OPENAI_REQUEST_TIMEOUT_MS).toBe(30_000);
  });

  it("uses configured max output tokens and tolerates missing or invalid usage", async () => {
    const missingUsage = createFetchHarness([
      jsonResponse({ choices: [{ message: { content: "No usage" } }] }),
    ]);
    const provider = createProvider(missingUsage, { maxOutputTokens: 321 });

    const result = await provider.complete({
      system: "System",
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(result).toEqual({ text: "No usage" });
    expect(result.inputTokens).toBeUndefined();
    expect(result.outputTokens).toBeUndefined();
    const body = missingUsage.calls[0]?.json as { max_tokens?: number };
    expect(body.max_tokens).toBe(321);

    const partialUsage = createFetchHarness([
      jsonResponse({
        choices: [{ message: { content: "Ok" } }],
        usage: { prompt_tokens: 5, completion_tokens: "bad" },
      }),
    ]);
    const partialResult = await createProvider(partialUsage).complete({
      system: "System",
      messages: [{ role: "user", content: "Hi" }],
    });
    expect(partialResult).toEqual({ text: "Ok", inputTokens: 5 });

    const invalidUsage = createFetchHarness([
      jsonResponse({
        choices: [{ message: { content: "Ok" } }],
        usage: { prompt_tokens: -1, completion_tokens: 1.5 },
      }),
    ]);
    await expect(
      createProvider(invalidUsage).complete({
        system: "System",
        messages: [{ role: "user", content: "Hi" }],
      }),
    ).resolves.toEqual({ text: "Ok" });
  });

  it("validates response choices and message content", async () => {
    const payloads: Array<{ payload: unknown; error: RegExp }> = [
      { payload: {}, error: /choices/i },
      { payload: { choices: [] }, error: /choices/i },
      { payload: { choices: [{}] }, error: /content/i },
      { payload: { choices: [{ message: {} }] }, error: /content/i },
      {
        payload: { choices: [{ message: { content: null } }] },
        error: /content/i,
      },
      {
        payload: { choices: [{ message: { content: 42 } }] },
        error: /content/i,
      },
      { payload: null, error: /choices/i },
    ];

    for (const testCase of payloads) {
      const harness = createFetchHarness([jsonResponse(testCase.payload)]);
      await expect(
        createProvider(harness).complete({
          system: "System",
          messages: [{ role: "user", content: "Hi" }],
        }),
      ).rejects.toThrow(testCase.error);
      expect(harness.calls).toHaveLength(1);
    }
  });

  it("retries 429, 5xx, and network failures with 1s and 4s delays", async () => {
    const harness = createFetchHarness([
      jsonResponse({ error: "slow down" }, 429),
      new Error("connection reset"),
      jsonResponse({ choices: [{ message: { content: "Recovered" } }] }),
    ]);

    const result = await createProvider(harness).complete({
      system: "System",
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(result).toEqual({ text: "Recovered" });
    expect(harness.calls).toHaveLength(3);
    expect(harness.delays).toEqual([1000, 4000]);

    const exhausted = createFetchHarness([
      jsonResponse({ error: "a" }, 500),
      jsonResponse({ error: "b" }, 500),
      jsonResponse({ error: "c" }, 503),
    ]);
    await expect(
      createProvider(exhausted).complete({
        system: "System",
        messages: [{ role: "user", content: "Hi" }],
      }),
    ).rejects.toThrow(/HTTP 503/);
    expect(exhausted.calls).toHaveLength(3);
    expect(exhausted.delays).toEqual([1000, 4000]);
  });

  it("does not retry 4xx responses or invalid JSON", async () => {
    const badRequest = createFetchHarness([
      jsonResponse({ error: "bad request" }, 400),
    ]);
    await expect(
      createProvider(badRequest).complete({
        system: "System",
        messages: [{ role: "user", content: "Hi" }],
      }),
    ).rejects.toThrow(/HTTP 400/);
    expect(badRequest.calls).toHaveLength(1);
    expect(badRequest.delays).toEqual([]);

    const invalidJson = createFetchHarness([
      new Response("not json", { status: 200 }),
    ]);
    await expect(
      createProvider(invalidJson).complete({
        system: "System",
        messages: [{ role: "user", content: "Hi" }],
      }),
    ).rejects.toThrow(/invalid JSON/i);
    expect(invalidJson.calls).toHaveLength(1);
    expect(invalidJson.delays).toEqual([]);
  });

  it("honors an aborted caller signal without issuing requests", async () => {
    const harness = createFetchHarness([]);
    const controller = new AbortController();
    controller.abort();

    await expect(
      createProvider(harness).complete({
        system: "System",
        messages: [{ role: "user", content: "Hi" }],
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(harness.calls).toHaveLength(0);
    expect(harness.delays).toEqual([]);
  });

  it("times out a hanging request, aborts its signal, and retries", async () => {
    const seenSignals: AbortSignal[] = [];
    const hanging: FetchQueueItem = (_url, init) => {
      if (init.signal) {
        seenSignals.push(init.signal);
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

    await expect(
      createProvider(harness, { timeoutMs: 15 }).complete({
        system: "System",
        messages: [{ role: "user", content: "Hi" }],
      }),
    ).rejects.toThrow(/timed out/i);
    expect(harness.calls).toHaveLength(3);
    expect(harness.delays).toEqual([1000, 4000]);
    expect(seenSignals).toHaveLength(3);
    expect(seenSignals.every((signal) => signal.aborted)).toBe(true);
  });
});
