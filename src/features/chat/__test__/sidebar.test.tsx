import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatSidebar } from "../components/sidebar";
import * as ChatContext from "../context";
import {
  createChatContextValue,
  createConversationListItem,
  createConversationsQuery,
} from "./fixtures";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof TanstackRouter>();
  return {
    ...actual,
    Link: ({
      children,
      to,
      params,
      ...props
    }: ComponentProps<"a"> & {
      to: string;
      params?: Record<string, string>;
    }): ReactElement => {
      const href = Object.entries(params ?? {}).reduce(
        (path, [key, value]) => path.replace(`$${key}`, value),
        to,
      );
      return (
        <a href={href} {...props}>
          {children}
        </a>
      );
    },
  };
});

const mockChatContext = (
  overrides: Parameters<typeof createChatContextValue>[0] = {},
) => {
  const value = createChatContextValue(overrides);
  vi.spyOn(ChatContext, "useChatContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ChatSidebar", () => {
  it("renders a loading status and the New chat link", () => {
    mockChatContext({
      conversationsQuery: createConversationsQuery({
        data: undefined,
        isLoading: true,
      }),
    });

    render(<ChatSidebar />);

    expect(
      screen.getByRole("heading", { name: "Conversations", level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading conversations...",
    );
    expect(screen.getByRole("link", { name: "New chat" })).toHaveAttribute(
      "href",
      "/chat",
    );
    expect(
      screen.queryByRole("navigation", { name: "Conversation history" }),
    ).not.toBeInTheDocument();
  });

  it("renders an error alert and retries the conversations query", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockChatContext({
      conversationsQuery: createConversationsQuery({
        data: undefined,
        isError: true,
        error: new Error("Conversations unavailable"),
        refetch,
      }),
    });

    render(<ChatSidebar />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't load conversations",
    );
    expect(screen.getByRole("link", { name: "New chat" })).toHaveAttribute(
      "href",
      "/chat",
    );

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("renders an empty state when there are no conversations", () => {
    mockChatContext({
      conversationsQuery: createConversationsQuery({ data: [] }),
    });

    render(<ChatSidebar />);

    expect(screen.getByText("No conversations yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New chat" })).toHaveAttribute(
      "href",
      "/chat",
    );
    expect(
      screen.queryByRole("navigation", { name: "Conversation history" }),
    ).not.toBeInTheDocument();
  });

  it("renders a degraded error alert while keeping cached conversations visible", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    const cached = createConversationListItem({ title: "Cached conversation" });
    mockChatContext({
      conversationsQuery: createConversationsQuery({
        data: [cached],
        isError: true,
        error: new Error("Refresh failed"),
        refetch,
      }),
    });

    render(<ChatSidebar />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't refresh conversations",
    );
    expect(
      screen.getByRole("link", { name: "Cached conversation" }),
    ).toHaveAttribute("href", `/chat/${cached.id}`);

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("renders conversation links with active state and delete controls that open confirmation", async () => {
    const user = userEvent.setup();
    const active = createConversationListItem({
      id: "77777777-7777-4777-8777-777777777777",
      title: "Refund window",
    });
    const older = createConversationListItem({
      id: "88888888-8888-4888-8888-888888888888",
      title:
        "API rate limits for integrations with a very long title that truncates",
    });
    const context = mockChatContext({
      conversationId: active.id,
      conversationsQuery: createConversationsQuery({
        data: [active, older],
      }),
    });

    render(<ChatSidebar />);

    const nav = screen.getByRole("navigation", {
      name: "Conversation history",
    });
    expect(nav).toBeInTheDocument();

    const activeLink = screen.getByRole("link", { name: active.title });
    expect(activeLink).toHaveAttribute("href", `/chat/${active.id}`);
    expect(activeLink).toHaveAttribute("aria-current", "page");

    const olderLink = screen.getByRole("link", { name: older.title });
    expect(olderLink).toHaveAttribute("href", `/chat/${older.id}`);
    expect(olderLink).not.toHaveAttribute("aria-current");

    expect(screen.getByRole("link", { name: "New chat" })).toHaveAttribute(
      "href",
      "/chat",
    );

    await user.click(
      screen.getByRole("button", { name: `Delete ${older.title}` }),
    );
    expect(context.setSelectedConversation).toHaveBeenCalledWith(older);
    expect(context.setAction).toHaveBeenCalledWith("delete");
    expect(
      screen.getByRole("button", { name: `Delete ${active.title}` }),
    ).toBeInTheDocument();
  });
});
