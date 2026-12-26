// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createRouterClient, type RouterClient } from "@orpc/server";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import type * as AuthApi from "@/lib/auth";
import type * as WorkerApi from "@/lib/ingest/worker";
import type * as HttpApi from "@/lib/mcp/http";
import type * as ToolsApi from "@/lib/mcp/tools";
import type router from "@/orpc/router";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

type AppRouter = typeof router;
type AppRouterClient = RouterClient<AppRouter>;

interface HttpTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
  router: AppRouter;
  auth: typeof AuthApi.auth;
  worker: typeof WorkerApi;
  http: typeof HttpApi;
  tools: typeof ToolsApi;
}

interface SignedUpKey {
  userId: string;
  workspaceId: string;
  keyId: string;
  key: string;
  client: AppRouterClient;
}

interface OpenHttpClient {
  client: Client;
  close: () => Promise<void>;
}

const MCP_URL = "http://localhost:3000/mcp";
const ACCEPT_BOTH = "application/json, text/event-stream";

let context: HttpTestContext | undefined;
const openClients: OpenHttpClient[] = [];

const requireContext = (): HttpTestContext => {
  if (!context) {
    throw new Error("MCP HTTP test context is not initialized");
  }
  return context;
};

const signUp = async (
  active: HttpTestContext,
  email: string,
): Promise<SignedUpKey> => {
  const response = await active.auth.api.signUpEmail({
    body: { name: "HTTP MCP Test", email, password: "password123" },
    asResponse: true,
  });
  expect(response.status).toBe(200);
  const payload = (await response.json()) as { user: { id: string } };
  const cookieHeader = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0]?.trim() ?? "")
    .filter((cookie) => cookie.length > 0)
    .join("; ");
  expect(cookieHeader.length).toBeGreaterThan(0);
  const client = createRouterClient(active.router, {
    context: { headers: new Headers({ cookie: cookieHeader }) },
  });
  const [workspace] = await active.db
    .select({ id: active.schema.workspaces.id })
    .from(active.schema.workspaces)
    .where(eq(active.schema.workspaces.ownerUserId, payload.user.id))
    .limit(1);
  if (!workspace) {
    throw new Error("Workspace not found for test user");
  }
  const createdKey = await client.key.create({ name: "MCP test key" });
  return {
    userId: payload.user.id,
    workspaceId: workspace.id,
    keyId: createdKey.id,
    key: createdKey.key,
    client,
  };
};

const createInitializeRequest = (headers?: HeadersInit): Request => {
  return new Request(MCP_URL, {
    method: "POST",
    headers: {
      accept: ACCEPT_BOTH,
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "http-direct-test", version: "1.0.0" },
      },
    }),
  });
};

const getKeyRow = async (active: HttpTestContext, keyId: string) => {
  const [row] = await active.db
    .select()
    .from(active.schema.apiKeys)
    .where(eq(active.schema.apiKeys.id, keyId))
    .limit(1);
  return row;
};

const addReadySource = async (
  active: HttpTestContext,
  client: AppRouterClient,
  title: string,
  text: string,
): Promise<string> => {
  const created = await client.source.createPaste({ title, text });
  const processed = await active.worker.runIngestionOnce();
  expect(processed).toBe(true);
  return created.id;
};

const connectHttpClient = async (apiKey: string): Promise<OpenHttpClient> => {
  const active = requireContext();
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    fetch: (input, init): Promise<Response> => {
      const request = new Request(input, init);
      request.headers.set("authorization", `Bearer ${apiKey}`);
      return active.http.handleMcpRequest(request);
    },
  });
  const client = new Client({
    name: "mcp-http-integration-test",
    version: "1.0.0",
  });
  await client.connect(transport);
  const connection: OpenHttpClient = {
    client,
    close: async (): Promise<void> => {
      await client.close();
    },
  };
  openClients.push(connection);
  return connection;
};

const parseToolText = (result: unknown): unknown => {
  if (typeof result !== "object" || result === null) {
    throw new Error("Expected tool result object");
  }
  const record = result as { isError?: unknown; content?: unknown };
  expect(record.isError).not.toBe(true);
  if (!Array.isArray(record.content)) {
    throw new Error("Expected tool result content array");
  }
  const first = record.content[0] as { type?: unknown; text?: unknown };
  expect(first?.type).toBe("text");
  if (typeof first?.text !== "string") {
    throw new Error("Expected tool result text content");
  }
  return JSON.parse(first.text);
};

