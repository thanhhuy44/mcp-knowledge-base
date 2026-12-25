import type { ChatMessage, ChatProvider, ProviderIdentity } from "./types";

interface ParsedContext {
  title: string;
  snippet: string;
}

const NO_CONTEXT_FALLBACK =
  "I couldn't find that information in the provided sources.";
const TOKEN_ESTIMATE_DIVISOR = 4;

const parseContextLines = (content: string): ParsedContext[] => {
  const contexts: ParsedContext[] = [];
  for (const match of content.matchAll(
    /^\[(\d+)\][ \t]+(.+?)[ \t]+—[ \t]+(.+)$/gm,
  )) {
    const title = match[2];
    const snippet = match[3];
    if (title !== undefined && snippet !== undefined) {
      contexts.push({ title, snippet });
    }
  }
  return contexts;
};

const findLastUserMessage = (
  messages: ChatMessage[],
): ChatMessage | undefined => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "user") {
      return message;
    }
  }
  return undefined;
};

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) {
    throw new DOMException("Chat completion aborted", "AbortError");
  }
};

const mockChatIdentity: ProviderIdentity = {
  provider: "mock",
  model: "mock-extractive-v1",
};

export const mockChatProvider: ChatProvider = {
  identity: mockChatIdentity,
  complete: async (input: {
    system: string;
    messages: ChatMessage[];
    signal?: AbortSignal;
  }): Promise<{
    text: string;
    inputTokens?: number;
    outputTokens?: number;
  }> => {
    throwIfAborted(input.signal);

    const lastUserMessage = findLastUserMessage(input.messages);
    const userContexts = lastUserMessage
      ? parseContextLines(lastUserMessage.content)
      : [];
    const contexts = (
      userContexts.length > 0 ? userContexts : parseContextLines(input.system)
    ).slice(0, 3);

    const text =
      contexts.length === 0
        ? NO_CONTEXT_FALLBACK
        : `Based on the sources: ${contexts
            .map((context, index) => `[${index + 1}] ${context.snippet}`)
            .join(" ")}`;

    const inputCharacters =
      input.system.length +
      input.messages.reduce(
        (total, message) => total + message.content.length,
        0,
      );

    return {
      text,
      inputTokens: Math.ceil(inputCharacters / TOKEN_ESTIMATE_DIVISOR),
      outputTokens: Math.ceil(text.length / TOKEN_ESTIMATE_DIVISOR),
    };
  },
};
