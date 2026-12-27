// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import {
  assertPublicUrl,
  type DnsLookupResult,
  type FetchLike,
  fetchPublicUrl,
  isPrivateIp,
  type LookupFn,
  validateUrlSyntax,
} from "../guard";

const PUBLIC_IPV4 = "93.184.216.34";
const PUBLIC_IPV6 = "2606:4700:4700::1111";

const createLookup = (
  records: Record<string, DnsLookupResult[] | Error>,
): LookupFn => {
  return async (hostname: string): Promise<DnsLookupResult[]> => {
    const result = records[hostname];
    if (result === undefined) {
      throw new Error(`Unexpected lookup for ${hostname}`);
    }
    if (result instanceof Error) {
      throw result;
    }
    return result;
  };
};

const publicLookup: LookupFn = createLookup({
  "example.com": [{ address: PUBLIC_IPV4, family: 4 }],
  "other.example": [{ address: PUBLIC_IPV6, family: 6 }],
});

const createFetch = (implementation: FetchLike): FetchLike => {
  return vi.fn(implementation);
};

const textResponse = (
  body: string,
  init?: ResponseInit & { contentType?: string },
): Response => {
  const headers = new Headers(init?.headers);
  if (init?.contentType !== undefined) {
    headers.set("content-type", init.contentType);
  } else if (!headers.has("content-type")) {
    headers.set("content-type", "text/plain");
  }
  return new Response(body, { status: init?.status ?? 200, headers });
};

const decodeBody = (body: Uint8Array): string => {
  return new TextDecoder().decode(body);
};

