import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as ChatContext from "../context";
import { DeleteConversationModal } from "../modals/delete-conversation";
import {
  conversationListItemFixture,
  createChatContextValue,
  createConversationListItem,
  createDeleteMutation,
} from "./fixtures";

const mockDeleteContext = (
  overrides: Parameters<typeof createChatContextValue>[0] = {},
) => {
  const value = createChatContextValue({
    action: "delete",
    selectedConversation: conversationListItemFixture,
    ...overrides,
  });
  vi.spyOn(ChatContext, "useChatContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DeleteConversationModal", () => {
  it("renders only when action is delete with a selected conversation", () => {
    mockDeleteContext({ action: null });

    const { rerender } = render(<DeleteConversationModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    vi.spyOn(ChatContext, "useChatContext").mockReturnValue(
      createChatContextValue({ action: "delete", selectedConversation: null }),
    );
    rerender(<DeleteConversationModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the selected conversation title and permanent removal warning", () => {
    mockDeleteContext({
      selectedConversation: createConversationListItem({
        title: "Refund window",
      }),
    });

    render(<DeleteConversationModal />);

    const dialog = screen.getByRole("dialog", {
      name: "Delete conversation?",
    });
    expect(dialog).toHaveTextContent("Refund window");
    expect(dialog).toHaveTextContent(/messages and citations/i);
    expect(dialog).toHaveTextContent(/cannot be undone/i);
  });

  it("cancels and clears action and selection", async () => {
    const user = userEvent.setup();
    const context = mockDeleteContext();

    render(<DeleteConversationModal />);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(context.setAction).toHaveBeenCalledWith(null);
    expect(context.setSelectedConversation).toHaveBeenCalledWith(null);
    expect(context.deleteMutation.mutate).not.toHaveBeenCalled();
  });

  it("confirms deletion with the selected conversation id", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    const context = mockDeleteContext({
      deleteMutation: createDeleteMutation({ mutate }),
    });

    render(<DeleteConversationModal />);

    await user.click(
      screen.getByRole("button", { name: "Delete conversation" }),
    );

    expect(mutate).toHaveBeenCalledWith({
      id: context.selectedConversation?.id,
    });
  });

  it("disables actions and blocks close while deletion is pending", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockDeleteContext({
      deleteMutation: createDeleteMutation({ mutate, isPending: true }),
    });

    render(<DeleteConversationModal />);

    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deleting..." })).toBeDisabled();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });
});
