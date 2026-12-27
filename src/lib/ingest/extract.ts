import { convert, type HtmlToTextOptions } from "html-to-text";
import { extractText, getDocumentProxy } from "unpdf";

const TEXT_EXTENSIONS = /\.(md|txt)$/iu;
const PDF_EXTENSION = /\.pdf$/iu;
const TEXT_MIME_TYPES = new Set([
  "",
  "text/plain",
  "text/markdown",
  "text/x-markdown",
]);
const PDF_MIME_TYPES = new Set(["", "application/pdf"]);

const HTML_TEXT_OPTIONS: HtmlToTextOptions = {
  wordwrap: false,
  preserveNewlines: false,
  selectors: [
    { selector: "head", format: "skip" },
    { selector: "title", format: "skip" },
    { selector: "script", format: "skip" },
    { selector: "style", format: "skip" },
    { selector: "noscript", format: "skip" },
    { selector: "a", options: { ignoreHref: true } },
    { selector: "h1", options: { uppercase: false } },
    { selector: "h2", options: { uppercase: false } },
    { selector: "h3", options: { uppercase: false } },
    { selector: "h4", options: { uppercase: false } },
    { selector: "h5", options: { uppercase: false } },
    { selector: "h6", options: { uppercase: false } },
  ],
};

const TITLE_PATTERN = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/iu;
const HEAD_PATTERN = /<head\b[^>]*>[\s\S]*?<\/head\s*>/giu;
const TITLE_TAG_PATTERN = /<title\b[^>]*>[\s\S]*?<\/title\s*>/giu;
const SCRIPT_PATTERN = /<script\b[^>]*>[\s\S]*?<\/script\s*>/giu;
const STYLE_PATTERN = /<style\b[^>]*>[\s\S]*?<\/style\s*>/giu;
const NOSCRIPT_PATTERN = /<noscript\b[^>]*>[\s\S]*?<\/noscript\s*>/giu;

const normalizeMimeType = (mimeType: string): string => {
  const parameterIndex = mimeType.indexOf(";");
  const baseType =
    parameterIndex === -1 ? mimeType : mimeType.slice(0, parameterIndex);
  return baseType.trim().toLowerCase();
};

const collapseWhitespace = (value: string): string => {
  return value.replace(/\s+/gu, " ").trim();
};

const decodeHtmlFragment = (fragment: string): string => {
  const converted = convert(`<body>${fragment}</body>`, HTML_TEXT_OPTIONS);
  return collapseWhitespace(converted);
};

const extractTitle = (html: string): string | null => {
  const match = TITLE_PATTERN.exec(html);
  if (!match) {
    return null;
  }
  const rawTitle = match[1] ?? "";
  const title = decodeHtmlFragment(rawTitle);
  return title.length > 0 ? title : null;
};

const stripNonContentBlocks = (html: string): string => {
  return html
    .replace(HEAD_PATTERN, " ")
    .replace(TITLE_TAG_PATTERN, " ")
    .replace(SCRIPT_PATTERN, " ")
    .replace(STYLE_PATTERN, " ")
    .replace(NOSCRIPT_PATTERN, " ");
};

export const extractHtml = (
  html: string,
): { title: string | null; text: string } => {
  const title = extractTitle(html);
  if (html.trim().length === 0) {
    return { title: null, text: "" };
  }

  const bodyHtml = stripNonContentBlocks(html);
  if (bodyHtml.trim().length === 0) {
    return { title, text: "" };
  }

  const converted = convert(bodyHtml, HTML_TEXT_OPTIONS);
  return { title, text: collapseWhitespace(converted) };
};

const extractPdfText = async (bytes: Uint8Array): Promise<string> => {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(bytes);
  } catch {
    throw new Error("Failed to extract text from PDF");
  }

  try {
    const { text } = await extractText(pdf, { mergePages: true });
    if (text.replace(/\s+/gu, "").length === 0) {
      throw new Error("PDF has no extractable text");
    }
    return text;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "PDF has no extractable text"
    ) {
      throw error;
    }
    throw new Error("Failed to extract text from PDF");
  } finally {
    try {
      await pdf.loadingTask.destroy();
    } catch {
      // Best effort cleanup of the PDF.js loading task.
    }
  }
};

export type UploadKind = "pdf" | "text";

export const classifyUpload = (
  fileName: string,
  mimeType: string,
): UploadKind => {
  const normalizedMimeType = normalizeMimeType(mimeType);
  const isPdf = PDF_EXTENSION.test(fileName);
  const isText = TEXT_EXTENSIONS.test(fileName);

  if (!isPdf && !isText) {
    throw new Error("Unsupported upload file type");
  }

  if (isPdf && !PDF_MIME_TYPES.has(normalizedMimeType)) {
    throw new Error("Unsupported upload file type");
  }
  if (isText && !TEXT_MIME_TYPES.has(normalizedMimeType)) {
    throw new Error("Unsupported upload file type");
  }

  return isPdf ? "pdf" : "text";
};

export const extractUpload = async (
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
): Promise<string> => {
  const kind = classifyUpload(fileName, mimeType);

  if (kind === "pdf") {
    return extractPdfText(bytes);
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Uploaded file is not valid UTF-8 text");
  }
};
