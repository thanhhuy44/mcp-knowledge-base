import { describe, expect, it } from "vitest";

import {
  SOURCE_PAGE_LIMIT,
  sourceSearchSchema,
  toSourceListInput,
} from "../search";

describe("sourceSearchSchema", () => {
  it("defaults page and keeps optional filters undefined", () => {
    const parsed = sourceSearchSchema.parse({});

    expect(parsed.page).toBe(1);
    expect(parsed.status).toBeUndefined();
    expect(parsed.kind).toBeUndefined();
    expect(parsed.q).toBeUndefined();
    expect(SOURCE_PAGE_LIMIT).toBe(10);
  });

  it("falls back to safe defaults for invalid URL values", () => {
    const parsed = sourceSearchSchema.parse({
      page: -3,
      status: "unknown-status",
      kind: "spreadsheet",
      q: "x".repeat(201),
    });

    expect(parsed.page).toBe(1);
    expect(parsed.status).toBeUndefined();
    expect(parsed.kind).toBeUndefined();
    expect(parsed.q).toBeUndefined();
  });

  it("accepts valid filters and trims q", () => {
    const parsed = sourceSearchSchema.parse({
      page: 2,
      status: "ready",
      kind: "paste",
      q: "  refund  ",
    });

    expect(parsed.page).toBe(2);
    expect(parsed.status).toBe("ready");
    expect(parsed.kind).toBe("paste");
    expect(parsed.q).toBe("refund");
  });

  it("rejects non-integer or non-positive pages", () => {
    expect(sourceSearchSchema.parse({ page: 0 }).page).toBe(1);
    expect(sourceSearchSchema.parse({ page: 1.5 }).page).toBe(1);
    expect(sourceSearchSchema.parse({ page: "not-a-number" }).page).toBe(1);
  });
});

describe("toSourceListInput", () => {
  it("builds the default list input shared by loader and context", () => {
    expect(toSourceListInput(sourceSearchSchema.parse({}))).toEqual({
      page: 1,
      limit: 10,
      status: undefined,
      kind: undefined,
      q: undefined,
    });
  });

  it("trims q and omits empty or whitespace-only search text", () => {
    expect(
      toSourceListInput({
        page: 2,
        status: "failed",
        kind: "upload",
        q: "  billing  ",
      }),
    ).toEqual({
      page: 2,
      limit: 10,
      status: "failed",
      kind: "upload",
      q: "billing",
    });

    expect(toSourceListInput({ page: 1, q: "   " })).toEqual({
      page: 1,
      limit: 10,
      status: undefined,
      kind: undefined,
      q: undefined,
    });
  });
});
