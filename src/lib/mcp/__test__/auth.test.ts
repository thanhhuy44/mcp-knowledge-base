import { describe, expect, it } from "vitest";

import { extractBearerToken } from "../auth";

const VALID_KEY = `mkb_${"a".repeat(43)}`;

describe("extractBearerToken", () => {
  it("parses Bearer credentials with flexible scheme casing and whitespace", () => {
    expect(extractBearerToken(`Bearer ${VALID_KEY}`)).toBe(VALID_KEY);
    expect(extractBearerToken(`bearer ${VALID_KEY}`)).toBe(VALID_KEY);
    expect(extractBearerToken(`BEARER ${VALID_KEY}`)).toBe(VALID_KEY);
    expect(extractBearerToken(`  Bearer   ${VALID_KEY}  `)).toBe(VALID_KEY);
  });

  it("rejects missing, non-Bearer, empty, and multi-part credentials", () => {
    expect(extractBearerToken(null)).toBeNull();
    expect(extractBearerToken("")).toBeNull();
    expect(extractBearerToken("Bearer")).toBeNull();
    expect(extractBearerToken("Bearer ")).toBeNull();
    expect(extractBearerToken("Bearer    ")).toBeNull();
    expect(extractBearerToken(`Basic ${VALID_KEY}`)).toBeNull();
    expect(extractBearerToken(`Token ${VALID_KEY}`)).toBeNull();
    expect(extractBearerToken(`${VALID_KEY}`)).toBeNull();
    expect(extractBearerToken(`Bearer ${VALID_KEY} extra`)).toBeNull();
    expect(extractBearerToken(`Bearer ${VALID_KEY}\n`)).toBe(VALID_KEY);
  });
});
