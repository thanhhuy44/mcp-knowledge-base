import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatMain } from "../components/chat-main";
import * as ChatContext from "../context";
import {
  assistantMessageFixture,
  citationFixture,
  createChatContextValue,
  createChatMessage,
  createConversationDetail,
  createConversationQuery,
  userMessageFixture,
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

describe("ChatMain", () => {
  it("renders the welcome state and composer when there is no conversation", () => {
    mockChatContext({
      conversationId: undefined,
      conversationQuery: createConversationQuery({
        data: undefined,
        isLoading: true,
      }),
    });

    render(<ChatMain />);

    expect(
      screen.getByRole("heading", { name: "New chat", level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Ask your sources", level: 2 }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/grounded in your workspace sources/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Message")).toBeInTheDocument();
    expect(
      screen.queryByText("Loading conversation..."),
    ).not.toBeInTheDocument();
  });

  it("renders a loading state while a conversation is loading", () => {
    mockChatContext({
      conversationId: "11111111-1111-4111-8111-111111111111",
      conversationQuery: createConversationQuery({
        data: undefined,
        isLoading: true,
      }),
    });

    render(<ChatMain />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading conversation...",
    );
    expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
  });

  it("renders an error alert with retry and New chat link", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockChatContext({
      conversationId: "11111111-1111-4111-8111-111111111111",
      conversationQuery: createConversationQuery({
        data: undefined,
        isError: true,
        error: new Error("Conversation not found"),
        refetch,
      }),
    });

    render(<ChatMain />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't load this conversation",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      /deleted or may not belong/i,
    );
    expect(screen.getByRole("link", { name: "New chat" })).toHaveAttribute(
      "href",
      "/chat",
    );

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
  });

  it("keeps cached messages visible with a degraded alert when refresh fails", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockChatContext({
      conversationId: "11111111-1111-4111-8111-111111111111",
      conversationQuery: createConversationQuery({
        data: createConversationDetail(),
        isError: true,
        error: new Error("Temporary failure"),
        refetch,
      }),
    });

    render(<ChatMain />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't refresh this conversation",
    );
    expect(screen.getByRole("list", { name: "Messages" })).toBeInTheDocument();
    expect(screen.getByText(userMessageFixture.content)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("renders loaded messages with plain user text, safe assistant markdown, and citation cards", () => {
    mockChatContext({
      conversationId: "11111111-1111-4111-8111-111111111111",
      conversationQuery: createConversationQuery({
        data: createConversationDetail(),
      }),
    });

    render(<ChatMain />);

    expect(
      screen.getByRole("heading", { name: "Refund window", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Messages" })).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(screen.getByText("Assistant")).toBeInTheDocument();
    expect(screen.getByText(userMessageFixture.content)).toBeInTheDocument();

    const strong = screen.getByText("30 days");
    expect(strong.tagName).toBe("STRONG");

    const citationLink = screen.getByRole("link", {
      name: /\[1\].*Refund Policy/,
    });
    expect(citationLink).toHaveAttribute(
      "href",
      `/sources/${citationFixture.sourceId}`,
    );
    expect(citationLink).toHaveTextContent(citationFixture.snippet);
    expect(screen.getByLabelText("Message")).toBeInTheDocument();
  });

  it("renders assistant GFM markdown without injecting raw HTML", () => {
    mockChatContext({
      conversationId: "11111111-1111-4111-8111-111111111111",
      conversationQuery: createConversationQuery({
        data: createConversationDetail({
          messages: [
            createChatMessage({
              role: "user",
              content: "<b>plain user</b>",
            }),
            createChatMessage({
              ...assistantMessageFixture,
              content:
                '| Plan | Price |\n| --- | --- |\n| Starter | $0 |\n\n<script>window.__xss = true</script><img src=x onerror="window.__xss = true" />',
              citations: [],
            }),
          ],
        }),
      }),
    });
    const { container } = render(<ChatMain />);

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText("<b>plain user</b>")).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Sources cited" }),
    ).not.toBeInTheDocument();
  });

  it("renders an empty conversation message with the composer", () => {
    mockChatContext({
      conversationId: "11111111-1111-4111-8111-111111111111",
      conversationQuery: createConversationQuery({
        data: createConversationDetail({ messages: [] }),
      }),
    });

    render(<ChatMain />);

    expect(
      screen.getByRole("heading", { name: "Refund window", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText("No messages yet")).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Messages" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message")).toBeInTheDocument();
  });
});
