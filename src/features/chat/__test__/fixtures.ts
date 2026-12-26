import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import { vi } from "vitest";

import type { ChatContextType } from "../context";
import type {
  ChatCitation,
  ChatMessage,
  ConversationDetail,
  ConversationListItem,
  DeleteConversationInput,
  SendMessageResult,
  SendMessageVariables,
} from "../types";

const timestamp = (iso: string): Date => new Date(iso);

export const conversationListItemFixture: ConversationListItem = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Refund window",
  createdAt: timestamp("2026-01-15T10:00:00.000Z"),
  updatedAt: timestamp("2026-01-15T10:05:00.000Z"),
};

export const createConversationListItem = (
  overrides: Partial<ConversationListItem> = {},
): ConversationListItem => {
  return { ...conversationListItemFixture, ...overrides };
};

export const citationFixture: ChatCitation = {
  chunkId: "22222222-2222-4222-8222-222222222222",
  sourceId: "33333333-3333-4333-8333-333333333333",
  sourceTitle: "Refund Policy",
  sourceUrl: null,
  snippet:
    "Customers can request a refund within 30 days of purchase. Refunds are issued to the original payment method.",
};

export const createCitation = (
  overrides: Partial<ChatCitation> = {},
): ChatCitation => {
  return { ...citationFixture, ...overrides };
};

export const userMessageFixture: ChatMessage = {
  id: "44444444-4444-4444-8444-444444444444",
  conversationId: conversationListItemFixture.id,
  workspaceId: "55555555-5555-4555-8555-555555555555",
  role: "user",
  content: "How long do customers have to request a refund?",
  citations: [],
  retrievedChunkIds: [],
  provider: null,
  model: null,
  inputTokens: null,
  outputTokens: null,
  createdAt: timestamp("2026-01-15T10:01:00.000Z"),
};

export const assistantMessageFixture: ChatMessage = {
  id: "66666666-6666-4666-8666-666666666666",
  conversationId: conversationListItemFixture.id,
  workspaceId: "55555555-5555-4555-8555-555555555555",
  role: "assistant",
  content: "Customers can request a refund within **30 days** [1].",
  citations: [citationFixture],
  retrievedChunkIds: [citationFixture.chunkId],
  provider: "mock",
  model: "mock-extractive-v1",
  inputTokens: 42,
  outputTokens: 12,
  createdAt: timestamp("2026-01-15T10:01:02.000Z"),
};

export const createChatMessage = (
  overrides: Partial<ChatMessage> = {},
): ChatMessage => {
  return { ...userMessageFixture, ...overrides };
};

export const conversationDetailFixture: ConversationDetail = {
  conversation: conversationListItemFixture,
  messages: [userMessageFixture, assistantMessageFixture],
};

export const createConversationDetail = (
  overrides: Partial<ConversationDetail> = {},
): ConversationDetail => {
  return { ...conversationDetailFixture, ...overrides };
};

export const sendResultFixture: SendMessageResult = {
  conversation: {
    ...conversationListItemFixture,
    workspaceId: "55555555-5555-4555-8555-555555555555",
  },
  userMessage: userMessageFixture,
  assistantMessage: assistantMessageFixture,
};

export const createSendResult = (
  overrides: Partial<SendMessageResult> = {},
): SendMessageResult => {
  return { ...sendResultFixture, ...overrides };
};

export const createConversationsQuery = (
  overrides: Partial<UseQueryResult<ConversationListItem[], Error>> = {},
): UseQueryResult<ConversationListItem[], Error> => {
  return {
    data: [],
    isLoading: false,
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as UseQueryResult<ConversationListItem[], Error>;
};

export const createConversationQuery = (
  overrides: Partial<UseQueryResult<ConversationDetail, Error>> = {},
): UseQueryResult<ConversationDetail, Error> => {
  return {
    data: conversationDetailFixture,
    isLoading: false,
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as UseQueryResult<ConversationDetail, Error>;
};

export const createSendMutation = (
  overrides: {
    mutate?: ReturnType<typeof vi.fn>;
    isPending?: boolean;
    isError?: boolean;
    error?: Error | null;
  } = {},
): UseMutationResult<SendMessageResult, Error, SendMessageVariables> => {
  return {
    mutate: overrides.mutate ?? vi.fn(),
    isPending: overrides.isPending ?? false,
    isError: overrides.isError ?? false,
    error: overrides.error ?? null,
  } as unknown as UseMutationResult<
    SendMessageResult,
    Error,
    SendMessageVariables
  >;
};

export const createDeleteMutation = (
  overrides: {
    mutate?: ReturnType<typeof vi.fn>;
    isPending?: boolean;
    isError?: boolean;
    error?: Error | null;
  } = {},
): UseMutationResult<{ success: boolean }, Error, DeleteConversationInput> => {
  return {
    mutate: overrides.mutate ?? vi.fn(),
    isPending: overrides.isPending ?? false,
    isError: overrides.isError ?? false,
    error: overrides.error ?? null,
  } as unknown as UseMutationResult<
    { success: boolean },
    Error,
    DeleteConversationInput
  >;
};

export const createChatContextValue = (
  overrides: Partial<ChatContextType> = {},
): ChatContextType => {
  return {
    conversationId: undefined,
    conversationsQuery: createConversationsQuery(),
    conversationQuery: createConversationQuery(),
    sendMutation: createSendMutation(),
    action: null,
    setAction: vi.fn(),
    selectedConversation: null,
    setSelectedConversation: vi.fn(),
    deleteMutation: createDeleteMutation(),
    ...overrides,
  };
};
