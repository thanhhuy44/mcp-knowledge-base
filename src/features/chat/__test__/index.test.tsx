import { useState } from "react";
import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as ChatContext from "../context";
import { ChatPage, ChatPageContent } from "../index";
import {
  createChatContextValue,
  createConversationDetail,
  createConversationQuery,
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

describe("ChatPageContent", () => {
  it("renders sidebar and main welcome layout for a new chat", () => {
    mockChatContext({
      conversationId: undefined,
      conversationQuery: createConversationQuery({
        data: undefined,
        isLoading: false,
      }),
    });

    render(<ChatPageContent />);

    expect(
      screen.getByRole("heading", { name: "Conversations", level: 2 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "New chat", level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Ask your sources", level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New chat" })).toHaveAttribute(
      "href",
      "/chat",
    );
    expect(screen.getByLabelText("Message")).toBeInTheDocument();
  });

  it("renders the delete confirmation modal when action is delete with a selected conversation", () => {
    mockChatContext({
      action: "delete",
      selectedConversation: {
        id: "11111111-1111-4111-8111-111111111111",
        title: "Refund window",
        createdAt: new Date("2026-01-15T10:00:00.000Z"),
        updatedAt: new Date("2026-01-15T10:05:00.000Z"),
      },
    });

    render(<ChatPageContent />);

    expect(
      screen.getByRole("dialog", { name: "Delete conversation?" }),
    ).toHaveTextContent("Refund window");
  });

  it("renders sidebar and conversation thread for a conversation route", () => {
    const conversationId = "11111111-1111-4111-8111-111111111111";
    mockChatContext({
      conversationId,
      conversationQuery: createConversationQuery({
        data: createConversationDetail(),
      }),
    });

    render(<ChatPageContent />);

    expect(
      screen.getByRole("heading", { name: "Refund window", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Messages" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /\[1\].*Refund Policy/ }),
    ).toHaveAttribute("href", "/sources/33333333-3333-4333-8333-333333333333");
    expect(screen.getByLabelText("Message")).toBeInTheDocument();
  });
});

describe("ChatPage", () => {
  it("wraps content in the chat context provider with the conversation id", () => {
    mockChatContext({
      conversationId: "22222222-2222-4222-8222-222222222222",
      conversationQuery: createConversationQuery({
        data: createConversationDetail(),
      }),
    });
    let capturedConversationId: string | undefined = "not-called";
    vi.spyOn(ChatContext, "ChatContextProvider").mockImplementation(
      ({ conversationId, children }) => {
        capturedConversationId = conversationId;
        return <>{children}</>;
      },
    );

    render(<ChatPage conversationId="22222222-2222-4222-8222-222222222222" />);

    expect(capturedConversationId).toBe("22222222-2222-4222-8222-222222222222");
    expect(
      screen.getByRole("heading", { name: "Refund window", level: 1 }),
    ).toBeInTheDocument();
  });

  it("remounts the provider when the conversation id changes", () => {
    mockChatContext({
      conversationQuery: createConversationQuery(),
    });
    let instanceCounter = 0;
    vi.spyOn(ChatContext, "ChatContextProvider").mockImplementation(
      ({ children }) => {
        const [instance] = useState(() => {
          instanceCounter += 1;
          return instanceCounter;
        });
        return (
          <div data-testid="provider-instance" data-instance={instance}>
            {children}
          </div>
        );
      },
    );

    const { rerender } = render(
      <ChatPage conversationId="11111111-1111-4111-8111-111111111111" />,
    );
    expect(screen.getByTestId("provider-instance")).toHaveAttribute(
      "data-instance",
      "1",
    );

    rerender(
      <ChatPage conversationId="22222222-2222-4222-8222-222222222222" />,
    );
    expect(screen.getByTestId("provider-instance")).toHaveAttribute(
      "data-instance",
      "2",
    );
  });
});
