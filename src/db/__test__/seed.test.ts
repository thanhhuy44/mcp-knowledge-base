// @vitest-environment node
import { count, eq } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import type * as SeedApi from "@/db/seed";
import type * as EnvApi from "@/env";
import type * as KeysApi from "@/lib/api-keys/keys";
import type * as AuthApi from "@/lib/auth";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

interface SeedTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
  auth: typeof AuthApi.auth;
  env: typeof EnvApi.env;
  keys: typeof KeysApi;
  seed: typeof SeedApi;
}

interface SeedDocDefinition {
  fileName: string;
  title: string;
  requiredFacts: string[];
}

interface SeedCounts {
  users: number;
  workspaces: number;
  sources: number;
  chunks: number;
  conversations: number;
  messages: number;
  apiKeys: number;
}

const SEED_DOCS: SeedDocDefinition[] = [
  {
    fileName: "refund-policy.md",
    title: "Refund Policy",
    requiredFacts: ["30 days"],
  },
  {
    fileName: "plans-pricing.md",
    title: "Plans & Pricing",
    requiredFacts: ["$19", "$49", "$149", "Starter", "Team", "Business"],
  },
  {
    fileName: "sla.md",
    title: "SLA",
    requiredFacts: ["99.9%"],
  },
  {
    fileName: "rate-limits.md",
    title: "Rate Limits",
    requiredFacts: ["120 API requests per minute"],
  },
  {
    fileName: "support-hours.md",
    title: "Support Hours",
    requiredFacts: [
      "08:00 to 18:00",
      "24/7 emergency coverage",
      "09:00 to 17:00 UTC",
      "December 25",
    ],
  },
  {
    fileName: "data-retention.md",
    title: "Data Retention",
    requiredFacts: [
      "90 days",
      "365 days",
      "7 years",
      "30-day recovery grace period",
    ],
  },
  {
    fileName: "onboarding.md",
    title: "Onboarding",
    requiredFacts: [
      "United States",
      "European Union",
      "within 3 business days",
      "MCP Keys",
    ],
  },
  {
    fileName: "security-2fa.md",
    title: "Security & 2FA",
    requiredFacts: [
      "10 single-use recovery codes",
      "14 days",
      "TOTP",
      "TLS 1.2",
    ],
  },
];

const REFUND_QUESTION = "How long do customers have to request a refund?";
const SEED_CONVERSATION_TITLE = "Refund window";
const DEMO_MCP_KEY_NAME = "Demo MCP key";
const API_KEY_PATTERN = /^mkb_[A-Za-z0-9_-]{43}$/u;
const SEED_DOCS_DIR = new URL("../../../seed/docs/", import.meta.url);

let context: SeedTestContext | undefined;

const requireContext = (): SeedTestContext => {
  if (!context) {
    throw new Error("Seed test context is not initialized");
  }
  return context;
};

const readSeedDoc = async (fileName: string): Promise<string> => {
  const url = new URL(fileName, SEED_DOCS_DIR);
  return readFile(fileURLToPath(url), "utf8");
};

const snapshotCounts = async (active: SeedTestContext): Promise<SeedCounts> => {
  const [
    userCount,
    workspaceCount,
    sourceCount,
    chunkCount,
    conversationCount,
    messageCount,
    apiKeyCount,
  ] = await Promise.all([
    active.db
      .select({ value: count() })
      .from(active.schema.user)
      .then((rows) => rows[0]?.value ?? 0),
    active.db
      .select({ value: count() })
      .from(active.schema.workspaces)
      .then((rows) => rows[0]?.value ?? 0),
    active.db
      .select({ value: count() })
      .from(active.schema.sources)
      .then((rows) => rows[0]?.value ?? 0),
    active.db
      .select({ value: count() })
      .from(active.schema.chunks)
      .then((rows) => rows[0]?.value ?? 0),
    active.db
      .select({ value: count() })
      .from(active.schema.conversations)
      .then((rows) => rows[0]?.value ?? 0),
    active.db
      .select({ value: count() })
      .from(active.schema.messages)
      .then((rows) => rows[0]?.value ?? 0),
    active.db
      .select({ value: count() })
      .from(active.schema.apiKeys)
      .then((rows) => rows[0]?.value ?? 0),
  ]);

  return {
    users: Number(userCount),
    workspaces: Number(workspaceCount),
    sources: Number(sourceCount),
    chunks: Number(chunkCount),
    conversations: Number(conversationCount),
    messages: Number(messageCount),
    apiKeys: Number(apiKeyCount),
  };
};

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const [
      dbModule,
      schemaModule,
      authModule,
      envModule,
      seedModule,
      keysModule,
    ] = await Promise.all([
      import("@/db"),
      import("@/db/schema"),
      import("@/lib/auth"),
      import("@/env"),
      import("@/db/seed"),
      import("@/lib/api-keys/keys"),
    ]);

    context = {
      database,
      db: dbModule.db,
      schema: schemaModule,
      auth: authModule.auth,
      env: envModule.env,
      seed: seedModule,
      keys: keysModule,
    };
  } catch (error) {
    await database.close();
    throw error;
  }
});

