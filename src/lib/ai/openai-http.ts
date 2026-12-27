export const OPENAI_COMPATIBLE_PROVIDER = "openai-compatible";

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type SleepFn = (ms: number) => Promise<void>;

export const OPENAI_REQUEST_TIMEOUT_MS = 30_000;
export const OPENAI_RETRY_DELAYS_MS = [1000, 4000] as const;

export interface OpenAiProviderOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  fetchImpl?: FetchLike;
  sleep?: SleepFn;
  timeoutMs?: number;
}

export interface OpenAiTransportConfig {
  baseUrl: string;
  apiKey: string;
  fetchImpl: FetchLike;
  sleep: SleepFn;
  timeoutMs: number;
}

export interface OpenAiJsonRequest {
  transport: OpenAiTransportConfig;
  path: string;
  body: unknown;
  signal?: AbortSignal;
  label: string;
}

const defaultFetch: FetchLike = (input, init) => {
  return fetch(input, init);
};

const defaultSleep: SleepFn = (ms) => {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
};

export const resolveOpenAiTransport = (
  options: OpenAiProviderOptions,
): OpenAiTransportConfig => {
  return {
    baseUrl: options.baseUrl.replace(/\/+$/u, ""),
    apiKey: options.apiKey,
    fetchImpl: options.fetchImpl ?? defaultFetch,
    sleep: options.sleep ?? defaultSleep,
    timeoutMs: options.timeoutMs ?? OPENAI_REQUEST_TIMEOUT_MS,
  };
};

const createAbortError = (): DOMException => {
  return new DOMException("Request aborted", "AbortError");
};

const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};

const cancelBody = async (
  body: ReadableStream<Uint8Array> | null,
): Promise<void> => {
  if (!body) {
    return;
  }
  try {
    await body.cancel();
  } catch {
    // Best effort cleanup.
  }
};

export const postOpenAiJson = async (
  input: OpenAiJsonRequest,
): Promise<unknown> => {
  const { transport, signal: externalSignal } = input;
  const url = `${transport.baseUrl}${input.path}`;
  const requestInit: Omit<RequestInit, "signal" | "body"> = {
    method: "POST",
    headers: {
      Authorization: `Bearer ${transport.apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
  };
  const serializedBody = JSON.stringify(input.body);
  const maxAttempts = OPENAI_RETRY_DELAYS_MS.length + 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (externalSignal?.aborted) {
      throw createAbortError();
    }

    const attemptController = new AbortController();
    let didTimeout = false;
    const timeoutId = setTimeout(() => {
      didTimeout = true;
      attemptController.abort();
    }, transport.timeoutMs);
    const onExternalAbort = (): void => {
      attemptController.abort();
    };
    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

    let response: Response;
    try {
      response = await transport.fetchImpl(url, {
        ...requestInit,
        body: serializedBody,
        signal: attemptController.signal,
      });
    } catch (error) {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", onExternalAbort);
      if (externalSignal?.aborted) {
        throw createAbortError();
      }
      const lastError = didTimeout
        ? new Error(`${input.label} timed out after ${transport.timeoutMs}ms`)
        : error;
      if (attempt < OPENAI_RETRY_DELAYS_MS.length) {
        await transport.sleep(OPENAI_RETRY_DELAYS_MS[attempt] ?? 0);
        continue;
      }
      throw new Error(
        `${input.label} failed after ${maxAttempts} attempts: ${getErrorMessage(lastError)}`,
      );
    }

    try {
      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        if (retryable && attempt < OPENAI_RETRY_DELAYS_MS.length) {
          await cancelBody(response.body);
          await transport.sleep(OPENAI_RETRY_DELAYS_MS[attempt] ?? 0);
          continue;
        }
        await cancelBody(response.body);
        throw new Error(`${input.label} failed with HTTP ${response.status}`);
      }

      let text: string;
      try {
        text = await response.text();
      } catch (error) {
        if (externalSignal?.aborted) {
          throw createAbortError();
        }
        const lastError = didTimeout
          ? new Error(`${input.label} timed out after ${transport.timeoutMs}ms`)
          : error;
        if (attempt < OPENAI_RETRY_DELAYS_MS.length) {
          await transport.sleep(OPENAI_RETRY_DELAYS_MS[attempt] ?? 0);
          continue;
        }
        throw new Error(
          `${input.label} failed after ${maxAttempts} attempts: ${getErrorMessage(lastError)}`,
        );
      }

      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new Error(`${input.label} returned invalid JSON`);
      }
    } finally {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    }
  }

  throw new Error(`${input.label} failed after ${maxAttempts} attempts`);
};
