import { describe, expect, it } from "vitest";

import { chunkText, normalizeText } from "../chunk";

const isHighSurrogate = (code: number): boolean =>
  code >= 0xd800 && code <= 0xdbff;

const isLowSurrogate = (code: number): boolean =>
  code >= 0xdc00 && code <= 0xdfff;

const isWellFormedText = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (isHighSurrogate(code)) {
      if (!isLowSurrogate(value.charCodeAt(index + 1))) {
        return false;
      }
      index += 1;
    } else if (isLowSurrogate(code)) {
      return false;
    }
  }
  return true;
};

describe("normalizeText", () => {
  it("applies NFKC Unicode normalization", () => {
    expect(normalizeText("ＡＢＣ ﬁle")).toBe("ABC file");
  });

  it("converts CRLF and CR line endings to LF", () => {
    expect(normalizeText("first\r\nsecond\rthird")).toBe(
      "first\nsecond\nthird",
    );
  });

  it("collapses three or more newlines to one blank line", () => {
    expect(normalizeText("a\n\n\n\nb\n\n\nc\n\nd")).toBe("a\n\nb\n\nc\n\nd");
  });

  it("preserves leading and trailing whitespace without trimming", () => {
    expect(normalizeText("  padded \n\n\n")).toBe("  padded \n\n");
  });

  it("is idempotent", () => {
    const input = "  Ａ\r\n\r\n\r\nﬁnal\ttext  ";
    const once = normalizeText(input);
    expect(normalizeText(once)).toBe(once);
  });
});