describe("isPrivateIp", () => {
  it.each([
    "127.0.0.1",
    "127.255.255.255",
    "10.0.0.1",
    "10.255.255.255",
    "172.16.0.0",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.0.1",
    "192.168.255.255",
    "169.254.169.254",
    "169.254.0.1",
    "100.64.0.0",
    "100.64.0.1",
    "100.127.255.255",
    "0.0.0.0",
    "0.1.2.3",
    "192.0.0.1",
    "192.0.2.1",
    "192.88.99.1",
    "198.18.0.1",
    "198.19.255.255",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "239.255.255.255",
    "240.0.0.1",
    "255.255.255.255",
  ])("blocks reserved/private IPv4 %s", (address) => {
    expect(isPrivateIp(address)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "93.184.216.34",
    "172.15.255.255",
    "172.32.0.0",
    "100.63.255.255",
    "100.128.0.0",
    "192.167.255.255",
    "192.169.0.0",
    "198.17.255.255",
    "198.20.0.0",
    "203.0.112.255",
    "203.0.114.1",
    "223.255.255.254",
  ])("allows public IPv4 %s", (address) => {
    expect(isPrivateIp(address)).toBe(false);
  });

  it.each([
    "::",
    "::1",
    "0:0:0:0:0:0:0:1",
    "0000:0000:0000:0000:0000:0000:0000:0001",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "::ffff:192.168.1.1",
    "::ffff:169.254.169.254",
    "::ffff:0:0",
    "::127.0.0.1",
    "64:ff9b::127.0.0.1",
    "64:ff9b::7f00:1",
    "fc00::1",
    "fd12:3456:789a::1",
    "fe80::1",
    "febf:ffff::1",
    "ff02::1",
    "ff00::1",
    "2001:db8::1",
    "2001:2::1",
    "2001:0000:4136:e378:8000:63bf:3fff:fdd2",
    "2002:7f00:1::1",
    "100::1",
    "3fff::1",
    "fe80::1%eth0",
    "not-an-ip",
    "",
    "999.1.1.1",
  ])("blocks private/reserved/invalid IPv6 %s", (address) => {
    expect(isPrivateIp(address)).toBe(true);
  });

  it.each([
    "2606:4700:4700::1111",
    "2001:4860:4860::8888",
    "2a00:1450:4001:080f::200e",
    "::ffff:8.8.8.8",
    "64:ff9b::8.8.8.8",
  ])("allows public IPv6 %s", (address) => {
    expect(isPrivateIp(address)).toBe(false);
  });
});

describe("validateUrlSyntax", () => {
  it("accepts http and https URLs", () => {
    expect(validateUrlSyntax("https://example.com/docs?q=1#top").href).toBe(
      "https://example.com/docs?q=1#top",
    );
    expect(validateUrlSyntax("http://example.com").protocol).toBe("http:");
  });

  it.each([
    "ftp://example.com/file",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/plain,hello",
    "mailto:user@example.com",
    "not a url",
    "",
    "http://",
    "https://user:pass@example.com/path",
    "https://user@example.com/path",
    "https://:pass@example.com/path",
  ])("rejects invalid or disallowed URL %s", (value) => {
    expect(() => validateUrlSyntax(value)).toThrow();
  });
});

describe("assertPublicUrl", () => {
  it("resolves a public hostname through the injected lookup", async () => {
    const lookup = vi.fn(publicLookup);

    const url = await assertPublicUrl("https://example.com/path", { lookup });

    expect(url.href).toBe("https://example.com/path");
    expect(lookup).toHaveBeenCalledWith("example.com");
  });

  it("accepts a hostname resolving only to public IPv6", async () => {
    await expect(
      assertPublicUrl("https://other.example/page", { lookup: publicLookup }),
    ).resolves.toHaveProperty("hostname", "other.example");
  });

  it("blocks localhost and private IPv4/IPv6 literal addresses without trusting lookup", async () => {
    const lookup = vi.fn(
      async (hostname: string): Promise<DnsLookupResult[]> => [
        { address: "127.0.0.1", family: 4 },
        ...(hostname === "localhost" ? [] : []),
      ],
    );

    await expect(
      assertPublicUrl("http://localhost:3000/", { lookup }),
    ).rejects.toThrow(/not allowed|private/i);
    expect(lookup).toHaveBeenCalledWith("localhost");

    const literalLookup = vi.fn(publicLookup);
    for (const url of [
      "http://127.0.0.1/",
      "http://10.0.0.5/",
      "http://172.16.0.1/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/",
      "http://[::ffff:127.0.0.1]/",
    ]) {
      await expect(
        assertPublicUrl(url, { lookup: literalLookup }),
      ).rejects.toThrow(/not allowed|private/i);
    }
    expect(literalLookup).not.toHaveBeenCalled();
  });

  it("rejects when any resolved address is private (mixed DNS answers)", async () => {
    const lookup = createLookup({
      "rebind.example": [
        { address: PUBLIC_IPV4, family: 4 },
        { address: "10.0.0.2", family: 4 },
      ],
      "rebind-v6.example": [
        { address: PUBLIC_IPV4, family: 4 },
        { address: "fd00::1", family: 6 },
      ],
    });

    await expect(
      assertPublicUrl("https://rebind.example/", { lookup }),
    ).rejects.toThrow(/not allowed|private/i);
    await expect(
      assertPublicUrl("https://rebind-v6.example/", { lookup }),
    ).rejects.toThrow(/not allowed|private/i);
  });

  it("rejects DNS failures and empty answers", async () => {
    const lookup = createLookup({
      "missing.example": new Error("ENOTFOUND"),
      "empty.example": [],
    });

    await expect(
      assertPublicUrl("https://missing.example/", { lookup }),
    ).rejects.toThrow(/resolve/i);
    await expect(
      assertPublicUrl("https://empty.example/", { lookup }),
    ).rejects.toThrow(/resolve/i);
  });

  it("rejects credentials before DNS resolution", async () => {
    const lookup = vi.fn(publicLookup);

    await expect(
      assertPublicUrl("https://user:pass@example.com/", { lookup }),
    ).rejects.toThrow(/credentials/i);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("allows private addresses when allowPrivateUrls is enabled", async () => {
    const lookup = vi.fn(publicLookup);

    await expect(
      assertPublicUrl("http://127.0.0.1:3000/page", {
        allowPrivateUrls: true,
        lookup,
      }),
    ).resolves.toHaveProperty("hostname", "127.0.0.1");
    await expect(
      assertPublicUrl("http://localhost:3000/page", {
        allowPrivateUrls: true,
        lookup,
      }),
    ).resolves.toHaveProperty("hostname", "localhost");
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe("fetchPublicUrl", () => {
  it("fetches an allowed content type with manual redirect handling", async () => {
    const fetchImpl = createFetch(async () =>
      textResponse("<html>Hello</html>", {
        contentType: "text/html; charset=utf-8",
      }),
    );

    const result = await fetchPublicUrl("https://example.com/docs", {
      fetchImpl,
      lookup: publicLookup,
    });

    expect(result.url).toBe("https://example.com/docs");
    expect(result.contentType).toBe("text/html");
    expect(decodeBody(result.body)).toBe("<html>Hello</html>");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [requestedUrl, init] = (
      fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }
    ).mock.calls[0] ?? ["", {}];
    expect(requestedUrl).toBe("https://example.com/docs");
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("accepts text/plain and text/markdown content types", async () => {
    for (const [contentType, expected] of [
      ["text/plain; charset=utf-8", "text/plain"],
      ["text/markdown", "text/markdown"],
      ["TEXT/HTML", "text/html"],
    ] as const) {
      const fetchImpl = createFetch(async () =>
        textResponse("Body", { contentType }),
      );
      const result = await fetchPublicUrl("https://example.com/", {
        fetchImpl,
        lookup: publicLookup,
      });
      expect(result.contentType).toBe(expected);
    }
  });

  it("follows relative and cross-host redirects while re-validating each hop", async () => {
    const lookup = vi.fn(publicLookup);
    const responses = [
      new Response(null, {
        status: 302,
        headers: { location: "/next" },
      }),
      new Response(null, {
        status: 301,
        headers: { location: "https://other.example/final" },
      }),
      textResponse("Final body", { contentType: "text/plain" }),
    ];
    const fetchImpl = createFetch(async () => {
      const next = responses.shift();
      if (!next) {
        throw new Error("Unexpected extra fetch");
      }
      return next;
    });

    const result = await fetchPublicUrl("https://example.com/start", {
      fetchImpl,
      lookup,
    });

    expect(result.url).toBe("https://other.example/final");
    expect(decodeBody(result.body)).toBe("Final body");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(lookup).toHaveBeenNthCalledWith(1, "example.com");
    expect(lookup).toHaveBeenNthCalledWith(2, "example.com");
    expect(lookup).toHaveBeenNthCalledWith(3, "other.example");
  });

  it("rejects redirects to private addresses before fetching the target", async () => {
    const lookup = createLookup({
      "example.com": [{ address: PUBLIC_IPV4, family: 4 }],
      "internal.example": [{ address: "10.0.0.5", family: 4 }],
    });
    const responses = [
      new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/secret" },
      }),
      new Response(null, {
        status: 302,
        headers: { location: "http://internal.example/secret" },
      }),
    ];
    const fetchImpl = createFetch(async () => {
      const next = responses.shift();
      if (!next) {
        throw new Error("Unexpected extra fetch");
      }
      return next;
    });

    await expect(
      fetchPublicUrl("https://example.com/", { fetchImpl, lookup }),
    ).rejects.toThrow(/not allowed|private/i);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await expect(
      fetchPublicUrl("https://example.com/", { fetchImpl, lookup }),
    ).rejects.toThrow(/not allowed|private/i);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rejects redirects to non-http schemes and missing Location headers", async () => {
    const fetchImpl = createFetch(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "file:///etc/passwd" },
        }),
    );
    await expect(
      fetchPublicUrl("https://example.com/", {
        fetchImpl,
        lookup: publicLookup,
      }),
    ).rejects.toThrow();

    const missingLocation = createFetch(
      async () => new Response(null, { status: 302 }),
    );
    await expect(
      fetchPublicUrl("https://example.com/", {
        fetchImpl: missingLocation,
        lookup: publicLookup,
      }),
    ).rejects.toThrow(/location/i);
  });

  it("follows at most five redirects and rejects the sixth", async () => {
    const fetchImpl = createFetch(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "/loop" },
        }),
    );

    await expect(
      fetchPublicUrl("https://example.com/loop", {
        fetchImpl,
        lookup: publicLookup,
      }),
    ).rejects.toThrow(/too many redirects/i);
    expect(fetchImpl).toHaveBeenCalledTimes(6);

    let redirects = 0;
    const fiveThenOk = createFetch(async () => {
      redirects += 1;
      if (redirects <= 5) {
        return new Response(null, {
          status: 302,
          headers: { location: `/hop-${redirects}` },
        });
      }
      return textResponse("arrived", { contentType: "text/plain" });
    });
    const result = await fetchPublicUrl("https://example.com/loop", {
      fetchImpl: fiveThenOk,
      lookup: publicLookup,
    });
    expect(result.url).toBe("https://example.com/hop-5");
    expect(decodeBody(result.body)).toBe("arrived");
  });

  it("rejects non-2xx responses and unsupported or missing content types", async () => {
    const notFound = createFetch(async () =>
      textResponse("missing", { status: 404, contentType: "text/plain" }),
    );
    await expect(
      fetchPublicUrl("https://example.com/404", {
        fetchImpl: notFound,
        lookup: publicLookup,
      }),
    ).rejects.toThrow(/HTTP 404/);

    const missingContentType = createFetch(
      async () => new Response(new TextEncoder().encode("body")),
    );
    await expect(
      fetchPublicUrl("https://example.com/", {
        fetchImpl: missingContentType,
        lookup: publicLookup,
      }),
    ).rejects.toThrow(/content type/i);

    for (const contentType of [
      "application/pdf",
      "application/json",
      "image/png",
      "text/csv",
    ]) {
      const fetchImpl = createFetch(async () =>
        textResponse("body", { contentType }),
      );
      await expect(
        fetchPublicUrl("https://example.com/", {
          fetchImpl,
          lookup: publicLookup,
        }),
      ).rejects.toThrow(/content type/i);
    }
  });

  it("rejects responses larger than the limit from headers or streamed chunks", async () => {
    const declared = createFetch(async () => {
      const response = textResponse("small", { contentType: "text/plain" });
      response.headers.set("content-length", "100");
      return response;
    });
    await expect(
      fetchPublicUrl("https://example.com/", {
        fetchImpl: declared,
        lookup: publicLookup,
        maxBytes: 10,
      }),
    ).rejects.toThrow(/exceeds/i);

    const streamed = createFetch(async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller): void {
          controller.enqueue(new TextEncoder().encode("123456"));
          controller.enqueue(new TextEncoder().encode("789012"));
          controller.close();
        },
      });
      return new Response(stream, {
        headers: { "content-type": "text/plain" },
      });
    });
    await expect(
      fetchPublicUrl("https://example.com/", {
        fetchImpl: streamed,
        lookup: publicLookup,
        maxBytes: 10,
      }),
    ).rejects.toThrow(/exceeds/i);
  });

  it("aborts when the request or body read times out", async () => {
    const hangingFetch = createFetch(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    await expect(
      fetchPublicUrl("https://example.com/slow", {
        fetchImpl: hangingFetch,
        lookup: publicLookup,
        timeoutMs: 20,
      }),
    ).rejects.toThrow(/timed out/i);

    const hangingBody = createFetch(async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(): void {
          // Never enqueue or close.
        },
      });
      return new Response(stream, {
        headers: { "content-type": "text/plain" },
      });
    });
    await expect(
      fetchPublicUrl("https://example.com/slow-body", {
        fetchImpl: hangingBody,
        lookup: publicLookup,
        timeoutMs: 20,
      }),
    ).rejects.toThrow(/timed out/i);
  });

  it("bypasses private-address checks when allowPrivateUrls is enabled", async () => {
    const lookup = vi.fn(publicLookup);
    const fetchImpl = createFetch(async () =>
      textResponse("local page", { contentType: "text/html" }),
    );

    const result = await fetchPublicUrl("http://localhost:3000/page", {
      fetchImpl,
      lookup,
      allowPrivateUrls: true,
    });

    expect(decodeBody(result.body)).toBe("local page");
    expect(lookup).not.toHaveBeenCalled();
  });
});
