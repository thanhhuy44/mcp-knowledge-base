// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { extractHtml, extractUpload } from "../extract";

const encodeUtf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

const readFixture = (fileName: string): Uint8Array => {
  const url = new URL(`../../../../seed/fixtures/${fileName}`, import.meta.url);
  return new Uint8Array(readFileSync(fileURLToPath(url)));
};

describe("extractUpload", () => {
  it("decodes Markdown UTF-8 bytes, including Vietnamese text", async () => {
    const text = "# Trả lời trong 30 ngày\n\nQuyền lợi ™ được bảo đảm.";
    await expect(
      extractUpload(encodeUtf8(text), "refund.md", "text/markdown"),
    ).resolves.toBe(text);
  });

  it("decodes TXT UTF-8 bytes, including emoji and multiline content", async () => {
    const text = "Support hours: 08:00–18:00 ✅\nEscalations: 24/7 🚀";
    await expect(
      extractUpload(encodeUtf8(text), "hours.txt", "text/plain"),
    ).resolves.toBe(text);
  });

  it("decodes Markdown fixture bytes", async () => {
    const bytes = readFixture("rate-limits.md");
    const extracted = await extractUpload(
      bytes,
      "rate-limits.md",
      "text/markdown",
    );
    expect(extracted).toContain("120 API requests per minute");
  });

  it("accepts case-insensitive .md and .txt extensions", async () => {
    await expect(
      extractUpload(
        encodeUtf8("Hello from markdown"),
        "GUIDE.MD",
        "text/markdown",
      ),
    ).resolves.toBe("Hello from markdown");
    await expect(
      extractUpload(encodeUtf8("Hello from text"), "Notes.TxT", "text/plain"),
    ).resolves.toBe("Hello from text");
  });

  it("accepts all supported MIME types and empty MIME for both extensions", async () => {
    const bytes = encodeUtf8("Supported upload text");
    const mimeTypes = ["", "text/plain", "text/markdown", "text/x-markdown"];

    for (const mimeType of mimeTypes) {
      await expect(extractUpload(bytes, "notes.md", mimeType)).resolves.toBe(
        "Supported upload text",
      );
      await expect(extractUpload(bytes, "notes.txt", mimeType)).resolves.toBe(
        "Supported upload text",
      );
    }
  });

  it("accepts supported MIME types with parameters", async () => {
    const bytes = encodeUtf8("Supported upload text");
    await expect(
      extractUpload(bytes, "notes.md", "text/plain; charset=utf-8"),
    ).resolves.toBe("Supported upload text");
    await expect(
      extractUpload(bytes, "notes.txt", "text/markdown; charset=UTF-8"),
    ).resolves.toBe("Supported upload text");
    await expect(
      extractUpload(bytes, "notes.md", " text/x-markdown ; charset=UTF-8 "),
    ).resolves.toBe("Supported upload text");
  });

  it("returns decoded raw text without normalizing or HTML conversion", async () => {
    const text = "Ａ\r\n\r\n\r\n<b>raw</b> text";
    await expect(
      extractUpload(encodeUtf8(text), "raw.md", "text/markdown"),
    ).resolves.toBe(text);
  });

  it("returns an empty string for empty supported text uploads", async () => {
    await expect(
      extractUpload(new Uint8Array(), "empty.md", "text/markdown"),
    ).resolves.toBe("");
    await expect(
      extractUpload(new Uint8Array(), "empty.txt", "text/plain"),
    ).resolves.toBe("");
  });

  it("extracts selectable text from a PDF fixture", async () => {
    const bytes = readFixture("sample-handbook.pdf");
    const extracted = await extractUpload(
      bytes,
      "sample-handbook.pdf",
      "application/pdf",
    );

    expect(extracted).toContain("Acme Cloud Support Handbook");
    expect(extracted).toContain("Refund Policy");
    expect(extracted).toContain("30 days of purchase");
    expect(extracted).toContain("billing@acmecloud.example");
  });

  it("accepts case-insensitive .pdf and application/pdf MIME with parameters or empty MIME", async () => {
    for (const mimeType of [
      "application/pdf",
      "application/pdf; name=handbook.pdf",
      "",
    ]) {
      const extracted = await extractUpload(
        readFixture("sample-handbook.pdf"),
        "HANDBOOK.PDF",
        mimeType,
      );
      expect(extracted).toContain("Refund Policy");
    }
  });

  it("rejects PDFs with no selectable text with the exact error", async () => {
    const bytes = readFixture("scanned-empty.pdf");

    await expect(
      extractUpload(bytes, "scanned-empty.pdf", "application/pdf"),
    ).rejects.toThrow("PDF has no extractable text");
  });

  it("rejects corrupt PDF bytes with a PDF extraction error", async () => {
    await expect(
      extractUpload(
        new Uint8Array([0x00, 0x01, 0x02, 0x03]),
        "broken.pdf",
        "application/pdf",
      ),
    ).rejects.toThrow(/PDF/i);
  });

  it("rejects unsupported extensions even with a supported MIME", async () => {
    const bytes = encodeUtf8("content");
    for (const fileName of [
      "page.html",
      "page.htm",
      "file.docx",
      "file.doc",
      "noext",
    ]) {
      await expect(
        extractUpload(bytes, fileName, "text/plain"),
      ).rejects.toThrow("Unsupported upload file type");
    }
  });

  it("rejects unsupported MIME types or MIME/extension mismatches", async () => {
    const bytes = encodeUtf8("content");
    for (const mimeType of [
      "application/pdf",
      "text/html",
      "application/octet-stream",
      "image/png",
      "text/html; charset=utf-8",
      "application/pdf; name=notes.md",
    ]) {
      await expect(extractUpload(bytes, "notes.md", mimeType)).rejects.toThrow(
        "Unsupported upload file type",
      );
      await expect(extractUpload(bytes, "notes.txt", mimeType)).rejects.toThrow(
        "Unsupported upload file type",
      );
    }

    const pdfBytes = readFixture("sample-handbook.pdf");
    for (const mimeType of [
      "text/plain",
      "text/html",
      "application/octet-stream",
    ]) {
      await expect(
        extractUpload(pdfBytes, "sample-handbook.pdf", mimeType),
      ).rejects.toThrow("Unsupported upload file type");
    }
  });

  it("rejects invalid UTF-8 bytes with the exact error", async () => {
    await expect(
      extractUpload(
        new Uint8Array([0xff, 0xfe, 0x41]),
        "broken.txt",
        "text/plain",
      ),
    ).rejects.toThrow("Uploaded file is not valid UTF-8 text");
    await expect(
      extractUpload(new Uint8Array([0xc3, 0x28]), "broken.md", "text/markdown"),
    ).rejects.toThrow("Uploaded file is not valid UTF-8 text");
  });
});

