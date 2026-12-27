const CITATION_MARKER_PATTERN = /\[(\d+)\]/gu;

export const extractCitationMarkers = (content: string): number[] => {
  const seen = new Set<number>();
  const markers: number[] = [];

  for (const match of content.matchAll(CITATION_MARKER_PATTERN)) {
    const raw = match[1];
    if (!raw) {
      continue;
    }

    const value = Number.parseInt(raw, 10);
    if (!Number.isInteger(value) || value < 1 || seen.has(value)) {
      continue;
    }

    seen.add(value);
    markers.push(value);
  }

  return markers;
};
