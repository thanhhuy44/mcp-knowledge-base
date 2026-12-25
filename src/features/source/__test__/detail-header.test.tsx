import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SourceDetailHeader } from "../components/detail-header";
import * as DetailContext from "../context/detail";
import {
  createDetailQuery,
  createSourceDetail,
  createSourceDetailContextValue,
} from "./fixtures";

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

const mockDetailContext = (
  overrides: Parameters<typeof createSourceDetailContextValue>[0] = {},
) => {
  const value = createSourceDetailContextValue(overrides);
  vi.spyOn(DetailContext, "useSourceDetailContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SourceDetailHeader", () => {
  it("renders the back link, source title and kind/status badges", () => {
    mockDetailContext({
      detailQuery: createDetailQuery({
        data: createSourceDetail({ kind: "paste", status: "ready" }),
      }),
    });

    render(<SourceDetailHeader />);

    expect(screen.getByRole("link", { name: "Sources" })).toHaveAttribute(
      "href",
      "/sources",
    );
    expect(
      screen.getByRole("heading", { name: "Refund Policy", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Paste")).toBeInTheDocument();
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("keeps the back link available while data is not loaded", () => {
    mockDetailContext({
      detailQuery: createDetailQuery({ data: undefined, isLoading: true }),
    });

    render(<SourceDetailHeader />);

    expect(screen.getByRole("link", { name: "Sources" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });
});
