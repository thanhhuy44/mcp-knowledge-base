import { and, eq, isNull } from "drizzle-orm";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { db } from "@/db";
import { apiKeys } from "@/db/schema";

export const API_KEY_PREFIX = "mkb_";
export const API_KEY_RANDOM_BYTES = 32;
export const API_KEY_PREFIX_LENGTH = 12;

const API_KEY_SUFFIX_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

export interface GeneratedApiKey {
  key: string;
  keyPrefix: string;
  keyHash: string;
}

export const hashApiKey = (key: string): string => {
  return createHash("sha256").update(key).digest("hex");
};

export const getApiKeyPrefix = (key: string): string => {
  return key.slice(0, API_KEY_PREFIX_LENGTH);
};

export const isApiKeyFormat = (key: string): boolean => {
  if (!key.startsWith(API_KEY_PREFIX)) {
    return false;
  }
  return API_KEY_SUFFIX_PATTERN.test(key.slice(API_KEY_PREFIX.length));
};

export const generateApiKey = (): GeneratedApiKey => {
  const key = `${API_KEY_PREFIX}${randomBytes(API_KEY_RANDOM_BYTES).toString("base64url")}`;
  return {
    key,
    keyPrefix: getApiKeyPrefix(key),
    keyHash: hashApiKey(key),
  };
};

const hashesMatch = (storedHash: string, candidateHash: string): boolean => {
  const stored = Buffer.from(storedHash, "utf8");
  const candidate = Buffer.from(candidateHash, "utf8");

  if (stored.length !== candidate.length) {
    return false;
  }

  return timingSafeEqual(stored, candidate);
};

export const verifyMcpApiKey = async (key: string): Promise<string | null> => {
  if (!isApiKeyFormat(key)) {
    return null;
  }

  const candidateHash = hashApiKey(key);
  const [row] = await db
    .select({
      id: apiKeys.id,
      workspaceId: apiKeys.workspaceId,
      keyHash: apiKeys.keyHash,
      revokedAt: apiKeys.revokedAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.keyHash, candidateHash))
    .limit(1);

  if (
    !row ||
    row.revokedAt !== null ||
    !hashesMatch(row.keyHash, candidateHash)
  ) {
    return null;
  }

  const [used] = await db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(apiKeys.id, row.id), isNull(apiKeys.revokedAt)))
    .returning({ workspaceId: apiKeys.workspaceId });

  return used?.workspaceId ?? null;
};
