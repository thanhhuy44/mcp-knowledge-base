import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Composer } from "../components/composer";
import * as ChatContext from "../context";
import type { SendMessageResult, SendMessageVariables } from "../types";
import {
  createChatContextValue,
  createSendMutation,
  createSendResult,
} from "./fixtures";

interface MutateCallOptions {
  onSuccess?: (data: SendMessageResult) => void;
  onError?: (error: Error) => void;
}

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

describe("Composer", () => {
  it("renders a labelled textarea with the documented limits and disabled send for blank input", () => {
    mockChatContext();

    render(<Composer />);

    const textarea = screen.getByLabelText("Message");
    expect(textarea).toHaveAttribute(
      "placeholder",
      "Ask a question about your sources...",
    );
    expect(textarea).toHaveAttribute("maxlength", "4000");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("keeps Send disabled for whitespace-only input", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockChatContext({
      sendMutation: createSendMutation({ mutate }),
    });

    render(<Composer />);

    await user.type(screen.getByLabelText("Message"), "   ");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();

    await user.keyboard("{Enter}");
    expect(mutate).not.toHaveBeenCalled();
  });

  it("submits trimmed content when clicking Send", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockChatContext({
      sendMutation: createSendMutation({ mutate }),
    });

    render(<Composer />);

    await user.type(
      screen.getByLabelText("Message"),
      "  What is the refund window?  ",
    );
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      content: "What is the refund window?",
    });
    expect(mutate.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );
  });

  it("includes the conversation id for an existing conversation", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockChatContext({
      conversationId: "11111111-1111-4111-8111-111111111111",
      sendMutation: createSendMutation({ mutate }),
    });

    render(<Composer />);

    await user.type(screen.getByLabelText("Message"), "Follow up");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(mutate.mock.calls[0]?.[0]).toEqual({
      content: "Follow up",
      conversationId: "11111111-1111-4111-8111-111111111111",
    });
  });

  it("submits on Enter and keeps Shift+Enter as a newline", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockChatContext({
      sendMutation: createSendMutation({ mutate }),
    });

    render(<Composer />);
    const textarea = screen.getByLabelText("Message");

    await user.type(textarea, "Line one{Shift>}{Enter}{/Shift}Line two");
    expect(mutate).not.toHaveBeenCalled();
    expect(textarea).toHaveValue("Line one\nLine two");

    await user.type(textarea, "{Enter}");

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      content: "Line one\nLine two",
    });
  });

  it("does not submit on Enter while an IME composition is active", async () => {
    const mutate = vi.fn();
    mockChatContext({
      sendMutation: createSendMutation({ mutate }),
    });

    render(<Composer />);
    const textarea = screen.getByLabelText("Message");
    fireEvent.change(textarea, { target: { value: "Nihao" } });
    fireEvent.keyDown(textarea, {
      key: "Enter",
      code: "Enter",
      isComposing: true,
    });

    expect(mutate).not.toHaveBeenCalled();
  });

  it("disables the textarea and button while pending and shows Sending...", () => {
    mockChatContext({
      sendMutation: createSendMutation({ isPending: true }),
    });

    render(<Composer />);

    expect(screen.getByLabelText("Message")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Sending..." })).toBeDisabled();
  });

  it("clears the draft after a successful send", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn(
      (_variables: SendMessageVariables, options?: MutateCallOptions): void => {
        options?.onSuccess?.(createSendResult());
      },
    );
    mockChatContext({
      sendMutation: createSendMutation({ mutate }),
    });

    render(<Composer />);

    const textarea = screen.getByLabelText("Message");
    await user.type(textarea, "Question text");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(textarea).toHaveValue("");
  });

  it("shows an inline error, keeps the draft, and retries the same question", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn(
      (_variables: SendMessageVariables, options?: MutateCallOptions): void => {
        if (mutate.mock.calls.length === 1) {
          options?.onError?.(new Error("Provider unavailable"));
          return;
        }
        options?.onSuccess?.(createSendResult());
      },
    );
    mockChatContext({
      sendMutation: createSendMutation({ mutate }),
    });

    render(<Composer />);

    const textarea = screen.getByLabelText("Message");
    await user.type(textarea, "Keep this question");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Provider unavailable",
    );
    expect(textarea).toHaveValue("Keep this question");

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(mutate).toHaveBeenCalledTimes(2);
    expect(mutate.mock.calls[1]?.[0]).toEqual({
      content: "Keep this question",
    });
    expect(textarea).toHaveValue("");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clears the previous error when the question is submitted again", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn(
      (_variables: SendMessageVariables, options?: MutateCallOptions): void => {
        if (mutate.mock.calls.length === 1) {
          options?.onError?.(new Error("Temporary failure"));
        }
      },
    );
    mockChatContext({
      sendMutation: createSendMutation({ mutate }),
    });

    render(<Composer />);

    const textarea = screen.getByLabelText("Message");
    await user.type(textarea, "Try again question");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Temporary failure",
    );

    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(mutate).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(textarea).toHaveValue("Try again question");
  });
});
