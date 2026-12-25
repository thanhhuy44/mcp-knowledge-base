import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LandingPage } from "@/routes/index";

vi.mock("@/features/shell/route-guards", () => ({
  redirectSignedInUser: vi.fn(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof TanstackRouter>();
  return {
    ...actual,
    Link: ({
      children,
      to,
      ...props
    }: ComponentProps<"a"> & { to: string }): ReactElement => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  };
});

describe("LandingPage", () => {
  it("renders a truthful product pitch", () => {
    render(<LandingPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "MCP Knowledge Base" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/turn workspace documents into cited chat answers/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/authenticated mcp server for external ai agents/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/welcome to tanstack start/i),
    ).not.toBeInTheDocument();
  });

  it("links to the sign-in page", () => {
    render(<LandingPage />);

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login",
    );
  });
});
