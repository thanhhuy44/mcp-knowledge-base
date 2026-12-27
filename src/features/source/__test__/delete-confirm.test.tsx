import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as SourceContext from "../context";
import { DeleteConfirmModal } from "../modals/delete-confirm";
import {
  createMutationFixture,
  createSourceContextValue,
  createSourceListItem,
} from "./fixtures";

const mockDeleteContext = (
  overrides: Parameters<typeof createSourceContextValue>[0] = {},
) => {
  const value = createSourceContextValue({
    action: "delete",
    selectedSource: createSourceListItem(),
    ...overrides,
  });
  vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DeleteConfirmModal", () => {
  it("renders only when action is delete with a selected source", () => {
    mockDeleteContext({ action: null });

    const { rerender } = render(<DeleteConfirmModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(
      createSourceContextValue({ action: "delete", selectedSource: null }),
    );
    rerender(<DeleteConfirmModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the selected source title and permanent removal warning", () => {
    mockDeleteContext();

    render(<DeleteConfirmModal />);

    const dialog = screen.getByRole("dialog", { name: "Delete source?" });
    expect(dialog).toHaveTextContent("Refund Policy");
    expect(dialog).toHaveTextContent(/chunks/);
    expect(dialog).toHaveTextContent(/queued ingestion job/);
    expect(dialog).toHaveTextContent(/cannot be undone/);
  });

  it("cancels and clears the action and selection", async () => {
    const user = userEvent.setup();
    const context = mockDeleteContext();

    render(<DeleteConfirmModal />);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(context.setAction).toHaveBeenCalledWith(null);
    expect(context.setSelectedSource).toHaveBeenCalledWith(null);
    expect(context.deleteMutation.mutate).not.toHaveBeenCalled();
  });

  it("confirms deletion with the selected source id", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    const context = mockDeleteContext({
      deleteMutation: createMutationFixture({ mutate }),
    });

    render(<DeleteConfirmModal />);

    await user.click(screen.getByRole("button", { name: "Delete source" }));

    expect(mutate).toHaveBeenCalledWith({ id: context.selectedSource?.id });
  });

  it("disables actions and blocks close while deletion is pending", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockDeleteContext({
      deleteMutation: createMutationFixture({ mutate, isPending: true }),
    });

    render(<DeleteConfirmModal />);

    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deleting..." })).toBeDisabled();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });
});
