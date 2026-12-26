import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

export const DEFAULT_URL_TIMEOUT_MS = 10_000;
export const MAX_URL_RESPONSE_BYTES = 2 * 1024 * 1024;
export const MAX_URL_REDIRECTS = 5;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ALLOWED_URL_CONTENT_TYPES = new Set([
  "text/html",
  "text/plain",
  "text/markdown",
]);
const TIMEOUT_ERROR_MESSAGE = "URL fetch timed out";

export interface DnsLookupResult {
  address: string;
  family: number;
}

export type LookupFn = (hostname: string) => Promise<DnsLookupResult[]>;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface PublicUrlOptions {
  allowPrivateUrls?: boolean;
  lookup?: LookupFn;
}

export interface FetchPublicUrlOptions extends PublicUrlOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
}

export interface FetchedUrlResponse {
  url: string;
  contentType: string;
  body: Uint8Array;
}

const defaultLookup: LookupFn = async (hostname: string) => {
  const results = await dnsLookup(hostname, { all: true, verbatim: true });
  return results.map((result) => ({
    address: result.address,
    family: result.family,
  }));
};

const parseIpv4Parts = (address: string): number[] | null => {
  const parts = address.split(".");
  if (parts.length !== 4) {
    return null;
  }

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/u.test(part)) {
      return null;
    }
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      return null;
    }
    octets.push(value);
  }
  return octets;
};

const isBlockedIpv4Parts = (octets: number[]): boolean => {
  const [a, b, c] = octets;
  if (a === undefined || b === undefined || c === undefined) {
    return true;
  }

  if (a === 0) {
    return true;
  }
  if (a === 10) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  if (a === 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 0 && c === 0) {
    return true;
  }
  if (a === 192 && b === 0 && c === 2) {
    return true;
  }
  if (a === 192 && b === 88 && c === 99) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return true;
  }
  if (a === 198 && b === 51 && c === 100) {
    return true;
  }
  if (a === 203 && b === 0 && c === 113) {
    return true;
  }
  if (a >= 224) {
    return true;
  }
  return false;
};

const parseIpv6Groups = (address: string): number[] | null => {
  let input = address;
  const zoneIndex = input.indexOf("%");
  if (zoneIndex !== -1) {
    input = input.slice(0, zoneIndex);
  }
  input = input.toLowerCase();

  const lastColon = input.lastIndexOf(":");
  if (lastColon !== -1 && input.slice(lastColon + 1).includes(".")) {
    const octets = parseIpv4Parts(input.slice(lastColon + 1));
    if (!octets) {
      return null;
    }
    const octetValues = octets as [number, number, number, number];
    const high = (octetValues[0] << 8) | octetValues[1];
    const low = (octetValues[2] << 8) | octetValues[3];
    input = `${input.slice(0, lastColon + 1)}${high.toString(16)}:${low.toString(16)}`;
  }

  const parseGroups = (value: string): number[] | null => {
    if (value === "") {
      return [];
    }
    const groups: number[] = [];
    for (const group of value.split(":")) {
      if (!/^[0-9a-f]{1,4}$/u.test(group)) {
        return null;
      }
      groups.push(Number.parseInt(group, 16));
    }
    return groups;
  };

  const doubleColonIndex = input.indexOf("::");
  if (doubleColonIndex !== -1) {
    if (input.indexOf("::", doubleColonIndex + 2) !== -1) {
      return null;
    }
    const left = parseGroups(input.slice(0, doubleColonIndex));
    const right = parseGroups(input.slice(doubleColonIndex + 2));
    if (!left || !right) {
      return null;
    }
    const missing = 8 - left.length - right.length;
    if (missing < 1) {
      return null;
    }
    return [...left, ...new Array<number>(missing).fill(0), ...right];
  }

  const groups = parseGroups(input);
  if (!groups || groups.length !== 8) {
    return null;
  }
  return groups;
};

