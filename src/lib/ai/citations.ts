import type { RetrievedChunk } from "./retrieval";

const MARKER_PATTERN = /\[(\d+)\]/g;
const REPEATED_SPACES_PATTERN = / {2,}/g;
const SNIPPET_MAX_LENGTH = 240;

export type Citation = {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  sourceUrl: string | null;
  snippet: string;
};

export const parseCitations = (
  answer: string,
  retrievedChunks: RetrievedChunk[],
): { text: string; citations: Citation[] } => {
  const citations: Citation[] = [];
  const seenChunkIds = new Set<string>();

  const text = answer
    .replace(MARKER_PATTERN, (marker: string, digits: string): string => {
      const markerIndex = Number.parseInt(digits, 10);
      const chunk =
        markerIndex >= 1 && markerIndex <= retrievedChunks.length
          ? retrievedChunks[markerIndex - 1]
          : undefined;

      if (!chunk) {
        return "";
      }

      if (!seenChunkIds.has(chunk.chunkId)) {
        seenChunkIds.add(chunk.chunkId);
        citations.push({
          chunkId: chunk.chunkId,
          sourceId: chunk.sourceId,
          sourceTitle: chunk.sourceTitle,
          sourceUrl: chunk.sourceUrl,
          snippet: chunk.content.slice(0, SNIPPET_MAX_LENGTH),
        });
      }

      return marker;
    })
    .replace(REPEATED_SPACES_PATTERN, " ")
    .trim();

  return { text, citations };
};
