import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as SourceContext from "../context";
import { AddSourceModal } from "../modals/add-source";
import { createMutationFixture, createSourceContextValue } from "./fixtures";

const mockAddSourceContext = (
  overrides: Parameters<typeof createSourceContextValue>[0] = {},
) => {
  const value = createSourceContextValue({
    action: "create",
    ...overrides,
  });
  vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AddSourceModal", () => {
  it("renders only the Paste form when action is create", () => {
    mockAddSourceContext();

    render(<AddSourceModal />);

    const dialog = screen.getByRole("dialog", { name: "Add source" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    expect(screen.getByLabelText("Text")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByText("Upload")).not.toBeInTheDocument();
    expect(screen.queryByText("URL")).not.toBeInTheDocument();
  });

  it("renders nothing when action is not create", () => {
    mockAddSourceContext({ action: null });

    const { rerender } = render(<AddSourceModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(
      createSourceContextValue({ action: "delete" }),
    );
    rerender(<AddSourceModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows field errors on empty submit and does not call mutate", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({ mutate }),
    });

    render(<AddSourceModal />);

    await user.click(screen.getByRole("button", { name: "Add source" }));

    expect(await screen.findByText("Title is required")).toBeInTheDocument();
    expect(await screen.findByText("Text is required")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("rejects whitespace-only titles and over-limit title/text lengths", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({ mutate }),
    });

    render(<AddSourceModal />);

    const titleInput = screen.getByLabelText("Title");
    const textInput = screen.getByLabelText("Text");

    await user.type(titleInput, "   ");
    await user.type(textInput, "Some text");
    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(await screen.findByText("Title is required")).toBeInTheDocument();

    fireEvent.change(titleInput, { target: { value: "a".repeat(201) } });
    fireEvent.change(textInput, {
      target: { value: "x".repeat(1_000_001) },
    });
    await user.click(screen.getByRole("button", { name: "Add source" }));

    expect(
      await screen.findByText("Title must be 200 characters or fewer"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Text must be 1,000,000 characters or fewer"),
    ).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("submits trimmed values to the createPaste mutation", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({ mutate }),
    });

    render(<AddSourceModal />);

    await user.type(screen.getByLabelText("Title"), "  Refund Policy  ");
    await user.type(
      screen.getByLabelText("Text"),
      "Customers can request a refund within 30 days.",
    );
    await user.click(screen.getByRole("button", { name: "Add source" }));

    await waitFor(() => {
      expect(mutate).toHaveBeenCalledWith({
        title: "Refund Policy",
        text: "Customers can request a refund within 30 days.",
      });
    });
  });

  it("disables fields and actions while pending and blocks close", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({
        mutate,
        isPending: true,
      }),
    });

    render(<AddSourceModal />);

    expect(screen.getByLabelText("Title")).toBeDisabled();
    expect(screen.getByLabelText("Text")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Adding source..." }),
    ).toBeDisabled();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("closes via Cancel and clears selected source", async () => {
    const user = userEvent.setup();
    const close = mockAddSourceContext();

    render(<AddSourceModal />);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(close.setAction).toHaveBeenCalledWith(null);
    expect(close.setSelectedSource).toHaveBeenCalledWith(null);
  });

  it("keeps entered fields visible when the mutation is in an error state", async () => {
    const user = userEvent.setup();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({
        isError: true,
        error: new Error("Failed to add source"),
      }),
    });

    render(<AddSourceModal />);

    await user.type(screen.getByLabelText("Title"), "Draft title");
    await user.type(screen.getByLabelText("Text"), "Draft text");

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Draft title");
    expect(screen.getByLabelText("Text")).toHaveValue("Draft text");
  });

  it("resets form fields by unmounting the form when closed and reopened", async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(SourceContext, "useSourceContext");

    spy.mockReturnValue(createSourceContextValue({ action: "create" }));
    const { rerender } = render(<AddSourceModal />);

    await user.type(screen.getByLabelText("Title"), "Draft title");
    expect(screen.getByLabelText("Title")).toHaveValue("Draft title");

    spy.mockReturnValue(createSourceContextValue({ action: null }));
    rerender(<AddSourceModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    spy.mockReturnValue(createSourceContextValue({ action: "create" }));
    rerender(<AddSourceModal />);
    expect(screen.getByLabelText("Title")).toHaveValue("");
  });
});