const REFUND_TEXT =
  "Acme Cloud refund policy: customers may request a refund within 30 days of purchase. Refunds return to the original payment method within five business days.";

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const [
      dbModule,
      schemaModule,
      routerModule,
      authModule,
      workerModule,
      httpModule,
      toolsModule,
    ] = await Promise.all([
      import("@/db"),
      import("@/db/schema"),
      import("@/orpc/router"),
      import("@/lib/auth"),
      import("@/lib/ingest/worker"),
      import("@/lib/mcp/http"),
      import("@/lib/mcp/tools"),
    ]);
    context = {
      database,
      db: dbModule.db,
      schema: schemaModule,
      router: routerModule.default,
      auth: authModule.auth,
      worker: workerModule,
      http: httpModule,
      tools: toolsModule,
    };
  } catch (error) {
    await database.close();
    throw error;
  }
});

beforeEach(async () => {
  await requireContext().database.reset();
});

afterEach(async () => {
  const clients = openClients.splice(0);
  await Promise.all(
    clients.map(async ({ close }) => {
      await close().catch(() => undefined);
    }),
  );
});

afterAll(async () => {
  if (!context) {
    return;
  }
  const activeContext = context;
  context = undefined;
  try {
    await activeContext.db.$client.end();
  } finally {
    await activeContext.database.close();
  }
});

describe("MCP HTTP authentication", () => {
  it("returns 401 invalid_api_key before transport handling for missing, malformed, unknown, and revoked keys", async () => {
    const active = requireContext();
    const alice = await signUp(active, "http-auth@example.com");

    const unauthorizedRequests: Request[] = [
      createInitializeRequest(),
      createInitializeRequest({ authorization: "Basic abc" }),
      createInitializeRequest({ authorization: "Bearer" }),
      createInitializeRequest({ authorization: "Bearer not-a-key" }),
      createInitializeRequest({
        authorization: `Bearer mkb_${"a".repeat(43)}`,
      }),
      createInitializeRequest({
        authorization: `Bearer ${alice.key} extra`,
      }),
    ];
    for (const request of unauthorizedRequests) {
      const response = await active.http.handleMcpRequest(request);
      expect(response.status).toBe(401);
      expect(response.headers.get("content-type") ?? "").toContain(
        "application/json",
      );
      expect(await response.json()).toEqual({ error: "invalid_api_key" });
    }

    const malformedResponse = await active.http.handleMcpRequest(
      new Request(MCP_URL, {
        method: "POST",
        headers: { authorization: "Bearer invalid" },
        body: "not json",
      }),
    );
    expect(malformedResponse.status).toBe(401);
    expect(await malformedResponse.json()).toEqual({
      error: "invalid_api_key",
    });

    const wrongContentTypeResponse = await active.http.handleMcpRequest(
      new Request(MCP_URL, {
        method: "POST",
        headers: {
          authorization: "Bearer invalid",
          "content-type": "text/plain",
        },
        body: "plain",
      }),
    );
    expect(wrongContentTypeResponse.status).toBe(401);
    expect(await wrongContentTypeResponse.json()).toEqual({
      error: "invalid_api_key",
    });

    const unauthorizedRow = await getKeyRow(active, alice.keyId);
    expect(unauthorizedRow?.lastUsedAt).toBeNull();

    await alice.client.key.revoke({ id: alice.keyId });
    const revokedResponse = await active.http.handleMcpRequest(
      createInitializeRequest({ authorization: `Bearer ${alice.key}` }),
    );
    expect(revokedResponse.status).toBe(401);
    expect(await revokedResponse.json()).toEqual({
      error: "invalid_api_key",
    });
    const revokedRow = await getKeyRow(active, alice.keyId);
    expect(revokedRow?.lastUsedAt).toBeNull();
    expect(revokedRow?.revokedAt).toBeInstanceOf(Date);
  });

  it("updates lastUsedAt on successful authenticated requests", async () => {
    const active = requireContext();
    const alice = await signUp(active, "http-auth-ok@example.com");
    const before = await getKeyRow(active, alice.keyId);
    expect(before?.lastUsedAt).toBeNull();

    const response = await active.http.handleMcpRequest(
      createInitializeRequest({ authorization: `Bearer ${alice.key}` }),
    );
    expect(response.status).toBe(200);

    const after = await getKeyRow(active, alice.keyId);
    expect(after?.lastUsedAt).toBeInstanceOf(Date);
    expect(after?.lastUsedAt?.getTime()).toBeLessThanOrEqual(Date.now() + 5000);
  });
});

