import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as DetailContext from "../context/detail";
import { SourceDetailContent, SourceDetailPage } from "../detail";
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

describe("SourceDetailContent", () => {
  it("renders a loading state with the back link", () => {
    mockDetailContext({
      detailQuery: createDetailQuery({
        data: undefined,
        isLoading: true,
      }),
    });

    render(<SourceDetailContent />);

    expect(screen.getByRole("link", { name: "Sources" })).toHaveAttribute(
      "href",
      "/sources",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading source...");
    expect(screen.queryByText("Source text")).not.toBeInTheDocument();
  });

  it("renders an unavailable error state with retry and back link", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockDetailContext({
      detailQuery: createDetailQuery({
        data: undefined,
        isError: true,
        error: new Error("Source not found"),
        refetch,
      }),
    });

    render(<SourceDetailContent />);

    expect(screen.getByRole("link", { name: "Sources" })).toHaveAttribute(
      "href",
      "/sources",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Source unavailable");
    expect(screen.getByRole("alert")).toHaveTextContent(/could not be loaded/i);

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("renders loaded header, overview and chunk sections", () => {
    mockDetailContext({
      detailQuery: createDetailQuery({
        data: createSourceDetail({
          title: "Service Handbook",
          rawTextPreview: "Handbook preview",
        }),
      }),
    });

    render(<SourceDetailContent />);

    expect(
      screen.getByRole("heading", { name: "Service Handbook", level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Source text", level: 2 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Chunks", level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Handbook preview")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sources" })).toHaveAttribute(
      "href",
      "/sources",
    );
  });
});

describe("SourceDetailPage", () => {
  it("wraps content in the detail context provider with the source id", () => {
    mockDetailContext();
    let capturedSourceId: string | null = null;
    vi.spyOn(DetailContext, "SourceDetailContextProvider").mockImplementation(
      ({ sourceId, children }) => {
        capturedSourceId = sourceId;
        return <>{children}</>;
      },
    );

    render(<SourceDetailPage sourceId="source-42" />);

    expect(capturedSourceId).toBe("source-42");
    expect(
      screen.getByRole("heading", { name: "Refund Policy", level: 1 }),
    ).toBeInTheDocument();
  });
});
