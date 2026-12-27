import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CitationList } from "../components/citation-list";
import { createCitation } from "./fixtures";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof TanstackRouter>();
  return {
    ...actual,
    Link: ({
      children,
      to,
      params,
      ...props
    }: ComponentProps<"a"> & {
      to: string;
      params?: Record<string, string>;
    }): ReactElement => {
      const href = Object.entries(params ?? {}).reduce(
        (path, [key, value]) => path.replace(`$${key}`, value),
        to,
      );
      return (
        <a href={href} {...props}>
          {children}
        </a>
      );
    },
  };
});

describe("CitationList", () => {
  it("renders numbered source cards linking to source detail with snippet", () => {
    const first = createCitation({
      sourceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      sourceTitle: "Refund Policy",
      snippet: "Customers can request a refund within 30 days.",
    });
    const second = createCitation({
      chunkId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      sourceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      sourceTitle: "Plans & Pricing",
      snippet: "Starter is free and Pro is $20 per month.",
    });

    render(
      <CitationList
        content="Refund within 30 days [1] and pricing [2]."
        citations={[first, second]}
      />,
    );

    expect(
      screen.getByRole("list", { name: "Sources cited" }),
    ).toBeInTheDocument();
    const firstLink = screen.getByRole("link", {
      name: /\[1\].*Refund Policy/,
    });
    expect(firstLink).toHaveAttribute("href", `/sources/${first.sourceId}`);
    expect(firstLink).toHaveTextContent(first.snippet);

    const secondLink = screen.getByRole("link", {
      name: /\[2\].*Plans & Pricing/,
    });
    expect(secondLink).toHaveAttribute("href", `/sources/${second.sourceId}`);
    expect(secondLink).toHaveTextContent(second.snippet);
  });

  it("uses unique marker first-occurrence numbers and falls back to index numbers", () => {
    const first = createCitation({ sourceTitle: "First Source" });
    const second = createCitation({
      chunkId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      sourceId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      sourceTitle: "Second Source",
    });

    const { rerender } = render(
      <CitationList content="Only marker [2] then [2]." citations={[first]} />,
    );

    expect(
      screen.getByRole("link", { name: /\[2\].*First Source/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Second Source/ }),
    ).not.toBeInTheDocument();

    rerender(
      <CitationList
        content="No markers in answer."
        citations={[first, second]}
      />,
    );

    expect(
      screen.getByRole("link", { name: /\[1\].*First Source/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /\[2\].*Second Source/ }),
    ).toBeInTheDocument();
  });

  it("renders nothing when there are no citations", () => {
    const { container } = render(
      <CitationList content="Answer with marker [1]." citations={[]} />,
    );

    expect(container).toBeEmptyDOMElement();
    expect(
      screen.queryByRole("list", { name: "Sources cited" }),
    ).not.toBeInTheDocument();
  });
});
