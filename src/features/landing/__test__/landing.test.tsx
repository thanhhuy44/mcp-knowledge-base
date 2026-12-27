import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LandingPage } from "../index";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    ...props
  }: React.ComponentProps<"a"> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

const renderLanding = (): void => {
  render(<LandingPage />);
};

describe("Landing page", () => {
  it("renders a single h1 with the product promise", () => {
    renderLanding();

    const headings = screen.getAllByRole("heading", { level: 1 });

    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Ask your docs. See the source.",
    );
  });

  it("offers one accessible Sign in link to /login and no fake controls", () => {
    renderLanding();

    const signInLinks = screen.getAllByRole("link", { name: /sign in/i });

    expect(signInLinks).toHaveLength(1);
    expect(signInLinks[0]).toHaveAttribute("href", "/login");

    expect(screen.queryAllByRole("button")).toHaveLength(0);

    for (const link of screen.getAllByRole("link")) {
      const href = link.getAttribute("href");

      expect(href).toBeTruthy();
      expect(href).not.toBe("#");
      expect(href?.startsWith("#")).toBe(false);
    }
  });

  it("shows a static example with a refund question, 30-day answer, [1] marker, and distinct blockquote provenance", () => {
    renderLanding();

    expect(screen.getByText("Example")).toBeVisible();

    expect(
      screen.getByText(/How long do customers have to request a refund\?/),
    ).toBeVisible();

    const thirtyDayMatches = screen.getAllByText(/30[\s-]days?/i);
    expect(thirtyDayMatches.length).toBeGreaterThan(0);
    expect(thirtyDayMatches[0]).toBeVisible();

    const citationMatches = screen.getAllByText(/\[1\]/);
    expect(citationMatches.length).toBeGreaterThan(0);
    expect(citationMatches[0]).toBeVisible();

    const blockquotes = screen.getAllByText(/30[\s-]days?/i, {
      selector: "blockquote",
    });
    expect(blockquotes).toHaveLength(1);
    expect(blockquotes[0]).toBeVisible();
    expect(blockquotes[0]).not.toHaveTextContent(/\[1\]/);

    const answer = thirtyDayMatches.find(
      (element) =>
        element !== blockquotes[0] &&
        element.textContent?.includes("[1]") === true,
    );
    expect(answer).toBeDefined();
    expect(answer).not.toBe(blockquotes[0]);

    expect(document.body).toHaveTextContent(
      /Refund Policy\s*—\s*Acme Cloud Support Handbook/,
    );
  });
});