describe("MCP HTTP methods and request size", () => {
  it("rejects GET with 405 for stateless mode and handles DELETE as 200", async () => {
    const active = requireContext();
    const alice = await signUp(active, "http-methods@example.com");
    const getResponse = await active.http.handleMcpRequest(
      new Request(MCP_URL, {
        method: "GET",
        headers: {
          authorization: `Bearer ${alice.key}`,
          accept: ACCEPT_BOTH,
        },
      }),
    );
    expect(getResponse.status).toBe(405);
    expect(getResponse.headers.get("allow") ?? "").toContain("POST");
    expect(await getResponse.json()).toEqual({ error: "method_not_allowed" });

    const deleteResponse = await active.http.handleMcpRequest(
      new Request(MCP_URL, {
        method: "DELETE",
        headers: { authorization: `Bearer ${alice.key}` },
      }),
    );
    expect(deleteResponse.status).toBe(200);
  });

  it("rejects request bodies over 256 KB with 413", async () => {
    const active = requireContext();
    const alice = await signUp(active, "http-size@example.com");
    const max = active.http.MCP_MAX_BODY_BYTES;
    expect(max).toBe(256 * 1024);

    const oversizedBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "ping",
      params: { padding: "x".repeat(max) },
    });
    expect(new TextEncoder().encode(oversizedBody).byteLength).toBeGreaterThan(
      max,
    );

    const response = await active.http.handleMcpRequest(
      new Request(MCP_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${alice.key}`,
          accept: ACCEPT_BOTH,
          "content-type": "application/json",
        },
        body: oversizedBody,
      }),
    );
    expect(response.status).toBe(413);
    const payload = (await response.json()) as {
      error?: { code?: number; message?: string };
    };
    expect(payload.error?.code).toBe(-32000);
    expect(payload.error?.message ?? "").toContain("Payload Too Large");
    expect(payload.error?.message ?? "").toContain(String(max));
  });
});

describe("MCP Streamable HTTP transport", () => {
  it("completes a real SDK client handshake and exposes the 3 tools over HTTP responses", async () => {
    const active = requireContext();
    const alice = await signUp(active, "http-client-alice@example.com");
    const bob = await signUp(active, "http-client-bob@example.com");
    const aliceSourceId = await addReadySource(
      active,
      alice.client,
      "Refund Policy",
      REFUND_TEXT,
    );
    await addReadySource(active, bob.client, "Refund Policy", REFUND_TEXT);

    const aliceConnection = await connectHttpClient(alice.key);
    expect(aliceConnection.client.getServerVersion()).toMatchObject({
      name: active.tools.MCP_SERVER_NAME,
      version: active.tools.MCP_SERVER_VERSION,
    });

    const tools = await aliceConnection.client.listTools();
    expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
      "get_source",
      "list_sources",
      "search_docs",
    ]);

    const searchResult = await aliceConnection.client.callTool({
      name: "search_docs",
      arguments: { query: "refund within 30 days", topK: 3 },
    });
    const searchPayload = parseToolText(searchResult) as {
      results: Array<{ sourceId: string; sourceTitle: string }>;
    };
    expect(searchPayload.results.length).toBeGreaterThan(0);
    expect(searchPayload.results[0]?.sourceId).toBe(aliceSourceId);
    expect(searchPayload.results[0]?.sourceTitle).toBe("Refund Policy");

    const getResult = await aliceConnection.client.callTool({
      name: "get_source",
      arguments: { sourceId: aliceSourceId },
    });
    const getPayload = parseToolText(getResult) as {
      id: string;
      text: string;
    };
    expect(getPayload.id).toBe(aliceSourceId);
    expect(getPayload.text).toBe(REFUND_TEXT);

    const listResult = await aliceConnection.client.callTool({
      name: "list_sources",
      arguments: {},
    });
    const listPayload = parseToolText(listResult) as {
      sources: Array<{ id: string }>;
    };
    expect(listPayload.sources.map((source) => source.id)).toEqual([
      aliceSourceId,
    ]);

    const usedRow = await getKeyRow(active, alice.keyId);
    expect(usedRow?.lastUsedAt).toBeInstanceOf(Date);

    const bobConnection = await connectHttpClient(bob.key);
    const bobListResult = await bobConnection.client.callTool({
      name: "list_sources",
      arguments: {},
    });
    const bobListPayload = parseToolText(bobListResult) as {
      sources: Array<{ id: string }>;
    };
    expect(bobListPayload.sources.map((source) => source.id)).not.toContain(
      aliceSourceId,
    );
    const bobGetResult = await bobConnection.client.callTool({
      name: "get_source",
      arguments: { sourceId: aliceSourceId },
    });
    expect(bobGetResult.isError).toBe(true);

    await alice.client.key.revoke({ id: alice.keyId });
    const revokedDirect = await active.http.handleMcpRequest(
      createInitializeRequest({ authorization: `Bearer ${alice.key}` }),
    );
    expect(revokedDirect.status).toBe(401);
    expect(await revokedDirect.json()).toEqual({
      error: "invalid_api_key",
    });
    await expect(
      aliceConnection.client.callTool({
        name: "search_docs",
        arguments: { query: "refund" },
      }),
    ).rejects.toThrow();
  });
});
