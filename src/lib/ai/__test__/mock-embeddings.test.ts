import { describe, expect, it } from "vitest";

import { mockEmbeddingProvider } from "@/lib/ai/mock-embeddings";

const FNV_OFFSET_BASIS = 2166136261;
const FNV_PRIME = 16777619;
const DIMENSIONS = 1536;

const fnv1a32 = (value: string): number => {
  const bytes = new TextEncoder().encode(value);
  let hash = FNV_OFFSET_BASIS;
  for (const byte of bytes) {
    hash = Math.imul(hash ^ byte, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
};

const embedOne = async (text: string): Promise<number[]> => {
  const vectors = await mockEmbeddingProvider.embed([text]);
  const vector = vectors[0];
  if (!vector) {
    throw new Error("Expected an embedding vector");
  }
  return vector;
};

const cosineSimilarity = (a: number[], b: number[]): number => {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const valueA = a[index] ?? 0;
    const valueB = b[index] ?? 0;
    dot += valueA * valueB;
    normA += valueA * valueA;
    normB += valueB * valueB;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
};

describe("mockEmbeddingProvider", () => {
  it("exposes the deterministic mock identity", () => {
    expect(mockEmbeddingProvider.identity).toEqual({
      provider: "mock",
      model: "mock-hash-v1",
    });
  });

  it("returns one 1536-dimensional finite vector per input in order", async () => {
    const vectors = await mockEmbeddingProvider.embed([
      "refund policy",
      "quantum banana",
    ]);

    expect(vectors).toHaveLength(2);
    for (const vector of vectors) {
      expect(vector).toHaveLength(DIMENSIONS);
      expect(
        vector.every(
          (value) => typeof value === "number" && Number.isFinite(value),
        ),
      ).toBe(true);
    }

    const firstAgain = await embedOne("refund policy");
    const secondAgain = await embedOne("quantum banana");
    expect(vectors[0]).toEqual(firstAgain);
    expect(vectors[1]).toEqual(secondAgain);
    expect(vectors[0]).not.toEqual(vectors[1]);
  });

  it("returns an empty array for an empty input list", async () => {
    await expect(mockEmbeddingProvider.embed([])).resolves.toEqual([]);
  });

  it("normalizes non-empty embeddings to unit length", async () => {
    const vectors = await mockEmbeddingProvider.embed([
      "refund policy",
      "refund refund policy policy policy",
      "Café Привет 123",
    ]);

    for (const vector of vectors) {
      const norm = Math.sqrt(
        vector.reduce((sum, value) => sum + value * value, 0),
      );
      expect(norm).toBeCloseTo(1, 10);
    }
  });

  it("hashes a single token with FNV-1a over UTF-8 bytes", async () => {
    const vector = await embedOne("refund");
    const expectedIndex = fnv1a32("refund") % DIMENSIONS;

    expect(vector[expectedIndex]).toBeCloseTo(1, 12);
    expect(vector.filter((value) => value !== 0)).toHaveLength(1);
  });

  it("is deterministic across repeated calls", async () => {
    const text = "Refund requests are accepted within 30 days.";
    const first = await embedOne(text);
    const second = await embedOne(text);

    expect(second).toEqual(first);
  });

  it("counts repeated token frequency", async () => {
    const once = await embedOne("refund");
    const repeated = await embedOne("refund refund");

    expect(repeated).not.toEqual(once);
    const norm = Math.sqrt(
      repeated.reduce((sum, value) => sum + value * value, 0),
    );
    expect(norm).toBeCloseTo(1, 10);
  });

  it("gives shared-word text higher similarity than unrelated text", async () => {
    const query = await embedOne("refund policy within thirty days");
    const related = await embedOne("refund policy request");
    const unrelated = await embedOne("quantum banana unicorn galaxy");

    expect(cosineSimilarity(query, related)).toBeGreaterThan(
      cosineSimilarity(query, unrelated),
    );
  });

  it("returns a unit vector with index 0 set for empty or punctuation-only text", async () => {
    const expected = Array.from({ length: DIMENSIONS }, (_, index) =>
      index === 0 ? 1 : 0,
    );

    for (const text of ["", "   \n\t  ", "!!! ... --- ???"]) {
      expect(await embedOne(text)).toEqual(expected);
    }
  });

  it("tokenizes Unicode letters and numbers after NFKC and lowercase", async () => {
    const composed = await embedOne("Café");
    const decomposed = await embedOne("Cafe\u0301");
    const fullwidth = await embedOne("ＲＥＦＵＮＤ");
    const ascii = await embedOne("refund");
    const cyrillicUpper = await embedOne("Привет мир 42");
    const cyrillicLower = await embedOne("привет мир 42");

    expect(composed).toEqual(decomposed);
    expect(fullwidth).toEqual(ascii);
    expect(cyrillicUpper).toEqual(cyrillicLower);
  });
});
