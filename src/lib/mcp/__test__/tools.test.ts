// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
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
import type * as RetrievalApi from "@/lib/ai/retrieval";
import type * as AuthApi from "@/lib/auth";
import type * as WorkerApi from "@/lib/ingest/worker";
import type * as ToolsApi from "@/lib/mcp/tools";
import type router from "@/orpc/router";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

type AppRouter = typeof router;
type AppRouterClient = RouterClient<AppRouter>;
type McpToolsModule = typeof ToolsApi;

interface ToolsTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
  router: AppRouter;
  auth: typeof AuthApi.auth;
  worker: typeof WorkerApi;
  tools: McpToolsModule;
  retrieval: typeof RetrievalApi;
}

interface SignedUpUser {
  id: string;
  email: string;
  headers: Headers;
}

interface ConnectedMcpClient {
  client: Client;
  close: () => Promise<void>;
}

let context: ToolsTestContext | undefined;
const openClients: ConnectedMcpClient[] = [];

const requireContext = (): ToolsTestContext => {
  if (!context) {
    throw new Error("MCP tools test context is not initialized");
  }
  return context;
};

const createClient = (
  active: ToolsTestContext,
  headers: Headers,
): AppRouterClient => {
  return createRouterClient(active.router, { context: { headers } });
};

const signUp = async (
  active: ToolsTestContext,
  email: string,
  name = "Tools Test User",
): Promise<SignedUpUser> => {
  const response = await active.auth.api.signUpEmail({
    body: { name, email, password: "password123" },
    asResponse: true,
  });
  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user: { id: string; email: string };
  };
  const cookieHeader = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0]?.trim() ?? "")
    .filter((cookie) => cookie.length > 0)
    .join("; ");
  expect(cookieHeader.length).toBeGreaterThan(0);
  return {
    id: payload.user.id,
    email: payload.user.email,
    headers: new Headers({ cookie: cookieHeader }),
  };
};

const getWorkspaceIdForUser = async (
  active: ToolsTestContext,
  userId: string,
): Promise<string> => {
  const [workspace] = await active.db
    .select({ id: active.schema.workspaces.id })
    .from(active.schema.workspaces)
    .where(eq(active.schema.workspaces.ownerUserId, userId))
    .limit(1);
  if (!workspace) {
    throw new Error("Workspace not found for test user");
  }
  return workspace.id;
};

const addReadySource = async (
  active: ToolsTestContext,
  client: AppRouterClient,
  title: string,
  text: string,
): Promise<string> => {
  const created = await client.source.createPaste({ title, text });
  const processed = await active.worker.runIngestionOnce();
  expect(processed).toBe(true);
  return created.id;
};

