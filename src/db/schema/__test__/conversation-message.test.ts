// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  expectDatabaseError,
  initializeSchemaTestContext,
  listColumnDefinitions,
  listEnumLabels,
  listIndexes,
  requireSchemaTestContext,
  type SchemaTestContext,
} from "./schema-test-helpers";

type DatabaseClient = SchemaTestContext["db"];
type SchemaModule = SchemaTestContext["schema"];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

let context: SchemaTestContext | undefined;

const createWorkspace = async (
  db: DatabaseClient,
  schema: SchemaModule,
  email: string,
): Promise<{ userId: string; workspaceId: string }> => {
  const [insertedUser] = await db
    .insert(schema.user)
    .values({
      id: crypto.randomUUID(),
      name: "Schema Test User",
      email,
    })
    .returning();

  if (!insertedUser) {
    throw new Error("Failed to insert test user");
  }

  const [workspace] = await db
    .insert(schema.workspaces)
    .values({ ownerUserId: insertedUser.id })
    .returning();

  if (!workspace) {
    throw new Error("Failed to insert test workspace");
  }

  return { userId: insertedUser.id, workspaceId: workspace.id };
};

const createConversation = async (
  db: DatabaseClient,
  schema: SchemaModule,
  workspaceId: string,
  title: string,
): Promise<{ id: string }> => {
  const [conversation] = await db
    .insert(schema.conversations)
    .values({ workspaceId, title })
    .returning();

  if (!conversation) {
    throw new Error("Failed to insert test conversation");
  }

  return { id: conversation.id };
};

beforeAll(async () => {
  context = await initializeSchemaTestContext();
});

beforeEach(async () => {
  await requireSchemaTestContext(context).database.reset();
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

describe("conversations schema", () => {
  it("defines the required columns, nullability, and defaults", async () => {
    const { db } = requireSchemaTestContext(context);

    const columns = await listColumnDefinitions(db, "public.conversations");

    expect(columns).toEqual([
      { columnName: "id", type: "uuid", notNull: true, defaultValue: null },
      {
        columnName: "workspace_id",
        type: "uuid",
        notNull: true,
        defaultValue: null,
      },
      { columnName: "title", type: "text", notNull: true, defaultValue: null },
      {
        columnName: "created_at",
        type: "timestamp with time zone",
        notNull: true,
        defaultValue: "now()",
      },
      {
        columnName: "updated_at",
        type: "timestamp with time zone",
        notNull: true,
        defaultValue: "now()",
      },
    ]);
  });

  it("applies application UUID and timestamp defaults and requires a title", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "conversation-defaults@example.com",
    );

    const [created] = await db
      .insert(schema.conversations)
      .values({ workspaceId, title: "Refund window" })
      .returning();
    const [second] = await db
      .insert(schema.conversations)
      .values({ workspaceId, title: "Second thread" })
      .returning();

    expect(created).toBeDefined();
    expect(created?.id).toMatch(UUID_PATTERN);
    expect(second?.id).toMatch(UUID_PATTERN);
    expect(created?.id).not.toBe(second?.id);
    expect(created?.workspaceId).toBe(workspaceId);
    expect(created?.title).toBe("Refund window");
    expect(created?.createdAt).toBeInstanceOf(Date);
    expect(created?.updatedAt).toBeInstanceOf(Date);

    await expectDatabaseError(
      db.$client.query(
        `INSERT INTO public.conversations (id, workspace_id)
         VALUES ($1, $2)`,
        [crypto.randomUUID(), workspaceId],
      ),
      /null value in column "title"/,
    );

    await expectDatabaseError(
      db.$client.query(
        `INSERT INTO public.conversations (id, workspace_id, title)
         VALUES ($1, $2, NULL)`,
        [crypto.randomUUID(), workspaceId],
      ),
      /null value in column "title"/,
    );
  });

  it("enforces the workspace foreign key and cascades workspace deletion", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "conversation-ownership@example.com",
    );

    await expectDatabaseError(
      db.insert(schema.conversations).values({
        workspaceId: crypto.randomUUID(),
        title: "Orphan conversation",
      }),
      /violates foreign key constraint/,
    );

    const [conversation] = await db
      .insert(schema.conversations)
      .values({ workspaceId, title: "Cascade conversation" })
      .returning();

    expect(conversation).toBeDefined();

    await db
      .delete(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId));

    const remaining = await db
      .select()
      .from(schema.conversations)
      .where(
        eq(schema.conversations.id, conversation?.id ?? crypto.randomUUID()),
      );
    expect(remaining).toHaveLength(0);
  });

  it("defines the workspace updated_at descending index", async () => {
    const { db } = requireSchemaTestContext(context);

    const indexes = await listIndexes(db, "conversations");

    expect(indexes.map(({ indexName }) => indexName)).toEqual([
      "conversations_pkey",
      "conversations_workspace_updated_at_idx",
    ]);

    const updatedAtIndex = indexes.find(
      ({ indexName }) => indexName === "conversations_workspace_updated_at_idx",
    );
    expect(updatedAtIndex).toMatchObject({
      method: "btree",
      isUnique: false,
      isPrimary: false,
      predicate: null,
    });
    expect(updatedAtIndex?.definition).toBe(
      "CREATE INDEX conversations_workspace_updated_at_idx ON public.conversations USING btree (workspace_id, updated_at DESC NULLS LAST)",
    );
  });
});