describe("extractHtml", () => {
  it("extracts the decoded title and body text from an HTML fixture", () => {
    const html = new TextDecoder().decode(readFixture("handbook-page.html"));
    const extracted = extractHtml(html);

    expect(extracted.title).toBe("Acme Cloud & Refund Policy");
    expect(extracted.text).toContain("Acme Cloud Support Handbook");
    expect(extracted.text).toContain("Refund Policy");
    expect(extracted.text).toContain(
      "Customers may request a refund within 30 days of purchase & receive a confirmation email.",
    );
    expect(extracted.text).toContain(
      "Refunds return to the original payment method.",
    );
    expect(extracted.text).toContain("billing");
    expect(extracted.text).not.toContain("SCRIPT_SECRET");
    expect(extracted.text).not.toContain("STYLE_SECRET");
    expect(extracted.text).not.toContain("NOSCRIPT_SECRET");
    expect(extracted.text).not.toContain("window.__secret");
    expect(extracted.text).not.toContain("mailto:");
    expect(extracted.text).not.toContain("<");
    expect(extracted.text).not.toContain(">");
    expect(extracted.text).not.toMatch(/[\n\r\t]/u);
    expect(extracted.text).not.toMatch(/ {2,}/u);
  });

  it("decodes HTML entities, strips scripts/styles/noscript, and collapses whitespace in fragments", () => {
    const html = `
      <title>  Acme &amp; Co&#39;s &lt;Guide&gt;  </title>
      <p>Hello&nbsp;&nbsp;world &amp; welcome.</p>
      <script>const secret = "<p>NO</p>";</script>
      <style>body { color: red; }</style>
      <noscript>Enable JS &amp; reload</noscript>
      <div>Line one\n\n   Line   two\tthree</div>
    `;
    const extracted = extractHtml(html);

    expect(extracted.title).toBe("Acme & Co's <Guide>");
    expect(extracted.text).toContain("Hello world & welcome.");
    expect(extracted.text).toContain("Line one Line two three");
    expect(extracted.text).not.toContain("const secret");
    expect(extracted.text).not.toContain("color: red");
    expect(extracted.text).not.toContain("Enable JS");
    expect(extracted.text).not.toContain("<p>");
    expect(extracted.text).not.toMatch(/[\n\r\t]/u);
    expect(extracted.text).not.toMatch(/ {2,}/u);
  });

  it("returns a null title when missing or blank and handles empty input", () => {
    expect(extractHtml("")).toEqual({ title: null, text: "" });
    expect(extractHtml("   \n  ")).toEqual({ title: null, text: "" });
    expect(extractHtml("<title>   </title><p>Body text</p>")).toEqual({
      title: null,
      text: "Body text",
    });
    expect(
      extractHtml("<head><title>Title Only &amp; Nothing Else</title></head>"),
    ).toEqual({ title: "Title Only & Nothing Else", text: "" });
  });

  it("keeps heading casing instead of uppercasing headings", () => {
    const extracted = extractHtml(
      "<html><body><h1>Refund Policy</h1><h2>Pricing &amp; Plans</h2></body></html>",
    );

    expect(extracted.text).toContain("Refund Policy");
    expect(extracted.text).toContain("Pricing & Plans");
    expect(extracted.text).not.toContain("REFUND POLICY");
  });
});
