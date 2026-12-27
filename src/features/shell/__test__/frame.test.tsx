import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ShellFrame } from "../components/frame";
import * as ShellContext from "../context";
import { createShellContextValue } from "./fixtures";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof TanstackRouter>();
  return {
    ...actual,
    Link: ({
      children,
      to,
      onClick,
      ...props
    }: ComponentProps<"a"> & { to: string }): ReactElement => (
      <a
        href={to}
        onClick={(event) => {
          event.preventDefault();
          onClick?.(event);
        }}
        {...props}
      >
        {children}
      </a>
    ),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ShellFrame", () => {
  it("provides a skip link, navigation and flexible main content region", () => {
    vi.spyOn(ShellContext, "useShellContext").mockReturnValue(
      createShellContextValue(),
    );

    render(
      <ShellFrame>
        <h1>Sources page</h1>
      </ShellFrame>,
    );

    const skipLink = screen.getByRole("link", { name: "Skip to main content" });
    expect(skipLink).toHaveAttribute("href", "#main-content");

    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "main-content");
    expect(main).toHaveAttribute("tabindex", "-1");
    expect(main.className).toContain("min-w-0");
    expect(
      within(main).getByRole("heading", { name: "Sources page" }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("navigation", { name: "Workspace" }),
    ).toBeInTheDocument();
  });
});