beforeEach(async () => {
  await requireContext().database.reset();
  vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("Unexpected network request during seed");
  });
});

afterEach(() => {
  vi.restoreAllMocks();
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

describe("seed handbook docs", () => {
  it("ships all eight Markdown handbook docs within 150-500 words with distinct facts", async () => {
    expect(SEED_DOCS).toHaveLength(8);
    const bodies = new Map<string, string>();

    for (const doc of SEED_DOCS) {
      const body = await readSeedDoc(doc.fileName);
      bodies.set(doc.fileName, body);
      const words = body.trim().split(/\s+/u);
      expect(words.length).toBeGreaterThanOrEqual(150);
      expect(words.length).toBeLessThanOrEqual(500);

      for (const fact of doc.requiredFacts) {
        expect(body).toContain(fact);
      }
    }

    const refundBody = bodies.get("refund-policy.md") ?? "";
    const refundParagraphs = refundBody.split(/\n\s*\n/u);
    const firstBodyParagraph =
      refundParagraphs.find(
        (paragraph) => !paragraph.trimStart().startsWith("#"),
      ) ?? "";
    expect(firstBodyParagraph).toContain("30 days");

    expect(bodies.get("refund-policy.md")).toContain(
      "Customers may request a refund within 30 days of purchase",
    );
    expect(bodies.get("plans-pricing.md")).not.toContain("99.9%");
    expect(bodies.get("sla.md")).not.toContain("120 API requests per minute");
    expect(bodies.get("rate-limits.md")).not.toContain("$19");
    expect(bodies.get("support-hours.md")).not.toContain("99.9%");
    expect(bodies.get("data-retention.md")).not.toContain(
      "120 API requests per minute",
    );
    expect(bodies.get("onboarding.md")).not.toContain("TLS 1.2");
    expect(bodies.get("security-2fa.md")).not.toContain("365 days");
  });
});

describe("seedDatabase", () => {
  it("does not auto-run on import and seeds the demo user, docs, chunks, and cited conversation", async () => {
    const active = requireContext();
    const initialCounts = await snapshotCounts(active);
    expect(initialCounts).toEqual({
      users: 0,
      workspaces: 0,
      sources: 0,
      chunks: 0,
      conversations: 0,
      messages: 0,
      apiKeys: 0,
    });

    const demoEmail = active.env.SEED_DEMO_EMAIL;
    const demoPassword = active.env.SEED_DEMO_PASSWORD;
    const result = await active.seed.seedDatabase();

    expect(result.userId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu,
    );
    expect(result.workspaceId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu,
    );
    expect(result.sourceCount).toBe(8);
    expect(result.conversationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu,
    );
    expect(result.mcpKey).toMatch(API_KEY_PATTERN);

    const [demoUser] = await active.db
      .select()
      .from(active.schema.user)
      .where(eq(active.schema.user.email, demoEmail))
      .limit(1);
    expect(demoUser).toBeDefined();
    expect(demoUser?.id).toBe(result.userId);
    expect(demoUser?.email).toBe(demoEmail);
    expect(demoUser?.emailVerified).toBe(true);
    expect(demoUser?.name).toBe("Demo User");

    const workspaceRows = await active.db
      .select()
      .from(active.schema.workspaces)
      .where(eq(active.schema.workspaces.ownerUserId, result.userId));
    expect(workspaceRows).toHaveLength(1);
    expect(workspaceRows[0]?.id).toBe(result.workspaceId);
    expect(workspaceRows[0]?.name).toBe("Personal");

    const signInResponse = await active.auth.api.signInEmail({
      body: { email: demoEmail, password: demoPassword },
      asResponse: true,
    });
    expect(signInResponse.status).toBe(200);

    const sourceRows = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.workspaceId, result.workspaceId));
    expect(sourceRows).toHaveLength(8);
    expect(sourceRows.map((source) => source.title).sort()).toEqual(
      SEED_DOCS.map((doc) => doc.title).sort(),
    );

    for (const doc of SEED_DOCS) {
      const body = await readSeedDoc(doc.fileName);
      const source = sourceRows.find((row) => row.title === doc.title);
      expect(source).toBeDefined();
      expect(source?.workspaceId).toBe(result.workspaceId);
      expect(source?.kind).toBe("paste");
      expect(source?.status).toBe("ready");
      expect(source?.chunkCount).toBeGreaterThan(0);
      expect(source?.error).toBeNull();
      expect(source?.fileName).toBeNull();
      expect(source?.fileBytes).toBeNull();
      expect(source?.sourceUrl).toBeNull();
      expect(source?.rawText).toBe(body);
      expect(source?.byteSize).toBe(new TextEncoder().encode(body).byteLength);
      expect(source?.embeddingProvider).toBe("mock");
      expect(source?.embeddingModel).toBe("mock-hash-v1");
      expect(source?.readyAt).toBeInstanceOf(Date);
    }

    const chunkRows = await active.db
      .select()
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.workspaceId, result.workspaceId));
    expect(chunkRows.length).toBeGreaterThanOrEqual(8);

    for (const source of sourceRows) {
      const sourceChunks = chunkRows.filter(
        (chunk) => chunk.sourceId === source.id,
      );
      expect(sourceChunks).toHaveLength(source.chunkCount ?? 0);
      expect(sourceChunks.length).toBeGreaterThan(0);
    }

    for (const chunk of chunkRows) {
      expect(chunk.workspaceId).toBe(result.workspaceId);
      expect(chunk.embedding).toHaveLength(1536);
      expect(
        chunk.embedding.every(
          (value) => typeof value === "number" && Number.isFinite(value),
        ),
      ).toBe(true);
      const magnitude = Math.sqrt(
        chunk.embedding.reduce((sum, value) => sum + value * value, 0),
      );
      expect(magnitude).toBeCloseTo(1, 4);
    }

    const refundSource = sourceRows.find(
      (source) => source.title === "Refund Policy",
    );
    expect(refundSource).toBeDefined();
    if (!refundSource) {
      throw new Error("Refund Policy source is missing");
    }

    const refundChunks = chunkRows
      .filter((chunk) => chunk.sourceId === refundSource.id)
      .sort((left, right) => left.ordinal - right.ordinal);
    const refundChunk = refundChunks[0];
    expect(refundChunk).toBeDefined();
    if (!refundChunk) {
      throw new Error("Refund Policy first chunk is missing");
    }
    expect(refundChunk.ordinal).toBe(0);
    expect(refundChunk.workspaceId).toBe(result.workspaceId);
    expect(refundChunk.content).toContain("30 days");

    const conversationRows = await active.db
      .select()
      .from(active.schema.conversations)
      .where(eq(active.schema.conversations.workspaceId, result.workspaceId));
    expect(conversationRows).toHaveLength(1);
    const conversation = conversationRows[0];
    expect(conversation?.id).toBe(result.conversationId);
    expect(conversation?.title).toBe(SEED_CONVERSATION_TITLE);

    const messageRows = await active.db
      .select()
      .from(active.schema.messages)
      .where(eq(active.schema.messages.conversationId, result.conversationId));
    expect(messageRows).toHaveLength(2);
    const orderedMessages = [...messageRows].sort(
      (left, right) =>
        left.createdAt.getTime() - right.createdAt.getTime() ||
        left.id.localeCompare(right.id),
    );
    const userMessage = orderedMessages[0];
    const assistantMessage = orderedMessages[1];
    expect(userMessage?.role).toBe("user");
    expect(assistantMessage?.role).toBe("assistant");
    if (!userMessage || !assistantMessage) {
      throw new Error("Seeded conversation messages are missing");
    }

    expect(userMessage.workspaceId).toBe(result.workspaceId);
    expect(userMessage.content).toBe(REFUND_QUESTION);
    expect(userMessage.citations).toEqual([]);
    expect(userMessage.retrievedChunkIds).toEqual([]);
    expect(userMessage.provider).toBeNull();
    expect(userMessage.model).toBeNull();
    expect(userMessage.inputTokens).toBeNull();
    expect(userMessage.outputTokens).toBeNull();

    const expectedSnippet = refundChunk.content.slice(0, 240);
    const expectedAnswer = `Based on the sources: [1] ${expectedSnippet}`;
    expect(assistantMessage.workspaceId).toBe(result.workspaceId);
    expect(assistantMessage.content).toBe(expectedAnswer);
    expect(
      assistantMessage.content.startsWith("Based on the sources: [1] "),
    ).toBe(true);
    expect(assistantMessage.content).toContain("[1]");
    expect(assistantMessage.provider).toBe("mock");
    expect(assistantMessage.model).toBe("mock-extractive-v1");
    expect(assistantMessage.inputTokens).toBeNull();
    expect(assistantMessage.outputTokens).toBeNull();
    expect(assistantMessage.retrievedChunkIds).toEqual([refundChunk.id]);
    expect(assistantMessage.citations.length).toBeGreaterThanOrEqual(1);
    expect(assistantMessage.citations).toEqual([
      {
        chunkId: refundChunk.id,
        sourceId: refundSource.id,
        sourceTitle: "Refund Policy",
        sourceUrl: null,
        snippet: expectedSnippet,
      },
    ]);
    expect(
      assistantMessage.createdAt.getTime() - userMessage.createdAt.getTime(),
    ).toBe(1);

    const citedChunkId = assistantMessage.citations[0]?.chunkId;
    expect(citedChunkId).toBeDefined();
    const [citedChunk] = await active.db
      .select()
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.id, citedChunkId ?? ""))
      .limit(1);
    expect(citedChunk).toBeDefined();
    expect(citedChunk?.workspaceId).toBe(result.workspaceId);
    expect(citedChunk?.sourceId).toBe(refundSource.id);
    const [citedSource] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, refundSource.id))
      .limit(1);
    expect(citedSource?.title).toBe("Refund Policy");

    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("is idempotent on repeat runs and reuses existing user, workspace, sources, chunks, and conversation", async () => {
    const active = requireContext();

    const firstResult = await active.seed.seedDatabase();
    const firstCounts = await snapshotCounts(active);

    const firstSourceRows = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.workspaceId, firstResult.workspaceId));
    const firstChunkRows = await active.db
      .select({ id: active.schema.chunks.id })
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.workspaceId, firstResult.workspaceId));
    const firstConversationRows = await active.db
      .select({ id: active.schema.conversations.id })
      .from(active.schema.conversations)
      .where(
        eq(active.schema.conversations.workspaceId, firstResult.workspaceId),
      );
    const firstMessageRows = await active.db
      .select({ id: active.schema.messages.id })
      .from(active.schema.messages)
      .where(eq(active.schema.messages.workspaceId, firstResult.workspaceId));

    const secondResult = await active.seed.seedDatabase();
    const secondCounts = await snapshotCounts(active);

    expect(secondCounts).toEqual(firstCounts);
    expect(firstCounts).toEqual({
      users: 1,
      workspaces: 1,
      sources: 8,
      chunks: firstCounts.chunks,
      conversations: 1,
      messages: 2,
      apiKeys: 1,
    });
    expect(firstResult.mcpKey).toMatch(API_KEY_PATTERN);
    expect(secondResult.mcpKey).toBeNull();
    expect(secondResult).toMatchObject({
      userId: firstResult.userId,
      workspaceId: firstResult.workspaceId,
      sourceCount: firstResult.sourceCount,
      conversationId: firstResult.conversationId,
    });

    const secondSourceRows = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.workspaceId, secondResult.workspaceId));
    expect(secondSourceRows).toHaveLength(8);
    expect(secondSourceRows.map((source) => source.id).sort()).toEqual(
      firstSourceRows.map((source) => source.id).sort(),
    );
    for (const source of secondSourceRows) {
      expect(source.status).toBe("ready");
      expect(source.chunkCount).toBeGreaterThan(0);
    }

    const secondChunkRows = await active.db
      .select({ id: active.schema.chunks.id })
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.workspaceId, secondResult.workspaceId));
    expect(secondChunkRows.map((chunk) => chunk.id).sort()).toEqual(
      firstChunkRows.map((chunk) => chunk.id).sort(),
    );

    const secondConversationRows = await active.db
      .select({ id: active.schema.conversations.id })
      .from(active.schema.conversations)
      .where(
        eq(active.schema.conversations.workspaceId, secondResult.workspaceId),
      );
    expect(secondConversationRows.map((row) => row.id)).toEqual(
      firstConversationRows.map((row) => row.id),
    );

    const secondMessageRows = await active.db
      .select({ id: active.schema.messages.id })
      .from(active.schema.messages)
      .where(eq(active.schema.messages.workspaceId, secondResult.workspaceId));
    expect(secondMessageRows.map((row) => row.id).sort()).toEqual(
      firstMessageRows.map((row) => row.id).sort(),
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("re-ingests an existing non-ready source without duplicating rows", async () => {
    const active = requireContext();
    const firstResult = await active.seed.seedDatabase();
    const firstCounts = await snapshotCounts(active);

    const [slaSource] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.title, "SLA"))
      .limit(1);
    expect(slaSource).toBeDefined();
    if (!slaSource) {
      throw new Error("SLA source is missing");
    }

    await active.db
      .delete(active.schema.chunks)
      .where(eq(active.schema.chunks.sourceId, slaSource.id));
    await active.db
      .update(active.schema.sources)
      .set({
        status: "failed",
        error: "simulated failure",
        chunkCount: 0,
        embeddingProvider: null,
        embeddingModel: null,
        readyAt: null,
      })
      .where(eq(active.schema.sources.id, slaSource.id));

    const secondResult = await active.seed.seedDatabase();
    const secondCounts = await snapshotCounts(active);

    expect(secondCounts).toEqual(firstCounts);
    expect(secondResult.mcpKey).toBeNull();
    expect(secondResult).toMatchObject({
      userId: firstResult.userId,
      workspaceId: firstResult.workspaceId,
      sourceCount: firstResult.sourceCount,
      conversationId: firstResult.conversationId,
    });

    const [restoredSource] = await active.db
      .select()
      .from(active.schema.sources)
      .where(eq(active.schema.sources.id, slaSource.id))
      .limit(1);
    expect(restoredSource).toBeDefined();
    expect(restoredSource?.status).toBe("ready");
    expect(restoredSource?.error).toBeNull();
    expect(restoredSource?.chunkCount).toBeGreaterThan(0);
    expect(restoredSource?.embeddingProvider).toBe("mock");
    expect(restoredSource?.embeddingModel).toBe("mock-hash-v1");

    const restoredChunks = await active.db
      .select()
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.sourceId, slaSource.id));
    expect(restoredChunks).toHaveLength(restoredSource?.chunkCount ?? 0);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("seeds one Demo MCP key, stores only prefix and hash, verifies it, and never reprints plaintext", async () => {
    const active = requireContext();

    const firstResult = await active.seed.seedDatabase();

    expect(firstResult.mcpKey).toMatch(API_KEY_PATTERN);
    const firstKey = firstResult.mcpKey;
    if (!firstKey) {
      throw new Error("Expected a demo MCP key on first seed");
    }

    const keyRows = await active.db
      .select()
      .from(active.schema.apiKeys)
      .where(eq(active.schema.apiKeys.workspaceId, firstResult.workspaceId));
    expect(keyRows).toHaveLength(1);
    const row = keyRows[0];
    expect(row).toBeDefined();
    if (!row) {
      throw new Error("Demo MCP key row is missing");
    }
    expect(row).toMatchObject({
      workspaceId: firstResult.workspaceId,
      name: DEMO_MCP_KEY_NAME,
      keyPrefix: firstKey.slice(0, 12),
      keyHash: active.keys.hashApiKey(firstKey),
      lastUsedAt: null,
      revokedAt: null,
    });
    expect(row.keyHash).toHaveLength(64);
    for (const value of Object.values(row)) {
      if (typeof value === "string") {
        expect(value).not.toContain(firstKey);
      }
    }

    const secondResult = await active.seed.seedDatabase();
    expect(secondResult.mcpKey).toBeNull();

    const rowsAfterSecondSeed = await active.db
      .select()
      .from(active.schema.apiKeys)
      .where(eq(active.schema.apiKeys.workspaceId, firstResult.workspaceId));
    expect(rowsAfterSecondSeed).toHaveLength(1);
    expect(rowsAfterSecondSeed[0]?.id).toBe(row.id);
    expect(rowsAfterSecondSeed[0]?.keyHash).toBe(row.keyHash);

    await expect(active.keys.verifyMcpApiKey(firstKey)).resolves.toBe(
      firstResult.workspaceId,
    );
    const [usedRow] = await active.db
      .select()
      .from(active.schema.apiKeys)
      .where(eq(active.schema.apiKeys.id, row.id))
      .limit(1);
    expect(usedRow?.lastUsedAt).toBeInstanceOf(Date);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
