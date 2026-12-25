import { describe, expect, it } from "vitest";

import { parseCitations } from "@/lib/ai/citations";
import type { RetrievedChunk } from "@/lib/ai/retrieval";

const makeChunk = (
  number: number,
  overrides: Partial<RetrievedChunk> = {},
): RetrievedChunk => ({
  chunkId: `chunk-${number}`,
  sourceId: `source-${number}`,
  sourceTitle: `Source ${number}`,
  sourceUrl: `https://example.com/${number}`,
  content: `Content ${number}`,
  similarity: 0.5,
  ...overrides,
});

describe("parseCitations", () => {
  it("maps valid markers in first-occurrence order and dedupes citations", () => {
    const chunks = [
      makeChunk(1),
      makeChunk(2, { sourceUrl: null, sourceTitle: "Null URL" }),
      makeChunk(3),
    ];
    const answer = "First [2] then [1] then repeat [2] and [3].";

    const result = parseCitations(answer, chunks);

    expect(result.text).toBe(answer);
    expect(result.citations).toEqual([
      {
        chunkId: "chunk-2",
        sourceId: "source-2",
        sourceTitle: "Null URL",
        sourceUrl: null,
        snippet: "Content 2",
      },
      {
        chunkId: "chunk-1",
        sourceId: "source-1",
        sourceTitle: "Source 1",
        sourceUrl: "https://example.com/1",
        snippet: "Content 1",
      },
      {
        chunkId: "chunk-3",
        sourceId: "source-3",
        sourceTitle: "Source 3",
        sourceUrl: "https://example.com/3",
        snippet: "Content 3",
      },
    ]);
  });

  it("removes invalid markers such as [0] and beyond-count indexes", () => {
    const chunks = [makeChunk(1)];
    const answer = "Use [0] here [1] and [4] there.";

    const result = parseCitations(answer, chunks);

    expect(result.text).toBe("Use here [1] and there.");
    expect(result.citations.map((citation) => citation.chunkId)).toEqual([
      "chunk-1",
    ]);
  });

  it("returns no citations and empty text for invalid-only markers", () => {
    const result = parseCitations("[0] [2] [99]", [makeChunk(1)]);

    expect(result.text).toBe("");
    expect(result.citations).toEqual([]);
  });

  it("collapses runs of literal spaces and trims while preserving newlines", () => {
    const result = parseCitations(
      "  First [9]  second\n\nThird [9]   fourth  ",
      [makeChunk(1)],
    );

    expect(result.text).toBe("First second\n\nThird fourth");
    expect(result.citations).toEqual([]);
  });

  it("truncates citation snippets to 240 characters", () => {
    const longContent = "x".repeat(300);
    const result = parseCitations("See [1].", [
      makeChunk(1, { content: longContent }),
    ]);

    expect(result.text).toBe("See [1].");
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0]?.snippet).toBe("x".repeat(240));
    expect(result.citations[0]?.snippet).toHaveLength(240);
  });

  it("keeps marker-free answers and trims outer whitespace", () => {
    const result = parseCitations("  Plain answer.  ", [makeChunk(1)]);

    expect(result.text).toBe("Plain answer.");
    expect(result.citations).toEqual([]);
  });

  it("returns no citations for an answer without markers", () => {
    const result = parseCitations("All good.", []);

    expect(result.text).toBe("All good.");
    expect(result.citations).toEqual([]);
  });
});
