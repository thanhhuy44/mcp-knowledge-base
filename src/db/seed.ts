import { and, asc, eq } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { db } from "@/db";
import {
  apiKeys,
  chunks,
  conversations,
  type MessageCitation,
  messages,
  type NewMessage,
  sources,
  user,
} from "@/db/schema";
import { env } from "@/env";
import { generateApiKey } from "@/lib/api-keys/keys";
import { auth } from "@/lib/auth";
import { ingestSourceSync } from "@/lib/ingest/pipeline";
import { getOrCreateWorkspace } from "@/lib/workspaces";

export const DEMO_DOCS = [
  { fileName: "refund-policy.md", title: "Refund Policy" },
  { fileName: "plans-pricing.md", title: "Plans & Pricing" },
  { fileName: "sla.md", title: "SLA" },
  { fileName: "rate-limits.md", title: "Rate Limits" },
  { fileName: "support-hours.md", title: "Support Hours" },
  { fileName: "data-retention.md", title: "Data Retention" },
  { fileName: "onboarding.md", title: "Onboarding" },
  { fileName: "security-2fa.md", title: "Security & 2FA" },
] as const satisfies ReadonlyArray<{ fileName: string; title: string }>;

export interface SeedResult {
  userId: string;
  workspaceId: string;
  sourceCount: number;
  conversationId: string;
  mcpKey: string | null;
}

type SeedDoc = (typeof DEMO_DOCS)[number];

type SourceRow = typeof sources.$inferSelect;
type ChunkRow = typeof chunks.$inferSelect;

const SEED_DOCS_DIR = fileURLToPath(
  new URL("../../seed/docs/", import.meta.url),
);
const SEED_CONVERSATION_TITLE = "Refund window";
export const DEMO_MCP_KEY_NAME = "Demo MCP key";
const REFUND_SOURCE_TITLE = "Refund Policy";
const REFUND_QUESTION = "How long do customers have to request a refund?";
const SEED_ASSISTANT_PROVIDER = "mock";
const SEED_ASSISTANT_MODEL = "mock-extractive-v1";
const CITATION_SNIPPET_MAX_LENGTH = 240;
const DEMO_USER_NAME = "Demo User";

const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};

const ensureDemoUser = async (
  email: string,
  password: string,
): Promise<string> => {
  const [existingUser] = await db
    .select({
      id: user.id,
      emailVerified: user.emailVerified,
    })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);

  if (existingUser) {
    if (!existingUser.emailVerified) {
      await db
        .update(user)
        .set({ emailVerified: true })
        .where(eq(user.id, existingUser.id));
    }
    return existingUser.id;
  }

  const response = await auth.api.signUpEmail({
    body: { name: DEMO_USER_NAME, email, password },
    asResponse: true,
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    const detail = errorBody.trim().length > 0 ? `: ${errorBody.trim()}` : "";
    throw new Error(
      `Failed to sign up demo user (HTTP ${response.status})${detail}`,
    );
  }

  const payload = (await response.json()) as {
    user?: { id?: string };
  };
  const userId = payload.user?.id;
  if (!userId) {
    throw new Error("Demo sign-up response did not include a user id");
  }

  await db.update(user).set({ emailVerified: true }).where(eq(user.id, userId));

  return userId;
};

const ensureSeedSource = async (
  workspaceId: string,
  doc: SeedDoc,
): Promise<void> => {
  const rawText = await readFile(join(SEED_DOCS_DIR, doc.fileName), "utf8");
  const [existingSource] = await db
    .select()
    .from(sources)
    .where(
      and(eq(sources.workspaceId, workspaceId), eq(sources.title, doc.title)),
    )
    .limit(1);

  let source: SourceRow | undefined = existingSource;

  if (!source) {
    const [inserted] = await db
      .insert(sources)
      .values({
        workspaceId,
        title: doc.title,
        kind: "paste",
        rawText,
        byteSize: new TextEncoder().encode(rawText).byteLength,
        status: "pending",
      })
      .returning();
    source = inserted;
    if (!source) {
      throw new Error(`Failed to insert source "${doc.title}"`);
    }
  }

  if (source.status === "ready" && source.chunkCount > 0) {
    return;
  }

  await ingestSourceSync(source.id);

  const [ingestedSource] = await db
    .select({
      status: sources.status,
      chunkCount: sources.chunkCount,
    })
    .from(sources)
    .where(eq(sources.id, source.id))
    .limit(1);

  if (
    !ingestedSource ||
    ingestedSource.status !== "ready" ||
    ingestedSource.chunkCount <= 0
  ) {
    throw new Error(`Failed to ingest seeded document "${doc.title}"`);
  }
};

const buildRefundMessages = (input: {
  workspaceId: string;
  conversationId: string;
  refundSource: SourceRow;
  refundChunk: ChunkRow;
}): NewMessage[] => {
  const userCreatedAt = new Date();
  const assistantCreatedAt = new Date(userCreatedAt.getTime() + 1);
  const snippet = input.refundChunk.content.slice(
    0,
    CITATION_SNIPPET_MAX_LENGTH,
  );
  const citation: MessageCitation = {
    chunkId: input.refundChunk.id,
    sourceId: input.refundSource.id,
    sourceTitle: REFUND_SOURCE_TITLE,
    sourceUrl: null,
    snippet,
  };

  return [
    {
      conversationId: input.conversationId,
      workspaceId: input.workspaceId,
      role: "user",
      content: REFUND_QUESTION,
      citations: [],
      retrievedChunkIds: [],
      provider: null,
      model: null,
      inputTokens: null,
      outputTokens: null,
      createdAt: userCreatedAt,
    },
    {
      conversationId: input.conversationId,
      workspaceId: input.workspaceId,
      role: "assistant",
      content: `Based on the sources: [1] ${snippet}`,
      citations: [citation],
      retrievedChunkIds: [input.refundChunk.id],
      provider: SEED_ASSISTANT_PROVIDER,
      model: SEED_ASSISTANT_MODEL,
      inputTokens: null,
      outputTokens: null,
      createdAt: assistantCreatedAt,
    },
  ];
};

