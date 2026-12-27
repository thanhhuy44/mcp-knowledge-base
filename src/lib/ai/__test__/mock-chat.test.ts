import { describe, expect, it } from "vitest";

import { parseCitations } from "@/lib/ai/citations";
import { mockChatProvider } from "@/lib/ai/mock-chat";
import type { ChatMessage } from "@/lib/ai/types";

const NO_CONTEXT_FALLBACK =
  "I couldn't find that information in the provided sources.";

const contextMessage = (question: string, contextLines: string[]): string => {
  return `${question}\n\nContext:\n${contextLines.join("\n")}`;
};

describe("mockChatProvider", () => {
  it("exposes the deterministic mock identity", () => {
    expect(mockChatProvider.identity).toEqual({
      provider: "mock",
      model: "mock-extractive-v1",
    });
  });

  it("uses the first three context entries with sequential markers in message order", async () => {
    const messages: ChatMessage[] = [
      {
        role: "user",
        content: contextMessage("What is the refund window?", [
          "[8] Refund Policy — Customers have 30 days to request a refund.",
          "[3] Plans & Pricing — The Pro plan costs $29 per month.",
          "[9] Support Hours — Support is available 24/7.",
          "[4] Data Retention — Logs are kept for 90 days.",
        ]),
      },
    ];

    const result = await mockChatProvider.complete({
      system: "You answer from context.",
      messages,
    });

    expect(result.text).toBe(
      "Based on the sources: [1] Customers have 30 days to request a refund. [2] The Pro plan costs $29 per month. [3] Support is available 24/7.",
    );
  });

  it("ignores history and system content when producing the answer", async () => {
    const lastUserContent = contextMessage("What is the refund window?", [
      "[1] Refund Policy — Customers have 30 days to request a refund.",
    ]);

    const withHistory = await mockChatProvider.complete({
      system: "First system prompt with [1] History — ignored snippet",
      messages: [
        {
          role: "user",
          content: contextMessage("Earlier question", [
            "[1] Old — old snippet",
          ]),
        },
        {
          role: "assistant",
          content: "Old answer based on [1] old snippet",
        },
        { role: "user", content: lastUserContent },
      ],
    });

    const withoutHistory = await mockChatProvider.complete({
      system: "Completely different system prompt",
      messages: [{ role: "user", content: lastUserContent }],
    });

    expect(withHistory.text).toBe(withoutHistory.text);
    expect(withHistory.text).toBe(
      "Based on the sources: [1] Customers have 30 days to request a refund.",
    );
  });

  it("uses only the last user message for contexts", async () => {
    const result = await mockChatProvider.complete({
      system: "System",
      messages: [
        {
          role: "user",
          content: contextMessage("Earlier", [
            "[1] Handbook — Earlier context snippet.",
          ]),
        },
        { role: "assistant", content: "Earlier answer [1]" },
        { role: "user", content: "Just a plain follow-up question" },
      ],
    });

    expect(result.text).toBe(NO_CONTEXT_FALLBACK);
  });

  it("falls back to context lines in the system prompt when the last user message has none", async () => {
    const result = await mockChatProvider.complete({
      system: [
        "You answer only from the provided context.",
        "",
        "[1] Refund Policy — Customers have 30 days to request a refund.",
        "[2] Plans & Pricing — The Pro plan costs $29 per month.",
        "[3] Support Hours — Support is available 24/7.",
        "[4] Data Retention — Logs are kept for 90 days.",
      ].join("\n"),
      messages: [
        {
          role: "user",
          content: "How long do customers have to request a refund?",
        },
      ],
    });

    expect(result.text).toBe(
      "Based on the sources: [1] Customers have 30 days to request a refund. [2] The Pro plan costs $29 per month. [3] Support is available 24/7.",
    );
  });

  it("prefers system context over earlier user message context when the last user message has none", async () => {
    const result = await mockChatProvider.complete({
      system:
        "System instructions.\n\n[1] System Handbook — System context snippet.",
      messages: [
        {
          role: "user",
          content: contextMessage("Earlier question", [
            "[1] Old Handbook — Old user context snippet.",
          ]),
        },
        { role: "assistant", content: "Earlier answer [1]" },
        { role: "user", content: "Plain follow-up question" },
      ],
    });

    expect(result.text).toBe(
      "Based on the sources: [1] System context snippet.",
    );
  });

  it("returns the deterministic fallback without markers when no context matches", async () => {
    const result = await mockChatProvider.complete({
      system: "System",
      messages: [{ role: "user", content: "No context block here." }],
    });

    expect(result.text).toBe(NO_CONTEXT_FALLBACK);
    expect(result.text).not.toMatch(/\[\d+\]/);
  });

  it("requires the em dash context line format", async () => {
    const result = await mockChatProvider.complete({
      system: "System",
      messages: [
        {
          role: "user",
          content: contextMessage("Question", [
            "[1] Handbook - hyphen is not the context separator",
          ]),
        },
      ],
    });

    expect(result.text).toBe(NO_CONTEXT_FALLBACK);
  });

  it("does not match context entries split across newlines", async () => {
    const result = await mockChatProvider.complete({
      system: "System",
      messages: [
        {
          role: "user",
          content: contextMessage("Question", [
            "[1] Handbook\n— Refund snippet.",
          ]),
        },
      ],
    });

    expect(result.text).toBe(NO_CONTEXT_FALLBACK);
  });

  it("returns the fallback when there is no user message", async () => {
    const result = await mockChatProvider.complete({
      system: "System",
      messages: [{ role: "assistant", content: "Only assistant history" }],
    });

    expect(result.text).toBe(NO_CONTEXT_FALLBACK);
  });

  it("produces markers that map through parseCitations to the cited chunks", async () => {
    const messages: ChatMessage[] = [
      {
        role: "user",
        content: contextMessage("Question", [
          "[1] Refund Policy — Refund snippet one.",
          "[2] Plans & Pricing — Pricing snippet two.",
          "[3] Support Hours — Support snippet three.",
          "[4] Data Retention — Retention snippet four.",
        ]),
      },
    ];
    const result = await mockChatProvider.complete({
      system: "System",
      messages,
    });
    const retrievedChunks = [
      {
        chunkId: "chunk-1",
        sourceId: "source-1",
        sourceTitle: "Refund Policy",
        sourceUrl: "https://example.com/refund",
        content: "Refund snippet one.",
        similarity: 0.9,
      },
      {
        chunkId: "chunk-2",
        sourceId: "source-2",
        sourceTitle: "Plans & Pricing",
        sourceUrl: null,
        content: "Pricing snippet two.",
        similarity: 0.8,
      },
      {
        chunkId: "chunk-3",
        sourceId: "source-3",
        sourceTitle: "Support Hours",
        sourceUrl: null,
        content: "Support snippet three.",
        similarity: 0.7,
      },
      {
        chunkId: "chunk-4",
        sourceId: "source-4",
        sourceTitle: "Data Retention",
        sourceUrl: null,
        content: "Retention snippet four.",
        similarity: 0.6,
      },
    ];

    const parsed = parseCitations(result.text, retrievedChunks);

    expect(parsed.text).toBe(result.text);
    expect(parsed.citations.map((citation) => citation.chunkId)).toEqual([
      "chunk-1",
      "chunk-2",
      "chunk-3",
    ]);
  });

  it("estimates input and output tokens with ceil(characters / 4)", async () => {
    const system = "System prompt for token estimation";
    const messages: ChatMessage[] = [
      { role: "assistant", content: "Earlier assistant answer" },
      {
        role: "user",
        content: contextMessage("Question", [
          "[1] Refund Policy — Customers have 30 days.",
        ]),
      },
    ];

    const result = await mockChatProvider.complete({ system, messages });
    const inputCharacters =
      system.length +
      messages.reduce((total, message) => total + message.content.length, 0);

    expect(result.inputTokens).toBe(Math.ceil(inputCharacters / 4));
    expect(result.outputTokens).toBe(Math.ceil(result.text.length / 4));
  });
});
