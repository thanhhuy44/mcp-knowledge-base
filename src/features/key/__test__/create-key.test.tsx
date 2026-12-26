import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as KeyContext from "../context";
import { CreateKeyModal } from "../modals/create-key";
import {
  createdKeyFixture,
  createKeyContextValue,
  createMutationFixture,
} from "./fixtures";

const mockCreateKeyContext = (
  overrides: Parameters<typeof createKeyContextValue>[0] = {},
) => {
  const value = createKeyContextValue({
    action: "create",
    ...overrides,
  });
  vi.spyOn(KeyContext, "useKeyContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CreateKeyModal", () => {
  it("renders nothing when action is not create", () => {
    mockCreateKeyContext({ action: null });

    const { rerender } = render(<CreateKeyModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    vi.spyOn(KeyContext, "useKeyContext").mockReturnValue(
      createKeyContextValue({ action: "revoke" }),
    );
    rerender(<CreateKeyModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders the create form when action is create", () => {
    mockCreateKeyContext();

    render(<CreateKeyModal />);

    const dialog = screen.getByRole("dialog", { name: "Create API key" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("");
    expect(screen.getByText(/shown in full only once/i)).toBeInTheDocument();
  });

  it("shows validation errors for empty, whitespace-only, and over-limit names", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockCreateKeyContext({
      createMutation: createMutationFixture({ mutate }),
    });

    render(<CreateKeyModal />);

    const nameInput = screen.getByLabelText("Name");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(await screen.findByText("Name is required")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();

    await user.type(nameInput, "   ");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(await screen.findByText("Name is required")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();

    await user.clear(nameInput);
    await user.click(nameInput);
    await user.paste("x".repeat(81));
    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(
      await screen.findByText("Name must be 80 characters or fewer"),
    ).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("submits a trimmed name to the create mutation", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockCreateKeyContext({
      createMutation: createMutationFixture({ mutate }),
    });

    render(<CreateKeyModal />);

    await user.type(screen.getByLabelText("Name"), "  Production key  ");
    await user.click(screen.getByRole("button", { name: "Create key" }));

    await waitFor(() => {
      expect(mutate).toHaveBeenCalledWith({ name: "Production key" });
    });
  });

  it("disables fields and actions while pending and blocks close", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    const context = mockCreateKeyContext({
      createMutation: createMutationFixture({ mutate, isPending: true }),
    });

    render(<CreateKeyModal />);

    expect(screen.getByLabelText("Name")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Creating..." })).toBeDisabled();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
    expect(context.setAction).not.toHaveBeenCalled();
  });

  it("closes via Cancel and clears the selected key", async () => {
    const user = userEvent.setup();
    const context = mockCreateKeyContext();

    render(<CreateKeyModal />);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(context.setAction).toHaveBeenCalledWith(null);
    expect(context.setSelectedKey).toHaveBeenCalledWith(null);
  });

  it("keeps entered values visible when the mutation is in an error state", async () => {
    const user = userEvent.setup();
    mockCreateKeyContext({
      createMutation: createMutationFixture({
        isError: true,
        error: new Error("Maximum of 20 active API keys reached"),
      }),
    });

    render(<CreateKeyModal />);

    await user.type(screen.getByLabelText("Name"), "Draft key");

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("Draft key");
  });

  it("resets form fields by unmounting the form when closed and reopened", async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(KeyContext, "useKeyContext");

    spy.mockReturnValue(createKeyContextValue({ action: "create" }));
    const { rerender } = render(<CreateKeyModal />);

    await user.type(screen.getByLabelText("Name"), "Draft key");
    expect(screen.getByLabelText("Name")).toHaveValue("Draft key");

    spy.mockReturnValue(createKeyContextValue({ action: null }));
    rerender(<CreateKeyModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    spy.mockReturnValue(createKeyContextValue({ action: "create" }));
    rerender(<CreateKeyModal />);
    expect(screen.getByLabelText("Name")).toHaveValue("");
  });

  it("does not show the created key modal content from this form", () => {
    mockCreateKeyContext({ createdKey: createdKeyFixture });

    render(<CreateKeyModal />);

    expect(screen.queryByText(createdKeyFixture.key)).not.toBeInTheDocument();
  });
});
