import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/utils";

import * as ShellContext from "../context";
import { AppShell } from "../index";
import { createShellContextValue, shellUser } from "./fixtures";

const { mockNavigate } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
}));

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
    useLocation: () => ({ pathname: "/sources" }),
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/lib/auth/client", () => ({
  authClient: {
    signOut: vi.fn(),
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AppShell", () => {
  it("wraps navigation and page content in the shell provider", () => {
    vi.spyOn(ShellContext, "useShellContext").mockReturnValue(
      createShellContextValue(),
    );

    renderWithProviders(
      <AppShell user={shellUser}>
        <h1>Child page</h1>
      </AppShell>,
    );

    expect(
      screen.getByRole("navigation", { name: "Workspace" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Personal workspace")).toBeInTheDocument();

    const main = screen.getByRole("main");
    expect(
      within(main).getByRole("heading", { name: "Child page" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sign out" }),
    ).toBeInTheDocument();
  });
});
