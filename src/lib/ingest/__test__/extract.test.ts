import { describe, expect, it } from "vitest";

import { extractUpload } from "../extract";

const encodeUtf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("extractUpload", () => {
  it("decodes Markdown UTF-8 bytes, including Vietnamese text", () => {
    const text = "# Trả lời trong 30 ngày\n\nQuyền lợi ™ được bảo đảm.";
    expect(extractUpload(encodeUtf8(text), "refund.md", "text/markdown")).toBe(
      text,
    );
  });

  it("decodes TXT UTF-8 bytes, including emoji and multiline content", () => {
    const text = "Support hours: 08:00–18:00 ✅\nEscalations: 24/7 🚀";
    expect(extractUpload(encodeUtf8(text), "hours.txt", "text/plain")).toBe(
      text,
    );
  });

  it("accepts case-insensitive .md and .txt extensions", () => {
    expect(
      extractUpload(
        encodeUtf8("Hello from markdown"),
        "GUIDE.MD",
        "text/markdown",
      ),
    ).toBe("Hello from markdown");
    expect(
      extractUpload(encodeUtf8("Hello from text"), "Notes.TxT", "text/plain"),
    ).toBe("Hello from text");
  });

  it("accepts all supported MIME types and empty MIME for both extensions", () => {
    const bytes = encodeUtf8("Supported upload text");
    const mimeTypes = ["", "text/plain", "text/markdown", "text/x-markdown"];

    for (const mimeType of mimeTypes) {
      expect(extractUpload(bytes, "notes.md", mimeType)).toBe(
        "Supported upload text",
      );
      expect(extractUpload(bytes, "notes.txt", mimeType)).toBe(
        "Supported upload text",
      );
    }
  });

  it("accepts supported MIME types with parameters", () => {
    const bytes = encodeUtf8("Supported upload text");
    expect(extractUpload(bytes, "notes.md", "text/plain; charset=utf-8")).toBe(
      "Supported upload text",
    );
    expect(
      extractUpload(bytes, "notes.txt", "text/markdown; charset=UTF-8"),
    ).toBe("Supported upload text");
    expect(
      extractUpload(bytes, "notes.md", " text/x-markdown ; charset=UTF-8 "),
    ).toBe("Supported upload text");
  });

  it("returns decoded raw text without normalizing or HTML conversion", () => {
    const text = "Ａ\r\n\r\n\r\n<b>raw</b> text";
    expect(extractUpload(encodeUtf8(text), "raw.md", "text/markdown")).toBe(
      text,
    );
  });

  it("returns an empty string for empty supported uploads", () => {
    expect(extractUpload(new Uint8Array(), "empty.md", "text/markdown")).toBe(
      "",
    );
    expect(extractUpload(new Uint8Array(), "empty.txt", "text/plain")).toBe("");
  });

  it("rejects unsupported extensions even with a supported MIME", () => {
    const bytes = encodeUtf8("content");
    for (const fileName of [
      "doc.pdf",
      "page.html",
      "page.htm",
      "file.docx",
      "noext",
    ]) {
      expect(() => extractUpload(bytes, fileName, "text/plain")).toThrow(
        "Unsupported upload file type",
      );
    }
  });

  it("rejects unsupported MIME types even with a supported extension", () => {
    const bytes = encodeUtf8("content");
    for (const mimeType of [
      "application/pdf",
      "text/html",
      "application/octet-stream",
      "image/png",
      "text/html; charset=utf-8",
      "application/pdf; name=notes.md",
    ]) {
      expect(() => extractUpload(bytes, "notes.md", mimeType)).toThrow(
        "Unsupported upload file type",
      );
      expect(() => extractUpload(bytes, "notes.txt", mimeType)).toThrow(
        "Unsupported upload file type",
      );
    }
  });

  it("rejects invalid UTF-8 bytes with the exact error", () => {
    const invalid = new Uint8Array([0xff, 0xfe, 0x41]);
    expect(() => extractUpload(invalid, "broken.txt", "text/plain")).toThrow(
      "Uploaded file is not valid UTF-8 text",
    );
    expect(() =>
      extractUpload(new Uint8Array([0xc3, 0x28]), "broken.md", "text/markdown"),
    ).toThrow("Uploaded file is not valid UTF-8 text");
  });
});
