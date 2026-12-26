import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as KeyContext from "../context";
import { RevokeKeyModal } from "../modals/revoke-key";
import {
  createKeyContextValue,
  createKeyListItem,
  createMutationFixture,
} from "./fixtures";

const mockRevokeContext = (
  overrides: Parameters<typeof createKeyContextValue>[0] = {},
) => {
  const value = createKeyContextValue({
    action: "revoke",
    selectedKey: createKeyListItem(),
    ...overrides,
  });
  vi.spyOn(KeyContext, "useKeyContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("RevokeKeyModal", () => {
  it("renders only when action is revoke with a selected key", () => {
    mockRevokeContext({ action: null });

    const { rerender } = render(<RevokeKeyModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    vi.spyOn(KeyContext, "useKeyContext").mockReturnValue(
      createKeyContextValue({ action: "revoke", selectedKey: null }),
    );
    rerender(<RevokeKeyModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the selected key name, prefix, and 401 warning", () => {
    mockRevokeContext();

    render(<RevokeKeyModal />);

    const dialog = screen.getByRole("dialog", { name: "Revoke API key?" });
    expect(dialog).toHaveTextContent("Production key");
    expect(dialog).toHaveTextContent("mkb_abcd1234");
    expect(dialog).toHaveTextContent(/immediately receive 401/i);
    expect(dialog).toHaveTextContent(/cannot be undone/i);
  });

  it("cancels and clears the action and selection", async () => {
    const user = userEvent.setup();
    const context = mockRevokeContext();

    render(<RevokeKeyModal />);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(context.setAction).toHaveBeenCalledWith(null);
    expect(context.setSelectedKey).toHaveBeenCalledWith(null);
    expect(context.revokeMutation.mutate).not.toHaveBeenCalled();
  });

  it("confirms revocation with the selected key id", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    const context = mockRevokeContext({
      revokeMutation: createMutationFixture({ mutate }),
    });

    render(<RevokeKeyModal />);

    await user.click(screen.getByRole("button", { name: "Revoke key" }));

    expect(mutate).toHaveBeenCalledWith({ id: context.selectedKey?.id });
  });

  it("disables actions and blocks close while revocation is pending", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockRevokeContext({
      revokeMutation: createMutationFixture({ mutate, isPending: true }),
    });

    render(<RevokeKeyModal />);

    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Revoking..." })).toBeDisabled();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });
});