describe("chunkText", () => {
  it("throws the exact error for empty and too-short text", () => {
    expect(() => chunkText("")).toThrow("Source has no extractable text");
    expect(() => chunkText(" \n\t  \n\n ")).toThrow(
      "Source has no extractable text",
    );
    expect(() => chunkText("a".repeat(19))).toThrow(
      "Source has no extractable text",
    );
    expect(() =>
      chunkText(`${"a".repeat(10)}${" ".repeat(100)}${"b".repeat(9)}`),
    ).toThrow("Source has no extractable text");
  });

  it("counts non-whitespace characters by Unicode code points", () => {
    expect(() => chunkText("🚀".repeat(10))).toThrow(
      "Source has no extractable text",
    );
    expect(() => chunkText(`${"🚀".repeat(9)} ${"🚀".repeat(10)}`)).toThrow(
      "Source has no extractable text",
    );

    const chunks = chunkText("🚀".repeat(20));
    expect(chunks).toEqual([
      {
        ordinal: 0,
        content: "🚀".repeat(20),
        charCount: 40,
      },
    ]);
  });

  it("keeps astral characters well-formed when splitting oversized blocks", () => {
    const text = `a${"🚀".repeat(2000)}`;
    const chunks = chunkText(text);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.length).toBeLessThan(20);
    expect(chunks.map((chunk) => chunk.ordinal)).toEqual(
      chunks.map((_, index) => index),
    );
    for (const [index, chunk] of chunks.entries()) {
      expect(isWellFormedText(chunk.content)).toBe(true);
      expect(chunk.content.length).toBeGreaterThan(0);
      expect(chunk.content.length).toBeLessThanOrEqual(1200);
      expect(chunk.charCount).toBe(chunk.content.length);
      if (index > 0) {
        expect(
          chunk.content.startsWith(chunks[index - 1].content.slice(-200)),
        ).toBe(true);
      }
    }
  });

  it("keeps overlap well-formed when the 200-unit suffix begins inside a surrogate pair", () => {
    const text = `${"🚀".repeat(100)}x\n\n${"B".repeat(1100)}`;
    const chunks = chunkText(text);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(isWellFormedText(chunk.content)).toBe(true);
      expect(chunk.content.length).toBeLessThanOrEqual(1200);
      expect(chunk.charCount).toBe(chunk.content.length);
    }
    expect(chunks[1].content.startsWith("🚀")).toBe(true);
  });

  it("accepts exactly twenty non-whitespace characters", () => {
    const chunks = chunkText("12345678901234567890");
    expect(chunks).toEqual([
      { ordinal: 0, content: "12345678901234567890", charCount: 20 },
    ]);
  });

  it("returns a single trimmed chunk for one short block", () => {
    const chunks = chunkText(
      "  Acme Cloud refunds are available within 30 days of purchase.  ",
    );
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toEqual({
      ordinal: 0,
      content: "Acme Cloud refunds are available within 30 days of purchase.",
      charCount: chunks[0].content.length,
    });
  });

  it("accumulates multiple blocks into one chunk separated by a blank line", () => {
    const chunks = chunkText(
      "  First block explains the refund window.  \n\n  Second block explains how to request a refund.  ",
    );
    expect(chunks).toEqual([
      {
        ordinal: 0,
        content:
          "First block explains the refund window.\n\nSecond block explains how to request a refund.",
        charCount:
          "First block explains the refund window.\n\nSecond block explains how to request a refund."
            .length,
      },
    ]);
  });

  it("normalizes raw input defensively before chunking", () => {
    const raw = "ＡＢＣ\r\n\r\n\r\nDefghi jklmnopqrstuvwxyz.";
    expect(chunkText(raw)).toEqual(chunkText(normalizeText(raw)));
    expect(chunkText(raw)[0].content).toBe("ABC\n\nDefghi jklmnopqrstuvwxyz.");
  });

  it("prepends the previous chunk's last up-to-200 chars as overlap", () => {
    const firstBlock = "A".repeat(300);
    const secondBlock = "B".repeat(1000);
    const chunks = chunkText(`${firstBlock}\n\n${secondBlock}`);

    expect(chunks).toHaveLength(2);
    expect(chunks[0].content).toBe(firstBlock);
    expect(chunks[1].content).toBe(`${"A".repeat(200)}${secondBlock}`);
    expect(chunks[1].content.length).toBe(1200);
    expect(chunks[1].content.length).toBeLessThanOrEqual(1200);
    expect(chunks.map((chunk) => chunk.ordinal)).toEqual([0, 1]);
    for (const chunk of chunks) {
      expect(chunk.charCount).toBe(chunk.content.length);
      expect(chunk.content.length).toBeLessThanOrEqual(1200);
    }
  });

  it("overlaps with the whole previous chunk when it is shorter than 200 chars", () => {
    const firstBlock = "A".repeat(30);
    const secondBlock = "B".repeat(1170);
    const chunks = chunkText(`${firstBlock}\n\n${secondBlock}`);

    expect(chunks).toHaveLength(2);
    expect(chunks[1].content.startsWith(firstBlock)).toBe(true);
    expect(chunks[1].content).toBe(`${firstBlock}${secondBlock}`);
    expect(chunks[1].content.length).toBe(1200);
  });

  it("splits oversized blocks on newline boundaries before hard slices", () => {
    const lines = Array.from(
      { length: 20 },
      (_, index) => `Section ${index} ${"a".repeat(100)}`,
    );
    const block = lines.join("\n");
    const chunks = chunkText(block);

    expect(chunks.length).toBeGreaterThan(1);
    const first = chunks[0];
    expect(first.content.length).toBeLessThanOrEqual(1200);
    expect(lines).toContain(first.content.split("\n").at(-1) ?? "");
    expect(first.content.endsWith("a")).toBe(true);
    expect(chunks.map((chunk) => chunk.ordinal)).toEqual(
      chunks.map((_, index) => index),
    );
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(1200);
      expect(chunk.content.length).toBeGreaterThan(0);
      expect(chunk.charCount).toBe(chunk.content.length);
    }
  });

  it("splits oversized blocks on sentence boundaries before hard slices", () => {
    const sentences = Array.from(
      { length: 30 },
      (_, index) => `Sentence ${index} ${"b".repeat(70)}.`,
    );
    const block = sentences.join(" ");
    const chunks = chunkText(block);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].content.length).toBeLessThanOrEqual(1200);
    expect(chunks[0].content.endsWith(".")).toBe(true);
    expect(chunks[0].content.length).toBeGreaterThan(1000);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(1200);
      expect(chunk.charCount).toBe(chunk.content.length);
    }
  });

  it("makes forward progress on a 5000-character block with hard slices", () => {
    const chunks = chunkText("x".repeat(5000));

    expect(chunks).toHaveLength(5);
    expect(chunks.map((chunk) => chunk.ordinal)).toEqual([0, 1, 2, 3, 4]);
    expect(chunks[0].content.length).toBe(1200);
    expect(chunks[1].content.length).toBe(1200);
    expect(chunks[2].content.length).toBe(1200);
    expect(chunks[3].content.length).toBe(1200);
    expect(chunks[4].content.length).toBe(1000);
    expect(chunks[1].content.startsWith(chunks[0].content.slice(-200))).toBe(
      true,
    );
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(1200);
      expect(chunk.charCount).toBe(chunk.content.length);
    }
  });

  it("is deterministic and returns independent equal results", () => {
    const text = `${"Alpha sentence. ".repeat(80)}\n\n${"C".repeat(2500)}`;
    const first = chunkText(text);
    const second = chunkText(text);

    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThan(1);
    expect(first).not.toBe(second);
  });

  it("never emits empty chunks or exceeds 1200 chars with mixed blocks", () => {
    const text = [
      "  ",
      "Short intro block with citations.",
      "",
      "D".repeat(2400),
      "Tail block with a final note.",
      "  ",
    ].join("\n\n\n");
    const chunks = chunkText(text);

    expect(chunks.length).toBeGreaterThan(1);
    for (const [index, chunk] of chunks.entries()) {
      expect(chunk.ordinal).toBe(index);
      expect(chunk.content.length).toBeGreaterThan(0);
      expect(chunk.content).toBe(chunk.content.trim());
      expect(chunk.content.length).toBeLessThanOrEqual(1200);
      expect(chunk.charCount).toBe(chunk.content.length);
    }
  });
});
