import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatContextProvider, useChatContext } from "../context";
import type {
  ConversationDetail,
  ConversationListItem,
  SendMessageResult,
} from "../types";
import {
  conversationDetailFixture,
  conversationListItemFixture,
  createChatMessage,
  createSendResult,
  userMessageFixture,
} from "./fixtures";

const mocks = vi.hoisted(() => {
  const initialList: ConversationListItem[] = [];
  const initialDetail: ConversationDetail = {
    conversation: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Refund window",
      createdAt: new Date("2026-01-15T10:00:00.000Z"),
      updatedAt: new Date("2026-01-15T10:05:00.000Z"),
    },
    messages: [],
  };

  return {
    mockNavigate: vi.fn(),
    listDataState: { value: initialList },
    detailDataState: { value: initialDetail },
    listQueryFn: vi.fn(),
    detailQueryFn: vi.fn(),
    sendMutationFn: vi.fn(
      async (variables: {
        content: string;
        conversationId?: string;
      }): Promise<SendMessageResult> => {
        return createSendResult({
          userMessage: createChatMessage({
            id: "user-result-id",
            content: variables.content,
          }),
        });
      },
    ),
    deleteMutationFn: vi.fn(
      async (_variables: { id: string }): Promise<{ success: boolean }> => ({
        success: true,
      }),
    ),
  };
});

mocks.listQueryFn.mockImplementation(async () => mocks.listDataState.value);
mocks.detailQueryFn.mockImplementation(async () => mocks.detailDataState.value);

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof TanstackRouter>();
  return {
    ...actual,
    useNavigate: () => mocks.mockNavigate,
  };
});

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/orpc/client", () => ({
  orpc: {
    conversation: {
      list: {
        queryOptions: (options: { input?: unknown } = {}) => ({
          queryKey: ["conversation", "list", options.input ?? null],
          queryFn: mocks.listQueryFn,
        }),
        key: () => ["conversation", "list"],
      },
      get: {
        queryOptions: ({
          input,
          enabled,
        }: {
          input: { id: string };
          enabled?: boolean;
        }) => ({
          queryKey: ["conversation", "get", input],
          queryFn: mocks.detailQueryFn,
          enabled,
        }),
        key: () => ["conversation", "get"],
      },
      delete: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.deleteMutationFn,
          ...callbacks,
        }),
      },
    },
    message: {
      send: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.sendMutationFn,
          ...callbacks,
        }),
      },
    },
  },
}));

const ContextProbe = (): React.ReactNode => {
  const {
    conversationId,
    conversationsQuery,
    conversationQuery,
    sendMutation,
    action,
    setAction,
    selectedConversation,
    setSelectedConversation,
    deleteMutation,
  } = useChatContext();

  return (
    <div>
      <p data-testid="conversation-id">{conversationId ?? "none"}</p>
      <p data-testid="conversations-status">{conversationsQuery.status}</p>
      <p data-testid="conversation-status">{conversationQuery.status}</p>
      <p data-testid="send-status">{sendMutation.status}</p>
      <p data-testid="action">{action ?? "null"}</p>
      <p data-testid="selected">{selectedConversation?.title ?? "none"}</p>
      <button
        type="button"
        onClick={(): void => {
          sendMutation.mutate({ content: "New question" });
        }}
      >
        Send new
      </button>
      <button
        type="button"
        onClick={(): void => {
          sendMutation.mutate({
            content: "Follow up",
            conversationId: "11111111-1111-4111-8111-111111111111",
          });
        }}
      >
        Send existing
      </button>
      <button
        type="button"
        onClick={(): void => {
          setSelectedConversation(conversationListItemFixture);
          setAction("delete");
        }}
      >
        Open delete
      </button>
      <button
        type="button"
        onClick={(): void => {
          deleteMutation.mutate({ id: conversationListItemFixture.id });
        }}
      >
        Delete active
      </button>
      <button
        type="button"
        onClick={(): void => {
          deleteMutation.mutate({
            id: "88888888-8888-4888-8888-888888888888",
          });
        }}
      >
        Delete other
      </button>
    </div>
  );
};

