import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LandingPage } from "@/features/landing";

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
      screen.getByRole("heading", {
        level: 1,
        name: "Ask your docs. See the source.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /a knowledge base for asking questions about your documents and checking the passages behind the answers/i,
      ),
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
