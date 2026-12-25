// @vitest-environment node
import { createRouterClient, ORPCError, type RouterClient } from "@orpc/server";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import type * as AuthApi from "@/lib/auth";
import type * as WorkerApi from "@/lib/ingest/worker";
import type router from "@/orpc/router";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

type AppRouter = typeof router;
type ChatRouterClient = RouterClient<AppRouter>;

interface ChatRouterTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
  router: AppRouter;
  auth: typeof AuthApi.auth;
  worker: typeof WorkerApi;
}

interface SignedUpUser {
  id: string;
  email: string;
  headers: Headers;
}

type RawProcedure = (input: unknown) => Promise<unknown>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

const NO_READY_SOURCES_MESSAGE =
  "I couldn't find any ready sources for this question yet. Add a source or wait for ingestion to finish.";

const CONVERSATION_KEYS = ["createdAt", "id", "title", "updatedAt"];

let context: ChatRouterTestContext | undefined;

const requireContext = (): ChatRouterTestContext => {
  if (!context) {
    throw new Error("Chat router integration test context is not initialized");
  }
  return context;
};

const asRawProcedure = <TProcedure>(procedure: TProcedure): RawProcedure => {
  return procedure as unknown as RawProcedure;
};

const expectORPCError = async (
  promise: Promise<unknown>,
  code: string,
): Promise<ORPCError<string, unknown>> => {
  let caught: unknown;
  let rejected = false;

  try {
    await promise;
  } catch (error) {
    rejected = true;
    caught = error;
  }

  if (!rejected) {
    throw new Error(`Expected ORPCError with code ${code} but call succeeded`);
  }

  expect(caught).toBeInstanceOf(ORPCError);
  const orpcError = caught as ORPCError<string, unknown>;
  expect(orpcError.code).toBe(code);
  expect(orpcError).toBeInstanceOf(Error);
  return orpcError;
};

const createClient = (
  active: ChatRouterTestContext,
  headers: Headers,
): ChatRouterClient => {
  return createRouterClient(active.router, { context: { headers } });
};

