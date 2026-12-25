import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Nav } from "../components/nav";
import * as ShellContext from "../context";
import type { ShellContextType, ShellSection } from "../context";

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

const shellUser = {
  id: "user-1",
  name: "Ada Lovelace",
  email: "ada@example.com",
};

const createContextValue = (
  overrides: Partial<ShellContextType> = {},
): ShellContextType => ({
  user: shellUser,
  activeSection: "sources",
  isMobileNavOpen: false,
  toggleMobileNav: vi.fn(),
  closeMobileNav: vi.fn(),
  logout: vi.fn(),
  isLoggingOut: false,
  logoutError: null,
  ...overrides,
});

const mockShellContext = (
  overrides: Partial<ShellContextType> = {},
): ShellContextType => {
  const value = createContextValue(overrides);
  vi.spyOn(ShellContext, "useShellContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Nav", () => {
  it("renders exactly the three workspace links with typed destinations", () => {
    mockShellContext();

    render(<Nav />);

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(3);
    expect(links.map((link) => link.textContent)).toEqual([
      "Sources",
      "Chat",
      "MCP Keys",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/sources",
      "/chat",
      "/keys",
    ]);
  });

  it.each<{ section: ShellSection; label: string }>([
    { section: "sources", label: "Sources" },
    { section: "chat", label: "Chat" },
    { section: "keys", label: "MCP Keys" },
  ])(
    "marks the $label link as the current page for $section",
    ({ section, label }) => {
      mockShellContext({ activeSection: section });

      render(<Nav />);

      const nav = screen.getByRole("navigation", { name: "Workspace" });
      const currentLink = within(nav).getByRole("link", { name: label });
      expect(currentLink).toHaveAttribute("aria-current", "page");
      expect(currentLink).toHaveAttribute("data-active", "true");
      expect(currentLink.className).toContain("bg-sidebar-accent");

      const otherLinks = within(nav)
        .getAllByRole("link")
        .filter((link) => link !== currentLink);
      for (const otherLink of otherLinks) {
        expect(otherLink).not.toHaveAttribute("aria-current");
        expect(otherLink).toHaveAttribute("data-active", "false");
      }
    },
  );

  it("shows the signed-in identity and a plain personal workspace label", () => {
    mockShellContext();

    render(<Nav />);

    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByText("Personal workspace")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /personal workspace/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sign out" }),
    ).toBeInTheDocument();
  });

  it("toggles the inline mobile disclosure and closes it when a link is chosen", async () => {
    const user = userEvent.setup();
    const toggleMobileNav = vi.fn();
    const closeMobileNav = vi.fn();
    mockShellContext({
      isMobileNavOpen: false,
      toggleMobileNav,
      closeMobileNav,
    });

    const { rerender } = render(<Nav />);

    const openButton = screen.getByRole("button", { name: "Open menu" });
    expect(openButton).toHaveAttribute("aria-expanded", "false");
    expect(openButton).toHaveAttribute("aria-controls", "shell-navigation");

    await user.click(openButton);
    expect(toggleMobileNav).toHaveBeenCalledTimes(1);

    mockShellContext({
      isMobileNavOpen: true,
      toggleMobileNav,
      closeMobileNav,
    });
    rerender(<Nav />);

    expect(screen.getByRole("button", { name: "Close menu" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    await user.click(screen.getByRole("link", { name: "Sources" }));
    expect(closeMobileNav).toHaveBeenCalledTimes(1);
  });

  it("activates the mobile disclosure from the keyboard", async () => {
    const user = userEvent.setup();
    const toggleMobileNav = vi.fn();
    mockShellContext({ toggleMobileNav });

    render(<Nav />);

    const openButton = screen.getByRole("button", { name: "Open menu" });
    openButton.focus();
    await user.keyboard("{Enter}");

    expect(toggleMobileNav).toHaveBeenCalledTimes(1);
  });

  it("calls logout from the signed-in account control", async () => {
    const user = userEvent.setup();
    const logout = vi.fn();
    mockShellContext({ logout });

    render(<Nav />);

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("shows a safe logout error and keeps the account available", () => {
    mockShellContext({
      logoutError:
        "We couldn't sign you out. Check your connection and try again.",
    });

    render(<Nav />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "We couldn't sign you out. Check your connection and try again.",
    );
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });

  it("disables logout while pending and prevents duplicate activation", async () => {
    const user = userEvent.setup();
    const logout = vi.fn();
    mockShellContext({ isLoggingOut: true, logout });

    render(<Nav />);

    const pendingButton = screen.getByRole("button", {
      name: "Signing out...",
    });
    expect(pendingButton).toBeDisabled();

    await user.click(pendingButton);
    expect(logout).not.toHaveBeenCalled();
  });
});
