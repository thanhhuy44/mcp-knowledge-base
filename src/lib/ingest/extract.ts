const SUPPORTED_EXTENSIONS = /\.(md|txt)$/i;
const SUPPORTED_MIME_TYPES = new Set([
  "",
  "text/plain",
  "text/markdown",
  "text/x-markdown",
]);

const normalizeMimeType = (mimeType: string): string => {
  const parameterIndex = mimeType.indexOf(";");
  const baseType =
    parameterIndex === -1 ? mimeType : mimeType.slice(0, parameterIndex);
  return baseType.trim().toLowerCase();
};

export const extractUpload = (
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
): string => {
  const supportedExtension = SUPPORTED_EXTENSIONS.test(fileName);
  const normalizedMimeType = normalizeMimeType(mimeType);

  if (!supportedExtension || !SUPPORTED_MIME_TYPES.has(normalizedMimeType)) {
    throw new Error("Unsupported upload file type");
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Uploaded file is not valid UTF-8 text");
  }
};