const signUp = async (
  active: ChatRouterTestContext,
  email: string,
  name = "Chat Test User",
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
  active: ChatRouterTestContext,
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

const createPaste = async (
  client: ChatRouterClient,
  title: string,
  text: string,
): Promise<{ sourceId: string }> => {
  const created = await client.source.createPaste({ title, text });
  return { sourceId: created.id };
};

const getMessagesForConversation = async (
  active: ChatRouterTestContext,
  conversationId: string,
) => {
  return active.db
    .select()
    .from(active.schema.messages)
    .where(eq(active.schema.messages.conversationId, conversationId))
    .orderBy(
      asc(active.schema.messages.createdAt),
      asc(active.schema.messages.id),
    );
};

const getConversationRow = async (
  active: ChatRouterTestContext,
  conversationId: string,
) => {
  const [conversation] = await active.db
    .select()
    .from(active.schema.conversations)
    .where(eq(active.schema.conversations.id, conversationId))
    .limit(1);
  return conversation;
};

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const [dbModule, schemaModule, routerModule, authModule, workerModule] =
      await Promise.all([
        import("@/db"),
        import("@/db/schema"),
        import("@/orpc/router"),
        import("@/lib/auth"),
        import("@/lib/ingest/worker"),
      ]);

    context = {
      database,
      db: dbModule.db,
      schema: schemaModule,
      router: routerModule.default,
      auth: authModule.auth,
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

describe("chat authentication", () => {
  it("rejects missing or invalid session cookies for conversation and message procedures", async () => {
    const active = requireContext();
    const anonymous = createClient(active, new Headers());
    const invalidSession = createClient(
      active,
      new Headers({
        cookie: "better-auth.session_token=invalid-session-token",
      }),
    );
    const conversationId = crypto.randomUUID();

    for (const client of [anonymous, invalidSession]) {
      await expectORPCError(client.conversation.list({}), "UNAUTHORIZED");
      await expectORPCError(client.conversation.create({}), "UNAUTHORIZED");
      await expectORPCError(
        client.conversation.create({ title: "Title" }),
        "UNAUTHORIZED",
      );
      await expectORPCError(
        client.conversation.delete({ id: conversationId }),
        "UNAUTHORIZED",
      );
      await expectORPCError(
        client.conversation.get({ id: conversationId }),
        "UNAUTHORIZED",
      );
      await expectORPCError(
        client.message.send({ content: "Hello?" }),
        "UNAUTHORIZED",
      );
      await expectORPCError(
        client.message.send({ conversationId, content: "Hello?" }),
        "UNAUTHORIZED",
      );
    }
  });
});

describe("conversation procedures", () => {
  it("creates conversations with default or trimmed titles and allows duplicates in one workspace", async () => {
    const active = requireContext();
    const alice = await signUp(active, "conversation-create@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);

    const defaultConversation = await client.conversation.create({});
    const untitledConversation = await client.conversation.create();
    const titledConversation = await client.conversation.create({
      title: "  Refund Questions  ",
    });
    const duplicateTitle = await client.conversation.create({
      title: "Refund Questions",
    });

    expect(defaultConversation.id).toMatch(UUID_PATTERN);
    expect(untitledConversation.id).toMatch(UUID_PATTERN);
    expect(titledConversation.id).toMatch(UUID_PATTERN);
    expect(duplicateTitle.id).toMatch(UUID_PATTERN);
    expect(duplicateTitle.id).not.toBe(titledConversation.id);
    expect(defaultConversation.title).toBe("New chat");
    expect(untitledConversation.title).toBe("New chat");
    expect(titledConversation.title).toBe("Refund Questions");
    expect(duplicateTitle.title).toBe("Refund Questions");
    for (const conversation of [defaultConversation, titledConversation]) {
      expect(Object.keys(conversation).sort()).toEqual(CONVERSATION_KEYS);
      expect(conversation.createdAt).toBeInstanceOf(Date);
      expect(conversation.updatedAt).toBeInstanceOf(Date);
      const record = conversation as unknown as Record<string, unknown>;
      expect(record.workspaceId).toBeUndefined();
      expect(record.messages).toBeUndefined();
    }

    const rows = await active.db
      .select()
      .from(active.schema.conversations)
      .where(eq(active.schema.conversations.workspaceId, workspaceId));
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.title).sort()).toEqual(
      ["New chat", "New chat", "Refund Questions", "Refund Questions"].sort(),
    );
  });

  it("lists only the workspace conversations ordered by updatedAt desc with id desc tie-break", async () => {
    const active = requireContext();
    const alice = await signUp(active, "conversation-list@example.com");
    const bob = await signUp(active, "conversation-list-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);

    const oldConversation = await aliceClient.conversation.create({
      title: "Old",
    });
    const tieOne = await aliceClient.conversation.create({ title: "Tie One" });
    const tieTwo = await aliceClient.conversation.create({ title: "Tie Two" });
    const newest = await aliceClient.conversation.create({ title: "Newest" });
    await bobClient.conversation.create({ title: "Bob Conversation" });

    await active.db
      .update(active.schema.conversations)
      .set({ updatedAt: new Date("2026-01-01T00:00:00.000Z") })
      .where(eq(active.schema.conversations.id, oldConversation.id));
    await active.db
      .update(active.schema.conversations)
      .set({ updatedAt: new Date("2026-02-01T00:00:00.000Z") })
      .where(eq(active.schema.conversations.id, tieOne.id));
    await active.db
      .update(active.schema.conversations)
      .set({ updatedAt: new Date("2026-02-01T00:00:00.000Z") })
      .where(eq(active.schema.conversations.id, tieTwo.id));
    await active.db
      .update(active.schema.conversations)
      .set({ updatedAt: new Date("2026-03-01T00:00:00.000Z") })
      .where(eq(active.schema.conversations.id, newest.id));

    const [tiedFirst, tiedSecond] = [tieOne.id, tieTwo.id].sort(
      (left, right) => (left < right ? 1 : -1),
    );

    const listed = await aliceClient.conversation.list({});
    const listedWithoutInput = await aliceClient.conversation.list();
    expect(listedWithoutInput.map((conversation) => conversation.id)).toEqual(
      listed.map((conversation) => conversation.id),
    );
    expect(listed.map((conversation) => conversation.id)).toEqual([
      newest.id,
      tiedFirst,
      tiedSecond,
      oldConversation.id,
    ]);
    for (const conversation of listed) {
      expect(Object.keys(conversation).sort()).toEqual(CONVERSATION_KEYS);
      expect(conversation.createdAt).toBeInstanceOf(Date);
      expect(conversation.updatedAt).toBeInstanceOf(Date);
      const record = conversation as unknown as Record<string, unknown>;
      expect(record.workspaceId).toBeUndefined();
      expect(record.messages).toBeUndefined();
    }

    const bobListed = await bobClient.conversation.list({});
    expect(bobListed).toHaveLength(1);
    expect(bobListed[0]?.title).toBe("Bob Conversation");
  });

  it("deletes a conversation and cascades its messages while leaving other conversations and workspaces intact", async () => {
    const active = requireContext();
    const alice = await signUp(active, "conversation-delete@example.com");
    const bob = await signUp(active, "conversation-delete-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);

    const deleteTarget = await aliceClient.conversation.create({
      title: "Delete Target",
    });
    const keepTarget = await aliceClient.conversation.create({
      title: "Keep Target",
    });
    const bobConversation = await bobClient.conversation.create({
      title: "Bob Keep",
    });

    await aliceClient.message.send({
      conversationId: deleteTarget.id,
      content: "Question for deleted conversation?",
    });
    await aliceClient.message.send({
      conversationId: keepTarget.id,
      content: "Question for kept conversation?",
    });
    await bobClient.message.send({
      conversationId: bobConversation.id,
      content: "Question for Bob conversation?",
    });

    expect(
      await getMessagesForConversation(active, deleteTarget.id),
    ).toHaveLength(2);
    expect(
      await getMessagesForConversation(active, keepTarget.id),
    ).toHaveLength(2);
    expect(
      await getMessagesForConversation(active, bobConversation.id),
    ).toHaveLength(2);

    const deleted = await aliceClient.conversation.delete({
      id: deleteTarget.id,
    });
    expect(deleted).toEqual({ success: true });
    expect(Object.keys(deleted)).toEqual(["success"]);

    expect(await getConversationRow(active, deleteTarget.id)).toBeUndefined();
    expect(await getMessagesForConversation(active, deleteTarget.id)).toEqual(
      [],
    );
    expect(await getConversationRow(active, keepTarget.id)).toBeDefined();
    expect(
      await getMessagesForConversation(active, keepTarget.id),
    ).toHaveLength(2);
    expect(await getConversationRow(active, bobConversation.id)).toBeDefined();
    expect(
      await getMessagesForConversation(active, bobConversation.id),
    ).toHaveLength(2);

    const repeated = await expectORPCError(
      aliceClient.conversation.delete({ id: deleteTarget.id }),
      "NOT_FOUND",
    );
    expect(repeated.message).toBe("Conversation not found");
    const missing = await expectORPCError(
      aliceClient.conversation.delete({ id: crypto.randomUUID() }),
      "NOT_FOUND",
    );
    expect(missing.message).toBe("Conversation not found");

    const aliceRemaining = await aliceClient.conversation.list({});
    expect(aliceRemaining.map((conversation) => conversation.id)).toEqual([
      keepTarget.id,
    ]);
  });

  it("returns NOT_FOUND for cross-workspace conversation delete and message send without writing", async () => {
    const active = requireContext();
    const alice = await signUp(
      active,
      "conversation-isolation-alice@example.com",
    );
    const bob = await signUp(active, "conversation-isolation-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);

    const aliceConversation = await aliceClient.conversation.create({
      title: "Alice Conversation",
    });
    await aliceClient.message.send({
      conversationId: aliceConversation.id,
      content: "Alice private question?",
    });

    expect(await bobClient.conversation.list({})).toEqual([]);

    const crossSend = await expectORPCError(
      bobClient.message.send({
        conversationId: aliceConversation.id,
        content: "Bob trying to write?",
      }),
      "NOT_FOUND",
    );
    expect(crossSend.message).toBe("Conversation not found");
    expect(
      await getMessagesForConversation(active, aliceConversation.id),
    ).toHaveLength(2);
    expect(await bobClient.conversation.list({})).toEqual([]);

    const crossDelete = await expectORPCError(
      bobClient.conversation.delete({ id: aliceConversation.id }),
      "NOT_FOUND",
    );
    expect(crossDelete.message).toBe("Conversation not found");
    expect(
      await getConversationRow(active, aliceConversation.id),
    ).toBeDefined();
    expect(
      await getMessagesForConversation(active, aliceConversation.id),
    ).toHaveLength(2);

    const missingBobSend = await expectORPCError(
      bobClient.message.send({
        conversationId: crypto.randomUUID(),
        content: "Missing conversation?",
      }),
      "NOT_FOUND",
    );
    expect(missingBobSend.message).toBe("Conversation not found");

    const missingAliceSend = await expectORPCError(
      aliceClient.message.send({
        conversationId: crypto.randomUUID(),
        content: "Missing conversation?",
      }),
      "NOT_FOUND",
    );
    expect(missingAliceSend.message).toBe("Conversation not found");
    expect(
      await getMessagesForConversation(active, aliceConversation.id),
    ).toHaveLength(2);
    const aliceConversations = await aliceClient.conversation.list({});
    expect(aliceConversations.map((conversation) => conversation.id)).toEqual([
      aliceConversation.id,
    ]);
  });
});

describe("conversation.get", () => {
  it("returns the workspace conversation with messages ordered by createdAt then id including citations and provider metadata", async () => {
    const active = requireContext();
    const alice = await signUp(active, "conversation-get@example.com");
    const client = createClient(active, alice.headers);
    const sourceText =
      "Customers can request a refund within 30 days of purchase. Refunds are issued to the original payment method.";
    const source = await createPaste(client, "Refund Policy", sourceText);
    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);
    const [realChunk] = await active.db
      .select()
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.sourceId, source.sourceId));
    if (!realChunk) {
      throw new Error("Expected one ingested chunk");
    }

    const first = await client.message.send({
      content: "How long do customers have to request a refund?",
    });
    const second = await client.message.send({
      conversationId: first.conversation.id,
      content: "Which payment method receives the refund?",
    });

    const firstUserAt = new Date("2026-01-01T00:00:00.000Z");
    const secondUserAt = new Date("2026-01-01T00:00:01.000Z");
    const assistantAt = new Date("2026-01-01T00:00:02.000Z");
    await active.db
      .update(active.schema.messages)
      .set({ createdAt: firstUserAt })
      .where(eq(active.schema.messages.id, first.userMessage.id));
    await active.db
      .update(active.schema.messages)
      .set({ createdAt: secondUserAt })
      .where(eq(active.schema.messages.id, second.userMessage.id));
    await active.db
      .update(active.schema.messages)
      .set({ createdAt: assistantAt })
      .where(eq(active.schema.messages.id, first.assistantMessage.id));
    await active.db
      .update(active.schema.messages)
      .set({ createdAt: assistantAt })
      .where(eq(active.schema.messages.id, second.assistantMessage.id));

    const [assistantFirst, assistantSecond] = [
      first.assistantMessage.id,
      second.assistantMessage.id,
    ].sort((left, right) => (left < right ? -1 : 1));

    const detail = await client.conversation.get({
      id: first.conversation.id,
    });

    expect(Object.keys(detail).sort()).toEqual(["conversation", "messages"]);
    expect(Object.keys(detail.conversation).sort()).toEqual(CONVERSATION_KEYS);
    expect(detail.conversation).toMatchObject({
      id: first.conversation.id,
      title: second.conversation.title,
    });
    expect(detail.conversation.createdAt).toBeInstanceOf(Date);
    expect(detail.conversation.updatedAt).toBeInstanceOf(Date);
    expect(detail.conversation).toEqual(
      await getConversationRow(active, first.conversation.id).then((row) => {
        if (!row) {
          throw new Error("Expected conversation row");
        }
        return {
          id: row.id,
          title: row.title,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        };
      }),
    );

    expect(detail.messages.map((message) => message.id)).toEqual([
      first.userMessage.id,
      second.userMessage.id,
      assistantFirst,
      assistantSecond,
    ]);
    expect(detail.messages).toEqual(
      await getMessagesForConversation(active, first.conversation.id),
    );

    const userMessage = detail.messages[0];
    expect(userMessage).toMatchObject({
      conversationId: first.conversation.id,
      role: "user",
      content: "How long do customers have to request a refund?",
      citations: [],
      retrievedChunkIds: [],
      provider: null,
      model: null,
      inputTokens: null,
      outputTokens: null,
    });

    const assistantMessage = detail.messages.find(
      (message) => message.id === first.assistantMessage.id,
    );
    expect(assistantMessage).toMatchObject({
      role: "assistant",
      content: `Based on the sources: [1] ${sourceText}`,
      retrievedChunkIds: [realChunk.id],
      provider: "mock",
      model: "mock-extractive-v1",
    });
    expect(assistantMessage?.citations).toEqual([
      {
        chunkId: realChunk.id,
        sourceId: source.sourceId,
        sourceTitle: "Refund Policy",
        sourceUrl: null,
        snippet: realChunk.content.slice(0, 240),
      },
    ]);
    expect(assistantMessage?.inputTokens).toEqual(expect.any(Number));
    expect(assistantMessage?.outputTokens).toEqual(expect.any(Number));
  });

  it("returns an empty message list for a conversation without messages", async () => {
    const active = requireContext();
    const alice = await signUp(active, "conversation-get-empty@example.com");
    const client = createClient(active, alice.headers);
    const created = await client.conversation.create({ title: "Empty chat" });

    const detail = await client.conversation.get({ id: created.id });

    expect(detail.conversation).toEqual(created);
    expect(detail.messages).toEqual([]);
  });

  it("returns NOT_FOUND for cross-workspace and missing conversations", async () => {
    const active = requireContext();
    const alice = await signUp(active, "conversation-get-alice@example.com");
    const bob = await signUp(active, "conversation-get-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);

    const aliceConversation = await aliceClient.conversation.create({
      title: "Alice Private",
    });
    await aliceClient.message.send({
      conversationId: aliceConversation.id,
      content: "Alice private question?",
    });

    const cross = await expectORPCError(
      bobClient.conversation.get({ id: aliceConversation.id }),
      "NOT_FOUND",
    );
    expect(cross.message).toBe("Conversation not found");

    const missing = await expectORPCError(
      aliceClient.conversation.get({ id: crypto.randomUUID() }),
      "NOT_FOUND",
    );
    expect(missing.message).toBe("Conversation not found");

    const bobMissing = await expectORPCError(
      bobClient.conversation.get({ id: crypto.randomUUID() }),
      "NOT_FOUND",
    );
    expect(bobMissing.message).toBe("Conversation not found");

    expect(
      await getConversationRow(active, aliceConversation.id),
    ).toBeDefined();
    expect(
      await getMessagesForConversation(active, aliceConversation.id),
    ).toHaveLength(2);
  });

  it("rejects missing or invalid conversation ids", async () => {
    const active = requireContext();
    const alice = await signUp(
      active,
      "conversation-get-validation@example.com",
    );
    const client = createClient(active, alice.headers);
    const rawGet = asRawProcedure(client.conversation.get);

    await expectORPCError(
      client.conversation.get({ id: "not-a-uuid" }),
      "BAD_REQUEST",
    );
    await expectORPCError(rawGet({}), "BAD_REQUEST");
    await expectORPCError(rawGet(undefined), "BAD_REQUEST");
    await expectORPCError(rawGet({ id: null }), "BAD_REQUEST");
  });
});

describe("message.send", () => {
  it("persists a cited answer from a real ingested source and creates the conversation when omitted", async () => {
    const active = requireContext();
    const alice = await signUp(active, "message-happy@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);
    const sourceText =
      "Customers can request a refund within 30 days of purchase. Refunds are issued to the original payment method.";
    const source = await createPaste(client, "Refund Policy", sourceText);
    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);

    const chunkRows = await active.db
      .select()
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.sourceId, source.sourceId));
    expect(chunkRows).toHaveLength(1);
    const realChunk = chunkRows[0];
    if (!realChunk) {
      throw new Error("Expected one ingested chunk");
    }

    const question = "How long do customers have to request a refund?";
    const response = await client.message.send({ content: question });

    expect(Object.keys(response).sort()).toEqual([
      "assistantMessage",
      "conversation",
      "userMessage",
    ]);
    expect(response.conversation.id).toMatch(UUID_PATTERN);
    expect(response.conversation.title).toBe(question);
    expect(response.conversation.title.length).toBeLessThanOrEqual(60);
    expect(response.conversation.workspaceId).toBe(workspaceId);
    expect(response.conversation.createdAt).toBeInstanceOf(Date);
    expect(response.conversation.updatedAt).toBeInstanceOf(Date);

    expect(response.userMessage).toMatchObject({
      conversationId: response.conversation.id,
      workspaceId,
      role: "user",
      content: question,
      citations: [],
      retrievedChunkIds: [],
      provider: null,
      model: null,
      inputTokens: null,
      outputTokens: null,
    });
    expect(response.userMessage.id).toMatch(UUID_PATTERN);
    expect(response.userMessage.createdAt).toBeInstanceOf(Date);

    expect(response.assistantMessage).toMatchObject({
      conversationId: response.conversation.id,
      workspaceId,
      role: "assistant",
      content: `Based on the sources: [1] ${sourceText}`,
      retrievedChunkIds: [realChunk.id],
      provider: "mock",
      model: "mock-extractive-v1",
    });
    expect(response.assistantMessage.id).toMatch(UUID_PATTERN);
    expect(
      response.assistantMessage.createdAt.getTime(),
    ).toBeGreaterThanOrEqual(response.userMessage.createdAt.getTime());
    expect(response.assistantMessage.citations).toEqual([
      {
        chunkId: realChunk.id,
        sourceId: source.sourceId,
        sourceTitle: "Refund Policy",
        sourceUrl: null,
        snippet: realChunk.content.slice(0, 240),
      },
    ]);
    expect(response.assistantMessage.inputTokens).toEqual(expect.any(Number));
    expect(response.assistantMessage.outputTokens).toEqual(expect.any(Number));
    expect(Number.isInteger(response.assistantMessage.inputTokens)).toBe(true);
    expect(Number.isInteger(response.assistantMessage.outputTokens)).toBe(true);
    expect(response.assistantMessage.inputTokens).toBeGreaterThan(0);
    expect(response.assistantMessage.outputTokens).toBeGreaterThan(0);

    const dbConversation = await getConversationRow(
      active,
      response.conversation.id,
    );
    const dbMessages = await getMessagesForConversation(
      active,
      response.conversation.id,
    );
    expect(dbMessages).toHaveLength(2);
    expect(dbMessages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
    ]);
    expect(response.conversation).toEqual(dbConversation);
    expect(response.userMessage).toEqual(dbMessages[0]);
    expect(response.assistantMessage).toEqual(dbMessages[1]);

    const citedChunks = await active.db
      .select()
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.id, realChunk.id));
    expect(citedChunks).toHaveLength(1);
    expect(citedChunks[0]?.workspaceId).toBe(workspaceId);
    expect(citedChunks[0]?.sourceId).toBe(source.sourceId);

    const listed = await client.conversation.list({});
    expect(listed.map((conversation) => conversation.id)).toContain(
      response.conversation.id,
    );
    const listedConversation = listed.find(
      (conversation) => conversation.id === response.conversation.id,
    );
    expect(listedConversation?.title).toBe(question);
  });

  it("keeps the title on later messages, appends messages in order, and touches updatedAt", async () => {
    const active = requireContext();
    const alice = await signUp(active, "message-second@example.com");
    const client = createClient(active, alice.headers);
    const sourceText =
      "Customers can request a refund within 30 days. Support replies within two business days.";
    const source = await createPaste(client, "Refund Policy", sourceText);
    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);
    const [realChunk] = await active.db
      .select()
      .from(active.schema.chunks)
      .where(eq(active.schema.chunks.sourceId, source.sourceId));
    if (!realChunk) {
      throw new Error("Expected one ingested chunk");
    }

    const firstQuestion = "How long do customers have to request a refund?";
    const first = await client.message.send({ content: firstQuestion });
    const oldUpdatedAt = new Date("2026-01-01T00:00:00.000Z");
    await active.db
      .update(active.schema.conversations)
      .set({ updatedAt: oldUpdatedAt })
      .where(eq(active.schema.conversations.id, first.conversation.id));

    const second = await client.message.send({
      conversationId: first.conversation.id,
      content: "What about support response time?",
    });

    expect(second.conversation.id).toBe(first.conversation.id);
    expect(second.conversation.title).toBe(firstQuestion);
    expect(second.conversation.createdAt).toEqual(first.conversation.createdAt);
    expect(second.conversation.updatedAt.getTime()).toBeGreaterThan(
      oldUpdatedAt.getTime(),
    );
    expect(second.userMessage.content).toBe(
      "What about support response time?",
    );
    expect(second.userMessage.citations).toEqual([]);
    expect(second.userMessage.retrievedChunkIds).toEqual([]);
    expect(second.assistantMessage.content).toContain("Based on the sources:");
    expect(second.assistantMessage.provider).toBe("mock");
    expect(second.assistantMessage.model).toBe("mock-extractive-v1");
    expect(second.assistantMessage.retrievedChunkIds).toEqual([realChunk.id]);
    expect(
      second.assistantMessage.citations.map((citation) => citation.chunkId),
    ).toEqual([realChunk.id]);

    const dbMessages = await getMessagesForConversation(
      active,
      first.conversation.id,
    );
    expect(dbMessages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
    ]);
    expect(dbMessages.map((message) => message.content)).toEqual([
      first.userMessage.content,
      first.assistantMessage.content,
      second.userMessage.content,
      second.assistantMessage.content,
    ]);
    expect(second.userMessage).toEqual(dbMessages[2]);
    expect(second.assistantMessage).toEqual(dbMessages[3]);
    expect(second.conversation).toEqual(
      await getConversationRow(active, first.conversation.id),
    );
  });

  it("sets the title of an existing empty conversation from its first question", async () => {
    const active = requireContext();
    const alice = await signUp(
      active,
      "message-empty-conversation@example.com",
    );
    const client = createClient(active, alice.headers);
    const existing = await client.conversation.create({
      title: "Placeholder",
    });
    const question =
      "How do customers request a refund and how many business days does it take to arrive?";
    const expectedTitle = question.slice(0, 60).trim();
    expect(expectedTitle).toHaveLength(60);

    const sent = await client.message.send({
      conversationId: existing.id,
      content: question,
    });

    expect(sent.conversation.id).toBe(existing.id);
    expect(sent.conversation.title).toBe(expectedTitle);
    expect(sent.conversation.title).toHaveLength(60);
    expect(sent.assistantMessage.content).toBe(NO_READY_SOURCES_MESSAGE);
    expect(await getConversationRow(active, existing.id)).toEqual(
      sent.conversation,
    );
    expect(await getMessagesForConversation(active, existing.id)).toHaveLength(
      2,
    );
  });

  it("persists both messages with the fixed answer and no provider metadata when no sources are ready", async () => {
    const active = requireContext();
    const bob = await signUp(active, "message-no-sources@example.com");
    const client = createClient(active, bob.headers);
    const workspaceId = await getWorkspaceIdForUser(active, bob.id);
    const question = "How do I reset two factor authentication?";

    const response = await client.message.send({ content: question });

    expect(response.conversation.title).toBe(question);
    expect(response.conversation.workspaceId).toBe(workspaceId);
    expect(response.userMessage).toMatchObject({
      role: "user",
      content: question,
      citations: [],
      retrievedChunkIds: [],
      provider: null,
      model: null,
      inputTokens: null,
      outputTokens: null,
    });
    expect(response.assistantMessage).toMatchObject({
      role: "assistant",
      content: NO_READY_SOURCES_MESSAGE,
      citations: [],
      retrievedChunkIds: [],
      provider: null,
      model: null,
      inputTokens: null,
      outputTokens: null,
    });

    const dbMessages = await getMessagesForConversation(
      active,
      response.conversation.id,
    );
    expect(dbMessages).toHaveLength(2);
    expect(dbMessages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
    ]);
    expect(response.conversation).toEqual(
      await getConversationRow(active, response.conversation.id),
    );
    expect(response.userMessage).toEqual(dbMessages[0]);
    expect(response.assistantMessage).toEqual(dbMessages[1]);
    expect(dbMessages[1]?.content).toBe(NO_READY_SOURCES_MESSAGE);
  });

  it("rejects invalid conversation, message, and title inputs while allowing exact length boundaries", async () => {
    const active = requireContext();
    const alice = await signUp(active, "message-validation@example.com");
    const client = createClient(active, alice.headers);
    const rawCreate = asRawProcedure(client.conversation.create);
    const rawSend = asRawProcedure(client.message.send);
    const rawDelete = asRawProcedure(client.conversation.delete);

    const invalidCreateInputs: unknown[] = [
      { title: "" },
      { title: "   " },
      { title: "t".repeat(201) },
      { title: 123 },
      { title: null },
    ];
    for (const input of invalidCreateInputs) {
      await expectORPCError(rawCreate(input), "BAD_REQUEST");
    }

    await expectORPCError(
      client.conversation.delete({ id: "not-a-uuid" }),
      "BAD_REQUEST",
    );
    await expectORPCError(rawDelete({}), "BAD_REQUEST");
    await expectORPCError(rawDelete(undefined), "BAD_REQUEST");

    const invalidSendInputs: unknown[] = [
      {},
      { content: "" },
      { content: "   " },
      { content: "a".repeat(4001) },
      { content: 123 },
      { content: null },
      { conversationId: "not-a-uuid", content: "Valid question" },
      { conversationId: crypto.randomUUID(), content: "   " },
    ];
    for (const input of invalidSendInputs) {
      await expectORPCError(rawSend(input), "BAD_REQUEST");
    }

    expect(
      await active.db
        .select()
        .from(active.schema.conversations)
        .where(
          eq(
            active.schema.conversations.workspaceId,
            await getWorkspaceIdForUser(active, alice.id),
          ),
        ),
    ).toEqual([]);

    const boundaryTitle = "t".repeat(200);
    const created = await client.conversation.create({ title: boundaryTitle });
    expect(created.title).toBe(boundaryTitle);

    const boundaryContent = "q".repeat(4000);
    const sent = await client.message.send({ content: boundaryContent });
    expect(sent.userMessage.content).toBe(boundaryContent);
    expect(sent.conversation.title).toBe("q".repeat(60));
    expect(sent.conversation.title).toHaveLength(60);
    expect(sent.assistantMessage.content).toBe(NO_READY_SOURCES_MESSAGE);
  });
});