const connectClient = async (input: {
  workspaceId: string;
  retrieve?: (
    options: RetrievalApi.RetrieveChunksOptions,
  ) => Promise<RetrievalApi.RetrievedChunk[]>;
}): Promise<ConnectedMcpClient> => {
  const active = requireContext();
  const server = active.tools.createKnowledgeBaseMcpServer({
    workspaceId: input.workspaceId,
    retrieveChunks: input.retrieve,
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({
    name: "mcp-tools-integration-test",
    version: "1.0.0",
  });
  await client.connect(clientTransport);
  const connection: ConnectedMcpClient = {
    client,
    close: async (): Promise<void> => {
      await client.close();
      await server.close();
    },
  };
  openClients.push(connection);
  return connection;
};

interface ToolTextContent {
  type: string;
  text?: string;
}

interface ToolResultLike {
  isError: boolean;
  content: ToolTextContent[];
}

const readToolResult = (result: unknown): ToolResultLike => {
  if (typeof result !== "object" || result === null) {
    throw new Error("Expected tool result object");
  }
  const record = result as { isError?: unknown; content?: unknown };
  return {
    isError: record.isError === true,
    content: Array.isArray(record.content)
      ? (record.content as ToolTextContent[])
      : [],
  };
};

const parseToolText = (result: unknown): unknown => {
  const toolResult = readToolResult(result);
  expect(toolResult.isError).toBe(false);
  expect(toolResult.content).toHaveLength(1);
  const first = toolResult.content[0];
  if (!first) {
    throw new Error("Expected tool result content");
  }
  expect(first.type).toBe("text");
  if (typeof first.text !== "string") {
    throw new Error("Expected tool result text content");
  }
  return JSON.parse(first.text);
};

const toolErrorText = (result: unknown): string => {
  const toolResult = readToolResult(result);
  expect(toolResult.isError).toBe(true);
  expect(toolResult.content.length).toBeGreaterThan(0);
  const first = toolResult.content[0];
  if (!first) {
    throw new Error("Expected tool error content");
  }
  expect(first.type).toBe("text");
  return first.text ?? "";
};

const REFUND_TEXT =
  "Acme Cloud refund policy: customers may request a refund within 30 days of purchase. Refunds return to the original payment method within five business days.";
const PLANS_TEXT =
  "Acme Cloud plans and pricing: Starter costs $19 per month, Team costs $49 per month, and Enterprise costs $149 per month with volume discounts.";

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const [
      dbModule,
      schemaModule,
      routerModule,
      authModule,
      workerModule,
      toolsModule,
      retrievalModule,
    ] = await Promise.all([
      import("@/db"),
      import("@/db/schema"),
      import("@/orpc/router"),
      import("@/lib/auth"),
      import("@/lib/ingest/worker"),
      import("@/lib/mcp/tools"),
      import("@/lib/ai/retrieval"),
    ]);
    context = {
      database,
      db: dbModule.db,
      schema: schemaModule,
      router: routerModule.default,
      auth: authModule.auth,
      tools: toolsModule,
      retrieval: retrievalModule,
      worker: workerModule,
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
  const connections = openClients.splice(0);
  await Promise.all(
    connections.map(async ({ close }) => {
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

describe("MCP tool registration", () => {
  it("registers exactly search_docs, get_source, and list_sources with bounded schemas", async () => {
    const active = requireContext();
    const alice = await signUp(active, "tools-schema@example.com");
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const { client } = await connectClient({ workspaceId });

    const listed = await client.listTools();

    const names = listed.tools.map((tool) => tool.name).sort();
    expect(names).toEqual(["get_source", "list_sources", "search_docs"]);

    const searchTool = listed.tools.find((tool) => tool.name === "search_docs");
    expect(searchTool?.description).toBeTruthy();
    expect(searchTool?.inputSchema.required).toEqual(["query"]);
    const searchProps = searchTool?.inputSchema.properties as Record<
      string,
      Record<string, unknown>
    >;
    expect(searchProps.query).toMatchObject({
      type: "string",
      minLength: 1,
      maxLength: 2000,
    });
    expect(searchProps.topK).toMatchObject({
      type: "integer",
      minimum: 1,
      maximum: 10,
    });
    expect(searchProps.sourceId).toMatchObject({ type: "string" });
    expect(String(searchProps.sourceId?.format ?? "")).toContain("uuid");

    const getTool = listed.tools.find((tool) => tool.name === "get_source");
    expect(getTool?.description).toBeTruthy();
    expect(getTool?.inputSchema.required).toEqual(["sourceId"]);
    const getProps = getTool?.inputSchema.properties as Record<
      string,
      Record<string, unknown>
    >;
    expect(getProps.sourceId).toMatchObject({ type: "string" });
    expect(String(getProps.sourceId?.format ?? "")).toContain("uuid");

    const listTool = listed.tools.find((tool) => tool.name === "list_sources");
    expect(listTool?.description).toBeTruthy();
    expect(listTool?.inputSchema.properties).toEqual({});
    expect(listTool?.inputSchema.required ?? []).toEqual([]);
  });
});

describe("search_docs tool", () => {
  it("retrieves workspace-scoped chunks with similarity, topK, and source filter", async () => {
    const active = requireContext();
    const alice = await signUp(active, "tools-search-alice@example.com");
    const bob = await signUp(active, "tools-search-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);
    const aliceWorkspaceId = await getWorkspaceIdForUser(active, alice.id);
    const bobWorkspaceId = await getWorkspaceIdForUser(active, bob.id);

    const aliceRefundId = await addReadySource(
      active,
      aliceClient,
      "Refund Policy",
      REFUND_TEXT,
    );
    const alicePlansId = await addReadySource(
      active,
      aliceClient,
      "Plans & Pricing",
      PLANS_TEXT,
    );
    const bobRefundId = await addReadySource(
      active,
      bobClient,
      "Refund Policy",
      REFUND_TEXT,
    );

    const aliceConnection = await connectClient({
      workspaceId: aliceWorkspaceId,
    });
    const bobConnection = await connectClient({ workspaceId: bobWorkspaceId });

    const searchResult = await aliceConnection.client.callTool({
      name: "search_docs",
      arguments: { query: "refund within 30 days", topK: 5 },
    });
    const searchPayload = parseToolText(searchResult) as {
      results: Array<Record<string, unknown>>;
      message?: string;
    };
    expect(searchPayload.results.length).toBeGreaterThan(0);
    expect(searchPayload.results.length).toBeLessThanOrEqual(5);
    for (const result of searchPayload.results) {
      expect(Object.keys(result).sort()).toEqual([
        "chunkId",
        "content",
        "similarity",
        "sourceId",
        "sourceTitle",
        "sourceUrl",
      ]);
      expect(typeof result.chunkId).toBe("string");
      expect(typeof result.sourceId).toBe("string");
      expect(typeof result.sourceTitle).toBe("string");
      expect(result.sourceUrl).toBeNull();
      expect(typeof result.content).toBe("string");
      expect(typeof result.similarity).toBe("number");
      expect(Number.isFinite(result.similarity as number)).toBe(true);
      expect(
        result.sourceId === aliceRefundId || result.sourceId === alicePlansId,
      ).toBe(true);
    }
    const topResult = searchPayload.results[0];
    expect(topResult?.sourceTitle).toBe("Refund Policy");
    expect(String(topResult?.content)).toContain("30 days");
    expect(searchPayload.message).toBeUndefined();

    const topOneResult = await aliceConnection.client.callTool({
      name: "search_docs",
      arguments: { query: "refund within 30 days", topK: 1 },
    });
    const topOnePayload = parseToolText(topOneResult) as {
      results: unknown[];
    };
    expect(topOnePayload.results).toHaveLength(1);

    const filteredResult = await aliceConnection.client.callTool({
      name: "search_docs",
      arguments: {
        query: "refund within 30 days",
        sourceId: alicePlansId,
        topK: 5,
      },
    });
    const filteredPayload = parseToolText(filteredResult) as {
      results: Array<{ sourceId: string }>;
    };
    expect(filteredPayload.results.length).toBeGreaterThan(0);
    for (const result of filteredPayload.results) {
      expect(result.sourceId).toBe(alicePlansId);
    }

    const bobResult = await bobConnection.client.callTool({
      name: "search_docs",
      arguments: { query: "refund within 30 days", topK: 5 },
    });
    const bobPayload = parseToolText(bobResult) as {
      results: Array<{ sourceId: string; content: string }>;
    };
    expect(bobPayload.results.length).toBeGreaterThan(0);
    for (const result of bobPayload.results) {
      expect(result.sourceId).toBe(bobRefundId);
      expect(result.sourceId).not.toBe(aliceRefundId);
      expect(result.sourceId).not.toBe(alicePlansId);
    }
    expect(
      bobPayload.results.some((result) => result.sourceId === aliceRefundId),
    ).toBe(false);
  });

  it("returns an explanatory empty result when no ready sources exist", async () => {
    const active = requireContext();
    const alice = await signUp(active, "tools-search-empty@example.com");
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const aliceClient = createClient(active, alice.headers);
    await aliceClient.source.createPaste({
      title: "Pending only",
      text: REFUND_TEXT,
    });
    const { client } = await connectClient({ workspaceId });

    const result = await client.callTool({
      name: "search_docs",
      arguments: { query: "refund" },
    });
    const payload = parseToolText(result) as {
      results: unknown[];
      message?: string;
    };
    expect(payload.results).toEqual([]);
    expect(typeof payload.message).toBe("string");
    expect(payload.message?.length).toBeGreaterThan(0);
  });

  it("returns a tool error when retrieval or embedding fails", async () => {
    const active = requireContext();
    const alice = await signUp(active, "tools-search-fail@example.com");
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const { client } = await connectClient({
      workspaceId,
      retrieve: async (): Promise<RetrievalApi.RetrievedChunk[]> => {
        throw new Error("embedding provider unavailable");
      },
    });

    const result = await client.callTool({
      name: "search_docs",
      arguments: { query: "refund" },
    });
    const text = toolErrorText(result);
    expect(text).toContain("embedding provider unavailable");
  });

  it("rejects invalid inputs through SDK schema validation", async () => {
    const active = requireContext();
    const alice = await signUp(active, "tools-search-validation@example.com");
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const { client } = await connectClient({ workspaceId });

    const invalidPayloads: Array<Record<string, unknown>> = [
      { query: "" },
      { query: "x".repeat(2001) },
      { query: "refund", topK: 0 },
      { query: "refund", topK: 11 },
      { query: "refund", topK: 2.5 },
      { query: "refund", sourceId: "not-a-uuid" },
      {},
    ];
    for (const payload of invalidPayloads) {
      const result = await client.callTool({
        name: "search_docs",
        arguments: payload,
      });
      expect(result.isError).toBe(true);
      expect(toolErrorText(result)).toContain("Input validation error");
    }
  });
});

describe("get_source tool", () => {
  it("returns text, metadata, and the 40,000-character truncation flag", async () => {
    const active = requireContext();
    const alice = await signUp(active, "tools-get-source@example.com");
    const aliceClient = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const smallSourceId = await addReadySource(
      active,
      aliceClient,
      "Small Source",
      REFUND_TEXT,
    );
    const exactLimitText = "x".repeat(active.tools.MCP_GET_SOURCE_TEXT_LIMIT);
    const overLimitText = "y".repeat(
      active.tools.MCP_GET_SOURCE_TEXT_LIMIT + 1,
    );
    const [exactSource] = await active.db
      .insert(active.schema.sources)
      .values({
        workspaceId,
        title: "Exact Limit",
        kind: "paste",
        rawText: exactLimitText,
        status: "ready",
        chunkCount: 1,
      })
      .returning();
    const [overSource] = await active.db
      .insert(active.schema.sources)
      .values({
        workspaceId,
        title: "Over Limit",
        kind: "paste",
        rawText: overLimitText,
        status: "ready",
        chunkCount: 1,
      })
      .returning();
    if (!exactSource || !overSource) {
      throw new Error("Failed to insert boundary sources");
    }

    const { client } = await connectClient({ workspaceId });

    const smallResult = await client.callTool({
      name: "get_source",
      arguments: { sourceId: smallSourceId },
    });
    const smallPayload = parseToolText(smallResult) as Record<string, unknown>;
    expect(Object.keys(smallPayload).sort()).toEqual([
      "chunkCount",
      "id",
      "kind",
      "sourceUrl",
      "status",
      "text",
      "title",
      "truncated",
      "updatedAt",
    ]);
    expect(smallPayload).toMatchObject({
      id: smallSourceId,
      title: "Small Source",
      kind: "paste",
      sourceUrl: null,
      status: "ready",
      text: REFUND_TEXT,
      truncated: false,
    });
    expect(typeof smallPayload.updatedAt).toBe("string");
    expect(new Date(smallPayload.updatedAt as string).toISOString()).toBe(
      smallPayload.updatedAt,
    );
    expect(smallPayload.chunkCount).toBeGreaterThan(0);

    const exactResult = await client.callTool({
      name: "get_source",
      arguments: { sourceId: exactSource.id },
    });
    const exactPayload = parseToolText(exactResult) as {
      text: string;
      truncated: boolean;
    };
    expect(exactPayload.text).toHaveLength(
      active.tools.MCP_GET_SOURCE_TEXT_LIMIT,
    );
    expect(exactPayload.text).toBe(exactLimitText);
    expect(exactPayload.truncated).toBe(false);

    const overResult = await client.callTool({
      name: "get_source",
      arguments: { sourceId: overSource.id },
    });
    const overPayload = parseToolText(overResult) as {
      text: string;
      truncated: boolean;
    };
    expect(overPayload.text).toHaveLength(
      active.tools.MCP_GET_SOURCE_TEXT_LIMIT,
    );
    expect(overPayload.text).toBe(
      overLimitText.slice(0, active.tools.MCP_GET_SOURCE_TEXT_LIMIT),
    );
    expect(overPayload.truncated).toBe(true);
  });

  it("hides cross-workspace and missing sources as tool errors", async () => {
    const active = requireContext();
    const alice = await signUp(active, "tools-get-alice@example.com");
    const bob = await signUp(active, "tools-get-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const aliceWorkspaceId = await getWorkspaceIdForUser(active, alice.id);
    const bobWorkspaceId = await getWorkspaceIdForUser(active, bob.id);
    const aliceSourceId = await addReadySource(
      active,
      aliceClient,
      "Alice Source",
      REFUND_TEXT,
    );
    const aliceConnection = await connectClient({
      workspaceId: aliceWorkspaceId,
    });
    const bobConnection = await connectClient({ workspaceId: bobWorkspaceId });

    const bobResult = await bobConnection.client.callTool({
      name: "get_source",
      arguments: { sourceId: aliceSourceId },
    });
    expect(toolErrorText(bobResult)).toContain("Source not found");

    const missingResult = await aliceConnection.client.callTool({
      name: "get_source",
      arguments: { sourceId: crypto.randomUUID() },
    });
    expect(toolErrorText(missingResult)).toContain("Source not found");

    const invalidResult = await aliceConnection.client.callTool({
      name: "get_source",
      arguments: { sourceId: "not-a-uuid" },
    });
    expect(invalidResult.isError).toBe(true);
    expect(toolErrorText(invalidResult)).toContain("Input validation error");

    const ownResult = await aliceConnection.client.callTool({
      name: "get_source",
      arguments: { sourceId: aliceSourceId },
    });
    expect(parseToolText(ownResult)).toMatchObject({
      id: aliceSourceId,
      title: "Alice Source",
    });
  });
});

describe("list_sources tool", () => {
  it("lists own workspace sources with statuses ordered by updatedAt desc and accepts missing arguments", async () => {
    const active = requireContext();
    const alice = await signUp(active, "tools-list-alice@example.com");
    const bob = await signUp(active, "tools-list-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);
    const aliceWorkspaceId = await getWorkspaceIdForUser(active, alice.id);
    const bobWorkspaceId = await getWorkspaceIdForUser(active, bob.id);

    const readyId = await addReadySource(
      active,
      aliceClient,
      "Ready Source",
      REFUND_TEXT,
    );
    const bobSource = await addReadySource(
      active,
      bobClient,
      "Bob Source",
      PLANS_TEXT,
    );
    const pending = await aliceClient.source.createPaste({
      title: "Pending Source",
      text: PLANS_TEXT,
    });
    const failed = await aliceClient.source.createPaste({
      title: "Failed Source",
      text: "This source is marked failed for list coverage.",
    });
    await active.db
      .update(active.schema.sources)
      .set({ status: "failed", error: "boom" })
      .where(eq(active.schema.sources.id, failed.id));

    const times: Array<[string, string]> = [
      [readyId, "2026-01-02T00:00:00.000Z"],
      [pending.id, "2026-01-03T00:00:00.000Z"],
      [failed.id, "2026-01-01T00:00:00.000Z"],
      [bobSource, "2026-01-04T00:00:00.000Z"],
    ];
    for (const [id, iso] of times) {
      await active.db
        .update(active.schema.sources)
        .set({ updatedAt: new Date(iso) })
        .where(eq(active.schema.sources.id, id));
    }

    const aliceConnection = await connectClient({
      workspaceId: aliceWorkspaceId,
    });
    const bobConnection = await connectClient({ workspaceId: bobWorkspaceId });

    const result = await aliceConnection.client.callTool({
      name: "list_sources",
      arguments: {},
    });
    const payload = parseToolText(result) as {
      sources: Array<Record<string, unknown>>;
    };
    expect(payload.sources.map((source) => source.title)).toEqual([
      "Pending Source",
      "Ready Source",
      "Failed Source",
    ]);
    for (const source of payload.sources) {
      expect(Object.keys(source).sort()).toEqual([
        "chunkCount",
        "id",
        "kind",
        "sourceUrl",
        "status",
        "title",
        "updatedAt",
      ]);
      expect(source.rawText).toBeUndefined();
      expect(typeof source.updatedAt).toBe("string");
      expect(new Date(source.updatedAt as string).toISOString()).toBe(
        source.updatedAt,
      );
    }
    expect(payload.sources[0]?.status).toBe("pending");
    expect(payload.sources[1]?.status).toBe("ready");
    expect(payload.sources[2]?.status).toBe("failed");
    expect(payload.sources.map((source) => source.id)).not.toContain(bobSource);

    const omittedArgsResult = await aliceConnection.client.request(
      {
        method: "tools/call",
        params: { name: "list_sources" },
      },
      CallToolResultSchema,
    );
    const omittedPayload = parseToolText(omittedArgsResult) as {
      sources: Array<{ id: string }>;
    };
    expect(omittedPayload.sources).toHaveLength(3);

    const bobResult = await bobConnection.client.callTool({
      name: "list_sources",
      arguments: {},
    });
    const bobPayload = parseToolText(bobResult) as {
      sources: Array<{ id: string }>;
    };
    expect(bobPayload.sources.map((source) => source.id)).toEqual([bobSource]);
  });
});

describe("unknown tools", () => {
  it("does not expose tools beyond the three registered tools", async () => {
    const active = requireContext();
    const alice = await signUp(active, "tools-unknown@example.com");
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const { client } = await connectClient({ workspaceId });

    const result = await client.callTool({
      name: "delete_everything",
      arguments: {},
    });
    expect(result.isError).toBe(true);
    expect(toolErrorText(result)).toContain("delete_everything");
  });
});
