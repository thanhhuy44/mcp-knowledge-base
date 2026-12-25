import { describe, expect, it } from "vitest";

import { formatByteSize, formatDate, truncateText } from "../format";

describe("formatByteSize", () => {
  it("formats bytes, kilobytes and megabytes", () => {
    expect(formatByteSize(null)).toBe("—");
    expect(formatByteSize(0)).toBe("0 B");
    expect(formatByteSize(512)).toBe("512 B");
    expect(formatByteSize(1024)).toBe("1.0 KB");
    expect(formatByteSize(1536)).toBe("1.5 KB");
    expect(formatByteSize(1_048_576)).toBe("1.0 MB");
  });

  it("handles invalid sizes without throwing", () => {
    expect(formatByteSize(-1)).toBe("—");
    expect(formatByteSize(Number.NaN)).toBe("—");
    expect(formatByteSize(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("formatDate", () => {
  it("formats ISO strings and dates in UTC", () => {
    expect(formatDate("2026-01-15T10:00:00.000Z")).toBe("Jan 15, 2026");
    expect(formatDate(new Date("2026-01-15T10:00:00.000Z"))).toBe(
      "Jan 15, 2026",
    );
  });

  it("returns a dash for nullish or invalid dates", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate(undefined)).toBe("—");
    expect(formatDate("not-a-date")).toBe("—");
  });
});

describe("truncateText", () => {
  it("returns short text unchanged", () => {
    expect(truncateText("Short text", 20)).toBe("Short text");
  });

  it("truncates long text with an ellipsis within the limit", () => {
    const truncated = truncateText("abcdefghijklmnopqrstuvwxyz", 10);

    expect(truncated).toBe("abcdefghi…");
    expect(truncated).toHaveLength(10);
  });

  it("returns an empty string for non-positive limits", () => {
    expect(truncateText("abc", 0)).toBe("");
    expect(truncateText("abc", -2)).toBe("");
  });
});
