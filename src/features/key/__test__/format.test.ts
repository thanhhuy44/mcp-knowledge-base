import { describe, expect, it } from "vitest";

import {
  buildMcpConfigSnippet,
  formatDate,
  formatLastUsed,
  PLACEHOLDER_API_KEY,
} from "../format";

describe("key format helpers", () => {
  it("builds an MCP Streamable HTTP config with the current origin and key", () => {
    const key = `mkb_${"a".repeat(43)}`;
    const snippet = buildMcpConfigSnippet("https://mcp-kb.filixer.uk", key);

    expect(snippet).toContain("https://mcp-kb.filixer.uk/mcp");
    expect(snippet).toContain(`Bearer ${key}`);
    expect(JSON.parse(snippet)).toEqual({
      mcpServers: {
        "mcp-kb": {
          type: "http",
          url: "https://mcp-kb.filixer.uk/mcp",
          headers: { Authorization: `Bearer ${key}` },
        },
      },
    });
  });

  it("strips trailing slashes and supports the placeholder key", () => {
    const snippet = buildMcpConfigSnippet(
      "http://localhost:3000///",
      PLACEHOLDER_API_KEY,
    );

    expect(JSON.parse(snippet)).toEqual({
      mcpServers: {
        "mcp-kb": {
          type: "http",
          url: "http://localhost:3000/mcp",
          headers: { Authorization: `Bearer ${PLACEHOLDER_API_KEY}` },
        },
      },
    });
    expect(PLACEHOLDER_API_KEY).toBe("<api-key>");
  });

  it("formats dates in UTC and handles missing or invalid values", () => {
    expect(formatDate(new Date("2026-01-15T10:00:00.000Z"))).toBe(
      "Jan 15, 2026",
    );
    expect(formatDate("2026-01-16T23:59:59.000Z")).toBe("Jan 16, 2026");
    expect(formatDate(null)).toBe("—");
    expect(formatDate(undefined)).toBe("—");
    expect(formatDate("not-a-date")).toBe("—");
    expect(formatLastUsed(null)).toBe("Never");
    expect(formatLastUsed(undefined)).toBe("Never");
    expect(formatLastUsed("invalid")).toBe("Never");
    expect(formatLastUsed("2026-01-17T00:00:00.000Z")).toBe("Jan 17, 2026");
  });
});