describe("messages schema", () => {
  it("defines the required columns, nullability, and jsonb defaults", async () => {
    const { db } = requireSchemaTestContext(context);

    const columns = await listColumnDefinitions(db, "public.messages");

    expect(columns).toEqual([
      { columnName: "id", type: "uuid", notNull: true, defaultValue: null },
      {
        columnName: "conversation_id",
        type: "uuid",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "workspace_id",
        type: "uuid",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "role",
        type: "message_role",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "content",
        type: "text",
        notNull: true,
        defaultValue: null,
      },
      {
        columnName: "citations",
        type: "jsonb",
        notNull: true,
        defaultValue: "'[]'::jsonb",
      },
      {
        columnName: "retrieved_chunk_ids",
        type: "jsonb",
        notNull: true,
        defaultValue: "'[]'::jsonb",
      },
      {
        columnName: "provider",
        type: "text",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "model",
        type: "text",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "input_tokens",
        type: "integer",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "output_tokens",
        type: "integer",
        notNull: false,
        defaultValue: null,
      },
      {
        columnName: "created_at",
        type: "timestamp with time zone",
        notNull: true,
        defaultValue: "now()",
      },
    ]);
  });

  it("defines the message_role enum in order and rejects invalid roles", async () => {
    const { db, schema } = requireSchemaTestContext(context);

    expect(await listEnumLabels(db, "message_role")).toEqual([
      "user",
      "assistant",
    ]);

    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "message-enum@example.com",
    );
    const conversation = await createConversation(
      db,
      schema,
      workspaceId,
      "Invalid role",
    );

    await expectDatabaseError(
      db.$client.query(
        `INSERT INTO public.messages
           (id, conversation_id, workspace_id, role, content)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          crypto.randomUUID(),
          conversation.id,
          workspaceId,
          "system",
          "Invalid role message",
        ],
      ),
      /invalid input value for enum message_role/,
    );
  });

  it("applies defaults, preserves jsonb payloads, and persists nullable metadata", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "message-defaults@example.com",
    );
    const conversation = await createConversation(
      db,
      schema,
      workspaceId,
      "Refund window",
    );

    const [userMessage] = await db
      .insert(schema.messages)
      .values({
        conversationId: conversation.id,
        workspaceId,
        role: "user",
        content: "How long do customers have to request a refund?",
      })
      .returning();

    expect(userMessage).toBeDefined();
    expect(userMessage?.id).toMatch(UUID_PATTERN);
    expect(userMessage?.conversationId).toBe(conversation.id);
    expect(userMessage?.workspaceId).toBe(workspaceId);
    expect(userMessage?.role).toBe("user");
    expect(userMessage?.content).toBe(
      "How long do customers have to request a refund?",
    );
    expect(userMessage?.citations).toEqual([]);
    expect(userMessage?.retrievedChunkIds).toEqual([]);
    expect(userMessage?.provider).toBeNull();
    expect(userMessage?.model).toBeNull();
    expect(userMessage?.inputTokens).toBeNull();
    expect(userMessage?.outputTokens).toBeNull();
    expect(userMessage?.createdAt).toBeInstanceOf(Date);
    expect(Array.isArray(userMessage?.citations)).toBe(true);
    expect(Array.isArray(userMessage?.retrievedChunkIds)).toBe(true);

    const chunkId = crypto.randomUUID();
    const sourceId = crypto.randomUUID();
    const citations = [
      {
        chunkId,
        sourceId,
        sourceTitle: "Refund Policy",
        sourceUrl: "https://example.com/refunds",
        snippet: "Customers can request a refund within 30 days of purchase.",
      },
      {
        chunkId: crypto.randomUUID(),
        sourceId: crypto.randomUUID(),
        sourceTitle: "Support Hours",
        sourceUrl: null,
        snippet: "Support is available on weekdays.",
      },
    ];
    const retrievedChunkIds = [chunkId, crypto.randomUUID()];

    const [assistantMessage] = await db
      .insert(schema.messages)
      .values({
        conversationId: conversation.id,
        workspaceId,
        role: "assistant",
        content: "Customers have 30 days to request a refund [1].",
        citations,
        retrievedChunkIds,
        provider: "mock",
        model: "mock-extractive-v1",
        inputTokens: 128,
        outputTokens: 24,
      })
      .returning();

    expect(assistantMessage).toBeDefined();
    expect(assistantMessage?.id).toMatch(UUID_PATTERN);
    expect(assistantMessage?.id).not.toBe(userMessage?.id);
    expect(assistantMessage?.conversationId).toBe(conversation.id);
    expect(assistantMessage?.workspaceId).toBe(workspaceId);
    expect(assistantMessage?.role).toBe("assistant");
    expect(assistantMessage?.citations).toEqual(citations);
    expect(assistantMessage?.retrievedChunkIds).toEqual(retrievedChunkIds);
    expect(assistantMessage?.provider).toBe("mock");
    expect(assistantMessage?.model).toBe("mock-extractive-v1");
    expect(assistantMessage?.inputTokens).toBe(128);
    expect(assistantMessage?.outputTokens).toBe(24);
    expect(assistantMessage?.createdAt).toBeInstanceOf(Date);

    const persisted = await db
      .select({
        citations: schema.messages.citations,
        retrievedChunkIds: schema.messages.retrievedChunkIds,
      })
      .from(schema.messages)
      .where(
        eq(schema.messages.id, assistantMessage?.id ?? crypto.randomUUID()),
      );
    expect(persisted).toEqual([{ citations, retrievedChunkIds }]);

    const jsonbTypes = await db.$client.query<{
      citationsType: string;
      citationsLength: number;
      retrievedType: string;
      retrievedLength: number;
    }>(
      `SELECT jsonb_typeof(citations) AS "citationsType",
              jsonb_array_length(citations) AS "citationsLength",
              jsonb_typeof(retrieved_chunk_ids) AS "retrievedType",
              jsonb_array_length(retrieved_chunk_ids) AS "retrievedLength"
       FROM public.messages
       WHERE id = $1`,
      [assistantMessage?.id],
    );
    expect(jsonbTypes.rows).toEqual([
      {
        citationsType: "array",
        citationsLength: 2,
        retrievedType: "array",
        retrievedLength: 2,
      },
    ]);

    const defaultJsonbTypes = await db.$client.query<{
      citationsType: string;
      citationsLength: number;
      retrievedType: string;
      retrievedLength: number;
    }>(
      `SELECT jsonb_typeof(citations) AS "citationsType",
              jsonb_array_length(citations) AS "citationsLength",
              jsonb_typeof(retrieved_chunk_ids) AS "retrievedType",
              jsonb_array_length(retrieved_chunk_ids) AS "retrievedLength"
       FROM public.messages
       WHERE id = $1`,
      [userMessage?.id],
    );
    expect(defaultJsonbTypes.rows).toEqual([
      {
        citationsType: "array",
        citationsLength: 0,
        retrievedType: "array",
        retrievedLength: 0,
      },
    ]);
  });

  it("requires content and non-null conversation/workspace foreign keys", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "message-constraints@example.com",
    );
    const conversation = await createConversation(
      db,
      schema,
      workspaceId,
      "Constraints",
    );

    await expectDatabaseError(
      db.$client.query(
        `INSERT INTO public.messages
           (id, conversation_id, workspace_id, role)
         VALUES ($1, $2, $3, $4)`,
        [crypto.randomUUID(), conversation.id, workspaceId, "user"],
      ),
      /null value in column "content"/,
    );

    await expectDatabaseError(
      db.insert(schema.messages).values({
        conversationId: crypto.randomUUID(),
        workspaceId,
        role: "user",
        content: "Orphan conversation",
      }),
      /violates foreign key constraint/,
    );

    await expectDatabaseError(
      db.insert(schema.messages).values({
        conversationId: conversation.id,
        workspaceId: crypto.randomUUID(),
        role: "user",
        content: "Orphan workspace",
      }),
      /violates foreign key constraint/,
    );
  });

  it("cascades conversation deletion to its messages only", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const { workspaceId } = await createWorkspace(
      db,
      schema,
      "message-conversation-cascade@example.com",
    );
    const firstConversation = await createConversation(
      db,
      schema,
      workspaceId,
      "First conversation",
    );
    const secondConversation = await createConversation(
      db,
      schema,
      workspaceId,
      "Second conversation",
    );

    const [firstMessage] = await db
      .insert(schema.messages)
      .values({
        conversationId: firstConversation.id,
        workspaceId,
        role: "user",
        content: "Removed with first conversation",
      })
      .returning();
    const [secondMessage] = await db
      .insert(schema.messages)
      .values({
        conversationId: secondConversation.id,
        workspaceId,
        role: "assistant",
        content: "Retained with second conversation",
      })
      .returning();

    expect(firstMessage).toBeDefined();
    expect(secondMessage).toBeDefined();

    await db
      .delete(schema.conversations)
      .where(eq(schema.conversations.id, firstConversation.id));

    const removed = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.id, firstMessage?.id ?? crypto.randomUUID()));
    expect(removed).toHaveLength(0);

    const retained = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.id, secondMessage?.id ?? crypto.randomUUID()));
    expect(retained).toHaveLength(1);
    expect(retained[0]?.conversationId).toBe(secondConversation.id);
  });

  it("cascades workspace deletion to conversations and messages without touching another workspace", async () => {
    const { db, schema } = requireSchemaTestContext(context);
    const firstWorkspace = await createWorkspace(
      db,
      schema,
      "message-workspace-cascade-a@example.com",
    );
    const secondWorkspace = await createWorkspace(
      db,
      schema,
      "message-workspace-cascade-b@example.com",
    );
    const firstConversation = await createConversation(
      db,
      schema,
      firstWorkspace.workspaceId,
      "Workspace A conversation",
    );
    const secondConversation = await createConversation(
      db,
      schema,
      secondWorkspace.workspaceId,
      "Workspace B conversation",
    );

    const [firstMessage] = await db
      .insert(schema.messages)
      .values({
        conversationId: firstConversation.id,
        workspaceId: firstWorkspace.workspaceId,
        role: "user",
        content: "Workspace A message",
      })
      .returning();
    const [secondMessage] = await db
      .insert(schema.messages)
      .values({
        conversationId: secondConversation.id,
        workspaceId: secondWorkspace.workspaceId,
        role: "user",
        content: "Workspace B message",
      })
      .returning();

    expect(firstMessage).toBeDefined();
    expect(secondMessage).toBeDefined();

    await db
      .delete(schema.workspaces)
      .where(eq(schema.workspaces.id, firstWorkspace.workspaceId));

    const removedConversations = await db
      .select()
      .from(schema.conversations)
      .where(
        eq(
          schema.conversations.id,
          firstConversation.id ?? crypto.randomUUID(),
        ),
      );
    expect(removedConversations).toHaveLength(0);

    const removedMessages = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.id, firstMessage?.id ?? crypto.randomUUID()));
    expect(removedMessages).toHaveLength(0);

    const retainedConversations = await db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.id, secondConversation.id));
    expect(retainedConversations).toHaveLength(1);

    const retainedMessages = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.id, secondMessage?.id ?? crypto.randomUUID()));
    expect(retainedMessages).toHaveLength(1);
  });

  it("defines the messages conversation_id created_at index", async () => {
    const { db } = requireSchemaTestContext(context);

    const indexes = await listIndexes(db, "messages");

    expect(indexes.map(({ indexName }) => indexName)).toEqual([
      "messages_conversation_created_at_idx",
      "messages_pkey",
    ]);

    const createdAtIndex = indexes.find(
      ({ indexName }) => indexName === "messages_conversation_created_at_idx",
    );
    expect(createdAtIndex).toMatchObject({
      method: "btree",
      isUnique: false,
      isPrimary: false,
      predicate: null,
    });
    expect(createdAtIndex?.definition).toBe(
      "CREATE INDEX messages_conversation_created_at_idx ON public.messages USING btree (conversation_id, created_at)",
    );
  });
});
