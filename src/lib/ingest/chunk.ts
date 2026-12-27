const MAX_CHUNK_CHARS = 1200;
const OVERLAP_CHARS = 200;
const MIN_NON_WHITESPACE_CHARS = 20;
const BLANK_LINE = /\n[ \t]*\n/;
const SENTENCE_END = /[.!?]/;

const isHighSurrogate = (code: number): boolean =>
  code >= 0xd800 && code <= 0xdbff;

const isLowSurrogate = (code: number): boolean =>
  code >= 0xdc00 && code <= 0xdfff;

const backOffSplitSurrogate = (text: string, cut: number): number => {
  if (
    cut > 1 &&
    isHighSurrogate(text.charCodeAt(cut - 1)) &&
    isLowSurrogate(text.charCodeAt(cut))
  ) {
    return cut - 1;
  }
  return cut;
};

const getOverlap = (content: string): string => {
  if (content.length <= OVERLAP_CHARS) {
    return content;
  }
  const start = content.length - OVERLAP_CHARS;
  if (
    isLowSurrogate(content.charCodeAt(start)) &&
    isHighSurrogate(content.charCodeAt(start - 1))
  ) {
    return content.slice(start + 1);
  }
  return content.slice(start);
};

export type TextChunk = {
  ordinal: number;
  content: string;
  charCount: number;
};

export const normalizeText = (rawText: string): string => {
  return rawText
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
};

const findPreferredCut = (text: string, maxLength: number): number => {
  const newlineIndex = text.lastIndexOf("\n", maxLength - 1);
  let cut = newlineIndex > 0 ? newlineIndex : 0;

  for (let index = 0; index < Math.min(maxLength, text.length); index += 1) {
    const char = text[index];
    if (char === undefined || !SENTENCE_END.test(char)) {
      continue;
    }
    const next = text[index + 1];
    if (next !== undefined && /\s/.test(next) && index + 1 > cut) {
      cut = index + 1;
    }
  }

  return cut > 0
    ? backOffSplitSurrogate(text, cut)
    : backOffSplitSurrogate(text, maxLength);
};

export const chunkText = (input: string): TextChunk[] => {
  const normalized = normalizeText(input);
  const nonWhitespaceCharacters = [...normalized.replace(/\s/g, "")].length;
  if (nonWhitespaceCharacters < MIN_NON_WHITESPACE_CHARS) {
    throw new Error("Source has no extractable text");
  }

  const blocks = normalized
    .split(BLANK_LINE)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  const contents: string[] = [];
  let payload = "";

  const payloadBudget = (): number => {
    if (contents.length === 0) {
      return MAX_CHUNK_CHARS;
    }
    const overlap = getOverlap(contents[contents.length - 1]);
    return MAX_CHUNK_CHARS - overlap.length;
  };

  const flush = (): void => {
    const trimmedPayload = payload.trim();
    payload = "";
    if (trimmedPayload.length === 0) {
      return;
    }
    const previous = contents[contents.length - 1];
    const overlap = previous === undefined ? "" : getOverlap(previous);
    const content = `${overlap}${trimmedPayload}`.trim();
    if (content.length > 0) {
      contents.push(content);
    }
  };

  for (const block of blocks) {
    const separator = payload.length > 0 ? "\n\n" : "";
    if (payload.length + separator.length + block.length <= payloadBudget()) {
      payload = `${payload}${separator}${block}`;
      continue;
    }

    if (payload.length > 0) {
      flush();
    }

    let remaining = block;
    while (remaining.length > payloadBudget()) {
      const budget = payloadBudget();
      const cut = findPreferredCut(remaining, budget);
      const fragment = remaining.slice(0, cut).trim();
      remaining = remaining.slice(cut).trimStart();
      if (fragment.length === 0) {
        payload = remaining.slice(0, budget);
        remaining = remaining.slice(budget);
      } else {
        payload = fragment;
      }
      flush();
    }

    if (remaining.length > 0) {
      payload = remaining;
    }
  }

  flush();

  return contents.map((content, index) => ({
    ordinal: index,
    content,
    charCount: content.length,
  }));
};
