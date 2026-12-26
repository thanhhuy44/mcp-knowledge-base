import { verifyMcpApiKey } from "@/lib/api-keys/keys";

const BEARER_PATTERN = /^Bearer\s+(\S+)$/iu;

export const extractBearerToken = (
  authorization: string | null,
): string | null => {
  if (authorization === null) {
    return null;
  }

  const match = BEARER_PATTERN.exec(authorization.trim());
  return match?.[1] ?? null;
};

export const authenticateMcpRequest = async (
  headers: Headers,
): Promise<string | null> => {
  const token = extractBearerToken(headers.get("authorization"));

  if (token === null) {
    return null;
  }

  return verifyMcpApiKey(token);
};
