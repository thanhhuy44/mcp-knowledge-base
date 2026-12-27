import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as KeyContext from "../context";
import { KeysPage, KeysPageContent } from "../index";
import {
  createdKeyFixture,
  createKeyContextValue,
  createKeyListItem,
} from "./fixtures";

const mockKeyContext = (
  overrides: Parameters<typeof createKeyContextValue>[0] = {},
) => {
  const value = createKeyContextValue(overrides);
  vi.spyOn(KeyContext, "useKeyContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("KeysPageContent", () => {
  it("renders the header, empty table, and no modals for action null", () => {
    mockKeyContext();

    render(<KeysPageContent />);

    expect(
      screen.getByRole("heading", { name: "MCP Keys", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText("No API keys yet")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders the create key modal only when action is create", () => {
    mockKeyContext({ action: "create" });

    render(<KeysPageContent />);

    expect(
      screen.getByRole("dialog", { name: "Create API key" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Revoke API key?" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "API key created" }),
    ).not.toBeInTheDocument();
  });

  it("renders the revoke confirmation modal only for action revoke with a selected key", () => {
    mockKeyContext({
      action: "revoke",
      selectedKey: createKeyListItem(),
    });

    render(<KeysPageContent />);

    expect(
      screen.getByRole("dialog", { name: "Revoke API key?" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Create API key" }),
    ).not.toBeInTheDocument();
  });

  it("renders the one-time created key modal when a key was just created", () => {
    mockKeyContext({ createdKey: createdKeyFixture });

    render(<KeysPageContent />);

    expect(
      screen.getByRole("dialog", { name: "API key created" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Full API key")).toHaveTextContent(
      createdKeyFixture.key,
    );
  });
});

describe("KeysPage", () => {
  it("wraps page content in the key context provider", () => {
    mockKeyContext();
    const providerSpy = vi
      .spyOn(KeyContext, "KeyContextProvider")
      .mockImplementation(({ children }) => <>{children}</>);

    render(<KeysPage />);

    expect(providerSpy).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("heading", { name: "MCP Keys", level: 1 }),
    ).toBeInTheDocument();
  });
});
