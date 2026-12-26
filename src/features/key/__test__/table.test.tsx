import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import { KeyTable } from "../components/table";
import * as KeyContext from "../context";
import { buildMcpConfigSnippet, PLACEHOLDER_API_KEY } from "../format";
import {
  createKeyContextValue,
  createKeyListItem,
  createKeyListQuery,
  installClipboardMock,
  keyListItemFixture,
} from "./fixtures";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockKeyTableContext = (
  overrides: Parameters<typeof createKeyContextValue>[0] = {},
) => {
  const value = createKeyContextValue(overrides);
  vi.spyOn(KeyContext, "useKeyContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("KeyTable", () => {
  it("renders a loading status without fabricated rows", () => {
    mockKeyTableContext({
      listQuery: createKeyListQuery({ data: undefined, isLoading: true }),
    });

    render(<KeyTable />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading API keys...");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("renders an error state and retries the list query", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockKeyTableContext({
      listQuery: createKeyListQuery({
        data: undefined,
        isError: true,
        error: new Error("Service unavailable"),
        refetch,
      }),
    });

    render(<KeyTable />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't load API keys",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable");

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("renders the empty state and opens the create key dialog", async () => {
    const user = userEvent.setup();
    const { setAction, setSelectedKey } = mockKeyTableContext();

    render(<KeyTable />);

    expect(screen.getByText("No API keys yet")).toBeInTheDocument();
    expect(screen.getByText(/create a workspace api key/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create API key" }));
    expect(setSelectedKey).toHaveBeenCalledWith(null);
    expect(setAction).toHaveBeenCalledWith("create");
  });

  it("renders active and revoked keys with prefixes, dates, status badges and row actions", () => {
    const activeKey = createKeyListItem({
      name: "Production key",
      lastUsedAt: new Date("2026-01-16T12:00:00.000Z"),
    });
    const revokedKey = createKeyListItem({
      id: "22222222-2222-4222-8222-222222222222",
      name: "Old laptop",
      keyPrefix: "mkb_revoked1",
      createdAt: new Date("2026-01-10T10:00:00.000Z"),
      lastUsedAt: null,
      revokedAt: new Date("2026-01-12T10:00:00.000Z"),
    });
    mockKeyTableContext({
      listQuery: createKeyListQuery({
        data: [activeKey, revokedKey],
      }),
    });

    render(<KeyTable />);

    expect(
      screen.getByRole("table", { name: "Workspace API keys" }),
    ).toBeInTheDocument();
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(3);

    const activeRow = rows[1];
    const revokedRow = rows[2];
    if (!activeRow || !revokedRow) {
      throw new Error("Expected key rows");
    }

    expect(within(activeRow).getByText("Production key")).toBeInTheDocument();
    expect(within(activeRow).getByText("mkb_abcd1234…")).toBeInTheDocument();
    expect(within(activeRow).getByText("Jan 15, 2026")).toBeInTheDocument();
    expect(within(activeRow).getByText("Jan 16, 2026")).toBeInTheDocument();
    expect(within(activeRow).getByText("Active")).toBeInTheDocument();
    expect(
      within(activeRow).getByRole("button", {
        name: "Copy config for Production key",
      }),
    ).toBeInTheDocument();
    expect(
      within(activeRow).getByRole("button", {
        name: "Revoke Production key",
      }),
    ).toBeInTheDocument();

    expect(within(revokedRow).getByText("Old laptop")).toBeInTheDocument();
    expect(within(revokedRow).getByText("mkb_revoked1…")).toBeInTheDocument();
    expect(within(revokedRow).getByText("Never")).toBeInTheDocument();
    expect(within(revokedRow).getByText("Revoked")).toBeInTheDocument();
    expect(
      within(revokedRow).queryByRole("button", { name: /Copy config/i }),
    ).not.toBeInTheDocument();
    expect(
      within(revokedRow).queryByRole("button", { name: /Revoke/i }),
    ).not.toBeInTheDocument();
  });

  it("copies the MCP config with the placeholder key, never a real key", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    installClipboardMock(writeText);
    mockKeyTableContext({
      listQuery: createKeyListQuery({ data: [keyListItemFixture] }),
    });

    render(<KeyTable />);

    await user.click(
      screen.getByRole("button", { name: "Copy config for Production key" }),
    );

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        buildMcpConfigSnippet(window.location.origin, PLACEHOLDER_API_KEY),
      );
    });
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("<api-key>");
    expect(copied).toContain(`${window.location.origin}/mcp`);
    expect(copied).toContain("Authorization");
    expect(copied).toContain("Bearer <api-key>");
    expect(toast.success).toHaveBeenCalledWith("MCP config copied");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("reports a clipboard failure when copying config", async () => {
    const user = userEvent.setup();
    installClipboardMock(vi.fn().mockRejectedValue(new Error("denied")));
    mockKeyTableContext({
      listQuery: createKeyListQuery({ data: [keyListItemFixture] }),
    });

    render(<KeyTable />);

    await user.click(
      screen.getByRole("button", { name: "Copy config for Production key" }),
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to copy config");
    });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("selects a key and opens the revoke confirmation dialog", async () => {
    const user = userEvent.setup();
    const { setSelectedKey, setAction } = mockKeyTableContext({
      listQuery: createKeyListQuery({ data: [keyListItemFixture] }),
    });

    render(<KeyTable />);

    await user.click(
      screen.getByRole("button", { name: "Revoke Production key" }),
    );

    expect(setSelectedKey).toHaveBeenCalledWith(keyListItemFixture);
    expect(setAction).toHaveBeenCalledWith("revoke");
  });
});
