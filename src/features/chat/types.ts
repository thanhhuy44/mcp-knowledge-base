import type { RouterClient } from "@orpc/server";

import type router from "@/orpc/router";

type ConversationRouterClient = RouterClient<typeof router>["conversation"];
type MessageRouterClient = RouterClient<typeof router>["message"];

export type ConversationListItem = Awaited<
  ReturnType<ConversationRouterClient["list"]>
>[number];
export type ConversationDetail = Awaited<
  ReturnType<ConversationRouterClient["get"]>
>;
export type ChatMessage = ConversationDetail["messages"][number];
export type SendMessageResult = Awaited<
  ReturnType<MessageRouterClient["send"]>
>;
export type DeleteConversationInput = Parameters<
  ConversationRouterClient["delete"]
>[0];
export type ChatCitation = ChatMessage["citations"][number];

export interface SendMessageVariables {
  content: string;
  conversationId?: string;
}
