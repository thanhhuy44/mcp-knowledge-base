import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ShellPlaceholder } from "../components/placeholder";
import * as ShellContext from "../context";
import type { ShellSection } from "../context";
import { createShellContextValue } from "./fixtures";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ShellPlaceholder", () => {
  it.each<{
    section: ShellSection;
    title: string;
    purpose: RegExp;
  }>([
    {
      section: "sources",
      title: "Sources",
      purpose: /documents added to this workspace/i,
    },
    {
      section: "chat",
      title: "Chat",
      purpose: /cited answers grounded in your workspace sources/i,
    },
    {
      section: "keys",
      title: "MCP Keys",
      purpose: /workspace api keys for connecting external mcp clients/i,
    },
  ])(
    "renders the truthful $title placeholder for the active section",
    ({ section, title, purpose }) => {
      vi.spyOn(ShellContext, "useShellContext").mockReturnValue(
        createShellContextValue({ activeSection: section }),
      );

      render(<ShellPlaceholder />);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByText(purpose)).toBeInTheDocument();
      expect(screen.getByText(/not available yet/i)).toBeInTheDocument();
      expect(screen.queryAllByRole("button")).toHaveLength(0);
      expect(screen.queryAllByRole("link")).toHaveLength(0);
      expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    },
  );
});
