import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { KeyHeader } from "../components/header";
import * as KeyContext from "../context";
import { createKeyContextValue, createKeyListItem } from "./fixtures";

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

describe("KeyHeader", () => {
  it("renders the MCP Keys heading and helper copy", () => {
    mockKeyContext();

    render(<KeyHeader />);

    expect(
      screen.getByRole("heading", { name: "MCP Keys", level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/create workspace api keys for external mcp clients/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/shown in full only once/i)).toBeInTheDocument();
  });

  it("opens the create key dialog and clears any selected key", async () => {
    const user = userEvent.setup();
    const { setAction, setSelectedKey } = mockKeyContext({
      selectedKey: createKeyListItem(),
    });

    render(<KeyHeader />);

    await user.click(screen.getByRole("button", { name: "Create API key" }));

    expect(setSelectedKey).toHaveBeenCalledWith(null);
    expect(setAction).toHaveBeenCalledWith("create");
  });
});