const isBlockedIpv6Groups = (groups: number[]): boolean => {
  if (groups.length !== 8) {
    return true;
  }
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  if (
    g0 === undefined ||
    g1 === undefined ||
    g2 === undefined ||
    g3 === undefined ||
    g4 === undefined ||
    g5 === undefined ||
    g6 === undefined ||
    g7 === undefined
  ) {
    return true;
  }

  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return true;
  }

  const embeddedIpv4 = (high: number, low: number): number[] => [
    (high >> 8) & 0xff,
    high & 0xff,
    (low >> 8) & 0xff,
    low & 0xff,
  ];

  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0xffff
  ) {
    return isBlockedIpv4Parts(embeddedIpv4(g6, g7));
  }

  if (
    g0 === 0x0064 &&
    g1 === 0xff9b &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0
  ) {
    return isBlockedIpv4Parts(embeddedIpv4(g6, g7));
  }

  if ((g0 & 0xe000) !== 0x2000) {
    return true;
  }
  if (g0 === 0x2001 && g1 === 0x0000) {
    return true;
  }
  if (g0 === 0x2001 && g1 === 0x0db8) {
    return true;
  }
  if (g0 === 0x2001 && g1 === 0x0002 && g2 === 0x0000) {
    return true;
  }
  if (g0 === 0x2001 && ((g1 & 0xfff0) === 0x0010 || (g1 & 0xfff0) === 0x0020)) {
    return true;
  }
  if (g0 === 0x2002) {
    return true;
  }
  if (g0 === 0x3fff && (g1 & 0xf000) === 0) {
    return true;
  }
  return false;
};

export const isPrivateIp = (address: string): boolean => {
  const normalized = address.trim().toLowerCase();
  if (normalized.length === 0) {
    return true;
  }
  const family = isIP(normalized);
  if (family === 4) {
    const octets = parseIpv4Parts(normalized);
    return octets ? isBlockedIpv4Parts(octets) : true;
  }
  if (family === 6) {
    const groups = parseIpv6Groups(normalized);
    return groups ? isBlockedIpv6Groups(groups) : true;
  }
  return true;
};

export const validateUrlSyntax = (rawUrl: string): URL => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are supported");
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new Error("URLs with embedded credentials are not allowed");
  }
  if (parsed.hostname.length === 0) {
    throw new Error("URL must include a hostname");
  }
  return parsed;
};

const stripIpv6Brackets = (hostname: string): string => {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return hostname.slice(1, -1);
  }
  return hostname;
};

export const assertPublicUrl = async (
  rawUrl: string,
  options: PublicUrlOptions = {},
): Promise<URL> => {
  const parsed = validateUrlSyntax(rawUrl);
  if (options.allowPrivateUrls === true) {
    return parsed;
  }

  const hostname = stripIpv6Brackets(parsed.hostname);
  const literalFamily = isIP(hostname);
  let addresses: DnsLookupResult[];
  if (literalFamily === 4 || literalFamily === 6) {
    addresses = [{ address: hostname, family: literalFamily }];
  } else {
    const lookup = options.lookup ?? defaultLookup;
    try {
      addresses = await lookup(hostname);
    } catch {
      throw new Error(`Unable to resolve URL hostname: ${hostname}`);
    }
  }

  if (addresses.length === 0) {
    throw new Error(`Unable to resolve URL hostname: ${hostname}`);
  }

  for (const record of addresses) {
    if (isIP(record.address) === 0 || isPrivateIp(record.address)) {
      throw new Error("URL host is not allowed: private or reserved address");
    }
  }

  return parsed;
};

const normalizeContentType = (value: string | null): string => {
  if (!value) {
    return "";
  }
  const parameterIndex = value.indexOf(";");
  const baseType =
    parameterIndex === -1 ? value : value.slice(0, parameterIndex);
  return baseType.trim().toLowerCase();
};

const cancelBody = async (
  body: ReadableStream<Uint8Array> | null,
): Promise<void> => {
  if (!body) {
    return;
  }
  try {
    await body.cancel();
  } catch {
    // Best effort cleanup.
  }
};

