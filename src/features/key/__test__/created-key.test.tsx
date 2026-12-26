import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as KeyContext from "../context";
import { buildMcpConfigSnippet } from "../format";
import { CreatedKeyModal } from "../modals/created-key";
import {
  createdKeyFixture,
  createKeyContextValue,
  installClipboardMock,
} from "./fixtures";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockCreatedKeyContext = (
  overrides: Parameters<typeof createKeyContextValue>[0] = {},
) => {
  const value = createKeyContextValue({
    createdKey: createdKeyFixture,
    ...overrides,
  });
  vi.spyOn(KeyContext, "useKeyContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("CreatedKeyModal", () => {
  it("renders nothing when there is no newly created key", () => {
    mockCreatedKeyContext({ createdKey: null });

    render(<CreatedKeyModal />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText(createdKeyFixture.key)).not.toBeInTheDocument();
  });

  it("shows the full key once with a one-time warning and origin-based MCP config", () => {
    mockCreatedKeyContext({ action: null });

    render(<CreatedKeyModal />);

    const dialog = screen.getByRole("dialog", { name: "API key created" });
    expect(dialog).toHaveTextContent(/shown only once/i);
    expect(dialog).toHaveTextContent(/copy this key now/i);
    expect(screen.getByLabelText("Full API key")).toHaveTextContent(
      createdKeyFixture.key,
    );

    const snippet = buildMcpConfigSnippet(
      window.location.origin,
      createdKeyFixture.key,
    );
    const configBlock = screen.getByLabelText("MCP client config");
    expect(JSON.parse(configBlock.textContent ?? "")).toEqual(
      JSON.parse(snippet),
    );
    expect(configBlock).toHaveTextContent(`${window.location.origin}/mcp`);
    expect(configBlock).toHaveTextContent(`Bearer ${createdKeyFixture.key}`);
  });

  it("copies the full key and reports success", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    installClipboardMock(writeText);
    mockCreatedKeyContext();

    render(<CreatedKeyModal />);

    await user.click(screen.getByRole("button", { name: "Copy key" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(createdKeyFixture.key);
    });
    expect(toast.success).toHaveBeenCalledWith("API key copied");
  });

  it("copies the MCP config containing the full key", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    installClipboardMock(writeText);
    mockCreatedKeyContext();

    render(<CreatedKeyModal />);

    await user.click(screen.getByRole("button", { name: "Copy config" }));

    const expected = buildMcpConfigSnippet(
      window.location.origin,
      createdKeyFixture.key,
    );
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expected);
    });
    expect(toast.success).toHaveBeenCalledWith("MCP config copied");
  });

  it("reports clipboard failures for both copy buttons", async () => {
    const user = userEvent.setup();
    installClipboardMock(vi.fn().mockRejectedValue(new Error("denied")));
    mockCreatedKeyContext();

    render(<CreatedKeyModal />);

    await user.click(screen.getByRole("button", { name: "Copy key" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to copy API key");
    });

    await user.click(screen.getByRole("button", { name: "Copy config" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to copy config");
    });
  });

  it("dismisses via Done and removes the key from the document", async () => {
    const user = userEvent.setup();
    const context = mockCreatedKeyContext();

    const { rerender } = render(<CreatedKeyModal />);

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(context.dismissCreatedKey).toHaveBeenCalledTimes(1);

    vi.spyOn(KeyContext, "useKeyContext").mockReturnValue(
      createKeyContextValue({ createdKey: null }),
    );
    rerender(<CreatedKeyModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText(createdKeyFixture.key)).not.toBeInTheDocument();
  });

  it("dismisses on Escape", async () => {
    const user = userEvent.setup();
    const context = mockCreatedKeyContext();

    render(<CreatedKeyModal />);

    await user.keyboard("{Escape}");
    expect(context.dismissCreatedKey).toHaveBeenCalledTimes(1);
  });
});
