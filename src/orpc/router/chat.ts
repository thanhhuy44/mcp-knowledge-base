import { ORPCError } from "@orpc/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { conversations } from "@/db/schema";
import { sendMessage } from "@/lib/ai/chat-service";
import { getOrCreateWorkspace } from "@/lib/workspaces";
import { protectedProcedure } from "@/orpc/procedure";

const conversationColumns = {
  id: conversations.id,
  title: conversations.title,
  createdAt: conversations.createdAt,
  updatedAt: conversations.updatedAt,
};

const listConversationsInputSchema = z.object({}).optional();

const createConversationInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
  })
  .optional();

const deleteConversationInputSchema = z.object({ id: z.uuid() });

const sendMessageInputSchema = z.object({
  conversationId: z.uuid().optional(),
  content: z.string().trim().min(1).max(4000),
});

export const listConversations = protectedProcedure
  .input(listConversationsInputSchema)
  .handler(async ({ context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);

    return db
      .select(conversationColumns)
      .from(conversations)
      .where(eq(conversations.workspaceId, workspace.id))
      .orderBy(desc(conversations.updatedAt), desc(conversations.id));
  });

export const createConversation = protectedProcedure
  .input(createConversationInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);
    const [conversation] = await db
      .insert(conversations)
      .values({
        workspaceId: workspace.id,
        title: input?.title ?? "New chat",
      })
      .returning(conversationColumns);

    if (!conversation) {
      throw new Error("Failed to create conversation");
    }

    return conversation;
  });

export const deleteConversation = protectedProcedure
  .input(deleteConversationInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);
    const [deleted] = await db
      .delete(conversations)
      .where(
        and(
          eq(conversations.id, input.id),
          eq(conversations.workspaceId, workspace.id),
        ),
      )
      .returning({ id: conversations.id });

    if (!deleted) {
      throw new ORPCError("NOT_FOUND", {
        message: "Conversation not found",
      });
    }

    return { success: true };
  });

export const sendChatMessage = protectedProcedure
  .input(sendMessageInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);

    return sendMessage({
      workspaceId: workspace.id,
      conversationId: input.conversationId,
      content: input.content,
    });
  });

export const conversationRouter = {
  list: listConversations,
  create: createConversation,
  delete: deleteConversation,
};

export const messageRouter = {
  send: sendChatMessage,
};