const readLimitedBody = async (
  response: Response,
  maxBytes: number,
  abortPromise: Promise<never>,
  isTimedOut: () => boolean,
): Promise<Uint8Array> => {
  if (!response.body) {
    return new Uint8Array();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      if (isTimedOut()) {
        throw new Error(TIMEOUT_ERROR_MESSAGE);
      }

      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await Promise.race([reader.read(), abortPromise]);
      } catch (error) {
        if (
          isTimedOut() ||
          (error instanceof Error && error.message === TIMEOUT_ERROR_MESSAGE)
        ) {
          void reader.cancel().catch(() => undefined);
          throw new Error(TIMEOUT_ERROR_MESSAGE);
        }
        throw error;
      }

      if (result.done) {
        break;
      }
      const value = result.value;
      if (!value) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Best effort cleanup.
        }
        throw new Error(`URL response exceeds the ${maxBytes} byte limit`);
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore release failures after cancellation.
    }
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
};

export const fetchPublicUrl = async (
  rawUrl: string,
  options: FetchPublicUrlOptions = {},
): Promise<FetchedUrlResponse> => {
  const fetchImpl: FetchLike =
    options.fetchImpl ?? ((url, init) => fetch(url, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_URL_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_URL_REDIRECTS;
  const maxBytes = options.maxBytes ?? MAX_URL_RESPONSE_BYTES;

  const controller = new AbortController();
  let timedOut = false;
  const timeoutError = new Error(TIMEOUT_ERROR_MESSAGE);
  let rejectAbort: ((error: Error) => void) | undefined;
  const abortPromise = new Promise<never>((_resolve, reject) => {
    rejectAbort = reject;
  });
  abortPromise.catch(() => undefined);
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
    rejectAbort?.(timeoutError);
  }, timeoutMs);

  let currentUrl = validateUrlSyntax(rawUrl);
  let redirects = 0;

  try {
    for (;;) {
      if (timedOut || controller.signal.aborted) {
        throw timeoutError;
      }

      const validatedUrl = await assertPublicUrl(currentUrl.href, {
        allowPrivateUrls: options.allowPrivateUrls,
        lookup: options.lookup,
      });

      let response: Response;
      try {
        response = await Promise.race([
          fetchImpl(validatedUrl.href, {
            method: "GET",
            redirect: "manual",
            signal: controller.signal,
            headers: {
              accept:
                "text/html, text/plain;q=0.9, text/markdown;q=0.8, */*;q=0.1",
              "user-agent": "mcp-knowledge-base/1.0",
            },
          }),
          abortPromise,
        ]);
      } catch (error) {
        if (timedOut || error === timeoutError) {
          throw timeoutError;
        }
        throw error;
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get("location");
        await cancelBody(response.body);
        if (!location) {
          throw new Error(
            `URL redirect (HTTP ${response.status}) is missing a Location header`,
          );
        }
        if (redirects >= maxRedirects) {
          throw new Error(`Too many redirects (max ${maxRedirects})`);
        }
        redirects += 1;
        try {
          currentUrl = new URL(location, validatedUrl);
        } catch {
          throw new Error("URL redirect has an invalid Location header");
        }
        continue;
      }

      if (!response.ok) {
        await cancelBody(response.body);
        throw new Error(`URL fetch failed with HTTP ${response.status}`);
      }

      const rawContentType = response.headers.get("content-type");
      const contentType = normalizeContentType(rawContentType);
      if (!ALLOWED_URL_CONTENT_TYPES.has(contentType)) {
        await cancelBody(response.body);
        throw new Error(
          `Unsupported URL content type: ${rawContentType ?? "missing"}`,
        );
      }

      const declaredLength = Number(
        response.headers.get("content-length") ?? "",
      );
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        await cancelBody(response.body);
        throw new Error(`URL response exceeds the ${maxBytes} byte limit`);
      }

      const body = await readLimitedBody(
        response,
        maxBytes,
        abortPromise,
        () => timedOut,
      );
      return { url: validatedUrl.href, contentType, body };
    }
  } finally {
    clearTimeout(timer);
  }
};