const renderContext = (
  conversationId?: string,
  seedDetail?: ConversationDetail,
): {
  queryClient: QueryClient;
  invalidateSpy: ReturnType<typeof vi.spyOn>;
  removeSpy: ReturnType<typeof vi.spyOn>;
} => {
  mocks.listDataState.value = [conversationListItemFixture];
  mocks.detailDataState.value = seedDetail ?? conversationDetailFixture;

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: Number.POSITIVE_INFINITY,
      },
      mutations: { retry: false },
    },
  });

  if (conversationId && seedDetail) {
    queryClient.setQueryData(
      ["conversation", "get", { id: conversationId }],
      seedDetail,
    );
    queryClient.setQueryData(
      ["conversation", "list", null],
      mocks.listDataState.value,
    );
  }

  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
  const removeSpy = vi.spyOn(queryClient, "removeQueries");

  render(
    <QueryClientProvider client={queryClient}>
      <ChatContextProvider conversationId={conversationId}>
        <ContextProbe />
      </ChatContextProvider>
    </QueryClientProvider>,
  );

  return { queryClient, invalidateSpy, removeSpy };
};

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("ChatContextProvider", () => {
  it("loads the conversation list and skips fetching the detail without a conversation id", async () => {
    renderContext(undefined, conversationDetailFixture);

    await waitFor(() => {
      expect(mocks.listQueryFn).toHaveBeenCalledTimes(1);
    });
    expect(mocks.detailQueryFn).not.toHaveBeenCalled();
    expect(screen.getByTestId("conversation-id")).toHaveTextContent("none");
    expect(screen.getByTestId("conversation-status")).toHaveTextContent(
      "pending",
    );
  });

  it("loads the detail for an existing conversation", async () => {
    renderContext("11111111-1111-4111-8111-111111111111");

    await waitFor(() => {
      expect(screen.getByTestId("conversation-status")).toHaveTextContent(
        "success",
      );
    });
    expect(mocks.detailQueryFn).toHaveBeenCalledTimes(1);
  });

  it("sends from a new chat, updates the detail cache, invalidates the list, and navigates replace", async () => {
    const user = userEvent.setup();
    const sent = createSendResult({
      conversation: {
        ...conversationListItemFixture,
        id: "99999999-9999-4999-8999-999999999999",
        title: "New question",
        workspaceId: "55555555-5555-4555-8555-555555555555",
      },
      userMessage: createChatMessage({
        id: "new-user-message",
        conversationId: "99999999-9999-4999-8999-999999999999",
        content: "New question",
      }),
      assistantMessage: createChatMessage({
        id: "new-assistant-message",
        conversationId: "99999999-9999-4999-8999-999999999999",
        role: "assistant",
        content: "Answer [1]",
        citations: [],
      }),
    });
    mocks.sendMutationFn.mockResolvedValueOnce(sent);
    const { queryClient, invalidateSpy } = renderContext(undefined);

    await user.click(screen.getByRole("button", { name: "Send new" }));

    await waitFor(() => {
      expect(mocks.mockNavigate).toHaveBeenCalledWith({
        to: "/chat/$conversationId",
        params: { conversationId: sent.conversation.id },
        replace: true,
      });
    });
    expect(mocks.sendMutationFn.mock.calls[0]?.[0]).toEqual({
      content: "New question",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["conversation", "list"],
    });
    expect(
      queryClient.getQueryData([
        "conversation",
        "get",
        { id: sent.conversation.id },
      ]),
    ).toEqual({
      conversation: sent.conversation,
      messages: [sent.userMessage, sent.assistantMessage],
    });
  });

  it("appends messages to the existing detail cache without navigating when already in a conversation", async () => {
    const user = userEvent.setup();
    const conversationId = "11111111-1111-4111-8111-111111111111";
    const existingDetail: ConversationDetail = {
      conversation: conversationDetailFixture.conversation,
      messages: [userMessageFixture],
    };
    const sent = createSendResult({
      conversation: {
        ...conversationDetailFixture.conversation,
        updatedAt: new Date("2026-01-15T10:10:00.000Z"),
        workspaceId: "55555555-5555-4555-8555-555555555555",
      },
      userMessage: createChatMessage({
        id: "follow-up-user",
        conversationId,
        content: "Follow up",
      }),
      assistantMessage: createChatMessage({
        id: "follow-up-assistant",
        conversationId,
        role: "assistant",
        content: "Follow up answer",
        citations: [],
      }),
    });
    mocks.sendMutationFn.mockResolvedValueOnce(sent);
    const { queryClient, invalidateSpy } = renderContext(
      conversationId,
      existingDetail,
    );

    await user.click(screen.getByRole("button", { name: "Send existing" }));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["conversation", "list"],
      });
    });
    expect(mocks.mockNavigate).not.toHaveBeenCalled();
    expect(
      queryClient.getQueryData(["conversation", "get", { id: conversationId }]),
    ).toEqual({
      conversation: sent.conversation,
      messages: [
        ...existingDetail.messages,
        sent.userMessage,
        sent.assistantMessage,
      ],
    });
  });

  it("shows an error toast and does not navigate or update caches when sending fails", async () => {
    const user = userEvent.setup();
    mocks.sendMutationFn.mockRejectedValueOnce(new Error("Provider down"));
    const { queryClient, invalidateSpy } = renderContext(undefined);

    await user.click(screen.getByRole("button", { name: "Send new" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Provider down");
    });
    expect(mocks.mockNavigate).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(
      queryClient.getQueryData([
        "conversation",
        "get",
        { id: "99999999-9999-4999-8999-999999999999" },
      ]),
    ).toBeUndefined();
  });

  it("uses the fallback toast message when the send error has no message", async () => {
    const user = userEvent.setup();
    mocks.sendMutationFn.mockRejectedValueOnce(new Error(""));
    renderContext(undefined);

    await user.click(screen.getByRole("button", { name: "Send new" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to send message");
    });
  });

  it("deletes the active conversation, closes modal state, clears detail cache, invalidates list, and navigates to /chat", async () => {
    const user = userEvent.setup();
    const activeId = conversationListItemFixture.id;
    const { invalidateSpy, removeSpy } = renderContext(activeId);
    await waitFor(() => {
      expect(screen.getByTestId("conversation-status")).toHaveTextContent(
        "success",
      );
    });

    await user.click(screen.getByRole("button", { name: "Open delete" }));
    expect(screen.getByTestId("action")).toHaveTextContent("delete");
    expect(screen.getByTestId("selected")).toHaveTextContent("Refund window");

    await user.click(screen.getByRole("button", { name: "Delete active" }));

    await waitFor(() => {
      expect(mocks.deleteMutationFn).toHaveBeenCalledTimes(1);
    });
    expect(mocks.deleteMutationFn.mock.calls[0]?.[0]).toEqual({
      id: activeId,
    });
    await waitFor(() => {
      expect(mocks.mockNavigate).toHaveBeenCalledWith({
        to: "/chat",
        replace: true,
      });
    });
    expect(toast.success).toHaveBeenCalledWith("Conversation deleted");
    expect(screen.getByTestId("action")).toHaveTextContent("null");
    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(removeSpy).toHaveBeenCalledWith({
      queryKey: ["conversation", "get"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["conversation", "list"],
    });
  });

  it("deletes another conversation without navigating away and reports delete errors without closing state", async () => {
    const user = userEvent.setup();
    const { invalidateSpy, removeSpy } = renderContext(undefined);

    await user.click(screen.getByRole("button", { name: "Open delete" }));
    await user.click(screen.getByRole("button", { name: "Delete other" }));
    await waitFor(() => {
      expect(mocks.deleteMutationFn).toHaveBeenCalledTimes(1);
    });
    expect(mocks.deleteMutationFn.mock.calls[0]?.[0]).toEqual({
      id: "88888888-8888-4888-8888-888888888888",
    });
    await waitFor(() => {
      expect(screen.getByTestId("action")).toHaveTextContent("null");
    });
    expect(mocks.mockNavigate).not.toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalledWith({
      queryKey: ["conversation", "get"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["conversation", "list"],
    });
    expect(toast.success).toHaveBeenCalledWith("Conversation deleted");

    mocks.deleteMutationFn.mockRejectedValueOnce(new Error("Delete failed"));
    await user.click(screen.getByRole("button", { name: "Open delete" }));
    await user.click(screen.getByRole("button", { name: "Delete active" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Delete failed");
    });
    expect(screen.getByTestId("action")).toHaveTextContent("delete");
    expect(screen.getByTestId("selected")).toHaveTextContent("Refund window");
  });
});
