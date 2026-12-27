import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  API_KEY_PREFIX,
  generateApiKey,
  getApiKeyPrefix,
  hashApiKey,
  isApiKeyFormat,
} from "../keys";

const KEY_PATTERN = /^mkb_[A-Za-z0-9_-]{43}$/u;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u;

describe("api key helpers", () => {
  it("generates a 47-character mkb_ key with 32 random bytes of base64url entropy", () => {
    const generated = generateApiKey();

    expect(generated.key).toMatch(KEY_PATTERN);
    expect(generated.key).toHaveLength(47);
    expect(generated.key.startsWith(API_KEY_PREFIX)).toBe(true);
    expect(generated.key.slice(API_KEY_PREFIX.length)).toHaveLength(43);
    expect(generated.keyPrefix).toBe(generated.key.slice(0, 12));
    expect(generated.keyPrefix).toMatch(/^mkb_[A-Za-z0-9_-]{8}$/u);
    expect(generated.keyHash).toMatch(SHA256_HEX_PATTERN);
  });

  it("generates distinct random keys with deterministic SHA-256 hashes", () => {
    const first = generateApiKey();
    const second = generateApiKey();

    expect(first.key).not.toBe(second.key);
    expect(first.keyHash).not.toBe(second.keyHash);
    expect(first.keyHash).toBe(hashApiKey(first.key));
    expect(second.keyHash).toBe(hashApiKey(second.key));
    expect(hashApiKey("hello")).toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    );
    expect(hashApiKey(first.key)).toBe(
      createHash("sha256").update(first.key).digest("hex"),
    );
  });

  it("extracts the 12-character prefix without exposing the full key", () => {
    const generated = generateApiKey();

    expect(getApiKeyPrefix(generated.key)).toBe(generated.key.slice(0, 12));
    expect(generated.keyPrefix).toHaveLength(12);
    expect(generated.keyPrefix.startsWith(API_KEY_PREFIX)).toBe(true);
    expect(generated.keyPrefix).not.toContain(generated.key.slice(12));
  });

  it("accepts only mkb_ keys with 43 base64url characters", () => {
    const generated = generateApiKey();

    expect(isApiKeyFormat(generated.key)).toBe(true);
    expect(isApiKeyFormat(`mkb_${"a".repeat(43)}`)).toBe(true);
    expect(isApiKeyFormat(`mkb_${"A".repeat(43)}`)).toBe(true);
    expect(isApiKeyFormat(`mkb_${"0".repeat(43)}`)).toBe(true);
    expect(isApiKeyFormat(`mkb_${"-_".repeat(21)}a`)).toBe(true);
    expect(isApiKeyFormat("")).toBe(false);
    expect(isApiKeyFormat("mkb_")).toBe(false);
    expect(isApiKeyFormat(generated.key.slice(1))).toBe(false);
    expect(isApiKeyFormat(`${generated.key} `)).toBe(false);
    expect(isApiKeyFormat(` ${generated.key}`)).toBe(false);
    expect(isApiKeyFormat(generated.key.slice(0, -1))).toBe(false);
    expect(isApiKeyFormat(`${generated.key}a`)).toBe(false);
    expect(isApiKeyFormat(`mkb_${"a".repeat(42)}+`)).toBe(false);
    expect(isApiKeyFormat(`mkb_${"a".repeat(42)}=`)).toBe(false);
    expect(isApiKeyFormat(`MKB_${"a".repeat(43)}`)).toBe(false);
    expect(isApiKeyFormat(hashApiKey(generated.key))).toBe(false);
  });
});
