import {
  OPENAI_COMPATIBLE_PROVIDER,
  type OpenAiProviderOptions,
  postOpenAiJson,
  resolveOpenAiTransport,
} from "./openai-http";
import type { ChatMessage, ChatProvider, ProviderIdentity } from "./types";

export const DEFAULT_CHAT_MAX_OUTPUT_TOKENS = 600;

export interface OpenAiChatProviderOptions extends OpenAiProviderOptions {
  maxOutputTokens?: number;
}

export interface OpenAiChatCompletionResult {
  text: string;
  inputTokens?: number;
  outputTokens?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

const readTokenCount = (value: unknown): number | undefined => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    return undefined;
  }
  return value;
};

const parseChatCompletionResponse = (
  payload: unknown,
  providerLabel: string,
): OpenAiChatCompletionResult => {
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.choices) ||
    payload.choices.length === 0
  ) {
    throw new Error(
      `Chat provider "${providerLabel}" returned an invalid response: missing choices`,
    );
  }

  const firstChoice = payload.choices[0];
  if (!isRecord(firstChoice) || !isRecord(firstChoice.message)) {
    throw new Error(
      `Chat provider "${providerLabel}" returned no message content`,
    );
  }

  const content = firstChoice.message.content;
  if (typeof content !== "string") {
    throw new Error(
      `Chat provider "${providerLabel}" returned no message content`,
    );
  }

  const result: OpenAiChatCompletionResult = { text: content };
  if (isRecord(payload.usage)) {
    const inputTokens = readTokenCount(payload.usage.prompt_tokens);
    const outputTokens = readTokenCount(payload.usage.completion_tokens);
    if (inputTokens !== undefined) {
      result.inputTokens = inputTokens;
    }
    if (outputTokens !== undefined) {
      result.outputTokens = outputTokens;
    }
  }

  return result;
};

export const createOpenAiCompatibleChatProvider = (
  options: OpenAiChatProviderOptions,
): ChatProvider => {
  const transport = resolveOpenAiTransport(options);
  const maxOutputTokens =
    options.maxOutputTokens ?? DEFAULT_CHAT_MAX_OUTPUT_TOKENS;
  const identity: ProviderIdentity = {
    provider: OPENAI_COMPATIBLE_PROVIDER,
    model: options.model,
  };
  const providerLabel = `${identity.provider}/${identity.model}`;

  return {
    identity,
    complete: async (input: {
      system: string;
      messages: ChatMessage[];
      signal?: AbortSignal;
    }): Promise<OpenAiChatCompletionResult> => {
      const payload = await postOpenAiJson({
        transport,
        path: "/chat/completions",
        body: {
          model: options.model,
          temperature: 0,
          max_tokens: maxOutputTokens,
          messages: [
            { role: "system", content: input.system },
            ...input.messages.map((message) => ({
              role: message.role,
              content: message.content,
            })),
          ],
        },
        signal: input.signal,
        label: `OpenAI-compatible chat request (${providerLabel})`,
      });
      return parseChatCompletionResponse(payload, providerLabel);
    },
  };
};