const ensureSeededConversation = async (
  workspaceId: string,
): Promise<string> => {
  const [refundSource] = await db
    .select()
    .from(sources)
    .where(
      and(
        eq(sources.workspaceId, workspaceId),
        eq(sources.title, REFUND_SOURCE_TITLE),
      ),
    )
    .limit(1);

  if (!refundSource) {
    throw new Error(`Source "${REFUND_SOURCE_TITLE}" was not seeded`);
  }

  const [refundChunk] = await db
    .select()
    .from(chunks)
    .where(
      and(
        eq(chunks.workspaceId, workspaceId),
        eq(chunks.sourceId, refundSource.id),
      ),
    )
    .orderBy(asc(chunks.ordinal))
    .limit(1);

  if (!refundChunk) {
    throw new Error(`Source "${REFUND_SOURCE_TITLE}" has no seeded chunks`);
  }

  if (!refundChunk.content.includes("30 days")) {
    throw new Error(
      `Source "${REFUND_SOURCE_TITLE}" first chunk must mention 30 days`,
    );
  }

  const [existingConversation] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.workspaceId, workspaceId),
        eq(conversations.title, SEED_CONVERSATION_TITLE),
      ),
    )
    .orderBy(asc(conversations.createdAt), asc(conversations.id))
    .limit(1);

  if (existingConversation) {
    const [existingMessage] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.workspaceId, workspaceId),
          eq(messages.conversationId, existingConversation.id),
        ),
      )
      .limit(1);

    if (existingMessage) {
      return existingConversation.id;
    }

    const seededMessages = buildRefundMessages({
      workspaceId,
      conversationId: existingConversation.id,
      refundSource,
      refundChunk,
    });

    await db.transaction(async (tx) => {
      await tx
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(eq(conversations.id, existingConversation.id));
      await tx.insert(messages).values(seededMessages);
    });

    return existingConversation.id;
  }

  const now = new Date();

  return db.transaction(async (tx) => {
    const [conversation] = await tx
      .insert(conversations)
      .values({
        workspaceId,
        title: SEED_CONVERSATION_TITLE,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: conversations.id });

    if (!conversation) {
      throw new Error("Failed to create seeded conversation");
    }

    const seededMessages = buildRefundMessages({
      workspaceId,
      conversationId: conversation.id,
      refundSource,
      refundChunk,
    });

    await tx.insert(messages).values(seededMessages);

    return conversation.id;
  });
};

const ensureDemoMcpKey = async (
  workspaceId: string,
): Promise<string | null> => {
  const [existingKey] = await db
    .select({ id: apiKeys.id })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.workspaceId, workspaceId),
        eq(apiKeys.name, DEMO_MCP_KEY_NAME),
      ),
    )
    .limit(1);

  if (existingKey) {
    return null;
  }

  const generated = generateApiKey();
  const [created] = await db
    .insert(apiKeys)
    .values({
      workspaceId,
      name: DEMO_MCP_KEY_NAME,
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
    })
    .returning({ id: apiKeys.id });

  if (!created) {
    throw new Error("Failed to create demo MCP key");
  }

  return generated.key;
};

export const seedDatabase = async (): Promise<SeedResult> => {
  const userId = await ensureDemoUser(
    env.SEED_DEMO_EMAIL,
    env.SEED_DEMO_PASSWORD,
  );
  const workspace = await getOrCreateWorkspace(userId);

  for (const doc of DEMO_DOCS) {
    await ensureSeedSource(workspace.id, doc);
  }

  const conversationId = await ensureSeededConversation(workspace.id);
  const mcpKey = await ensureDemoMcpKey(workspace.id);

  return {
    userId,
    workspaceId: workspace.id,
    sourceCount: DEMO_DOCS.length,
    conversationId,
    mcpKey,
  };
};

const isMainModule = (): boolean => {
  const entryPoint = process.argv[1];
  if (!entryPoint) {
    return false;
  }
  return resolve(entryPoint) === fileURLToPath(import.meta.url);
};

const runCli = async (): Promise<void> => {
  try {
    const result = await seedDatabase();
    console.log(
      `Seeded ${result.sourceCount} docs for ${env.SEED_DEMO_EMAIL} in workspace ${result.workspaceId} (conversation "${SEED_CONVERSATION_TITLE}").`,
    );
    if (result.mcpKey) {
      console.log(
        `${DEMO_MCP_KEY_NAME} (shown once, store it now): ${result.mcpKey}`,
      );
    } else {
      console.log(
        `${DEMO_MCP_KEY_NAME} already exists; its plaintext is not stored and is not shown again.`,
      );
    }
  } catch (error) {
    console.error(`Seed failed: ${getErrorMessage(error)}`);
    process.exitCode = 1;
  } finally {
    await db.$client.end();
  }
};

if (isMainModule()) {
  await runCli();
}
