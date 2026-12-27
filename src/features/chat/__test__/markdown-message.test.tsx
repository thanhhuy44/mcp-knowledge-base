import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MarkdownMessage } from "../components/markdown-message";

describe("MarkdownMessage", () => {
  it("renders GFM markdown structure and safe links", () => {
    render(
      <MarkdownMessage
        content={[
          "**Bold text** and ~~removed~~.",
          "",
          "- First item",
          "- Second item",
          "",
          "| Plan | Price |",
          "| --- | --- |",
          "| Starter | $0 |",
          "",
          "See [the guide](https://example.com/guide) and `inline code`.",
        ].join("\n")}
      />,
    );

    expect(screen.getByText("Bold text").tagName).toBe("STRONG");
    expect(screen.getByText("removed").tagName).toBe("DEL");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "the guide" })).toHaveAttribute(
      "href",
      "https://example.com/guide",
    );
    expect(screen.getByText("inline code").tagName).toBe("CODE");
  });

  it("does not inject raw HTML elements such as script or img", () => {
    const { container } = render(
      <MarkdownMessage
        content={
          'Before <script>window.__chatXss = true</script> <img src="x" onerror="window.__chatXss = true" /> <b>raw</b> after'
        }
      />,
    );

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText(/Before/)).toHaveTextContent("Before");
    expect(screen.getByText(/after/)).toBeInTheDocument();
  });

  it("rejects unsafe link protocols through the default URL transform", () => {
    const { container } = render(
      <MarkdownMessage content="[unsafe](javascript:alert(1))" />,
    );

    const link = container.querySelector("a");
    expect(link).not.toBeNull();
    expect((link?.getAttribute("href") ?? "").toLowerCase()).not.toMatch(
      /^javascript:/,
    );
    expect(container.querySelector('[href^="javascript:"]')).toBeNull();
  });
});
