import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SourceTable } from "../components/table";
import * as SourceContext from "../context";
import { truncateText } from "../format";
import {
  createListQuery,
  createMutationFixture,
  createSourceContextValue,
  createSourceListItem,
  sourceListItemFixture,
} from "./fixtures";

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

const mockTableContext = (
  overrides: Parameters<typeof createSourceContextValue>[0] = {},
) => {
  const value = createSourceContextValue(overrides);
  vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SourceTable", () => {
  it("renders a loading status without fabricated rows", () => {
    mockTableContext({
      listQuery: createListQuery({ data: undefined, isLoading: true }),
    });

    render(<SourceTable />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading sources...");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("renders an error state and retries the list query", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockTableContext({
      listQuery: createListQuery({
        data: undefined,
        isError: true,
        error: new Error("Service unavailable"),
        refetch,
      }),
    });

    render(<SourceTable />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't load sources",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable");

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("renders the unfiltered empty state and opens add source", async () => {
    const user = userEvent.setup();
    const { setAction, setSelectedSource } = mockTableContext({
      listQuery: createListQuery(),
    });

    render(<SourceTable />);

    expect(screen.getByText("No sources yet")).toBeInTheDocument();
    expect(
      screen.getByText(/add a pasted document to start/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(setSelectedSource).toHaveBeenCalledWith(null);
    expect(setAction).toHaveBeenCalledWith("create");
  });

  it("renders the filtered empty state and clears filters", async () => {
    const user = userEvent.setup();
    const { clearFilters } = mockTableContext({
      searchParams: { page: 1, q: "missing" },
    });

    render(<SourceTable />);

    expect(
      screen.getByText("No sources match these filters"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(clearFilters).toHaveBeenCalledTimes(1);
  });

  it("renders an out-of-range page state with navigation instead of false empty copy", async () => {
    const user = userEvent.setup();
    const { setPage } = mockTableContext({
      searchParams: { page: 3 },
      listQuery: createListQuery({
        data: {
          data: [],
          pagination: { page: 3, limit: 10, total: 12 },
        },
      }),
    });

    render(<SourceTable />);

    expect(screen.getByText("No sources on this page")).toBeInTheDocument();
    expect(screen.queryByText("No sources yet")).not.toBeInTheDocument();
    expect(
      screen.queryByText("No sources match these filters"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Go to first page" }));
    expect(setPage).toHaveBeenCalledWith(1);

    await user.click(screen.getByRole("button", { name: "Previous page" }));
    expect(setPage).toHaveBeenCalledWith(2);
  });

  it("renders loaded source metadata, badges, links and row actions", async () => {
    const user = userEvent.setup();
    const failedError =
      "Extraction failed because the uploaded document had no readable text. ".repeat(
        5,
      );
    const readySource = createSourceListItem();
    const failedSource = createSourceListItem({
      id: "33333333-3333-4333-8333-333333333333",
      title: "Old Upload",
      kind: "upload",
      status: "failed",
      error: failedError,
      chunkCount: 0,
      byteSize: 512,
      embeddingProvider: null,
      embeddingModel: null,
      readyAt: null,
      createdAt: new Date("2026-01-16T12:00:00.000Z"),
      updatedAt: new Date("2026-01-16T12:05:00.000Z"),
    });
    const retryMutate = vi.fn();
    const mocks = mockTableContext({
      retryMutation: createMutationFixture({ mutate: retryMutate }),
      listQuery: createListQuery({
        data: {
          data: [readySource, failedSource],
          pagination: { page: 1, limit: 10, total: 2 },
        },
      }),
    });

    render(<SourceTable />);

    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(3);

    const readyRow = rows[1];
    expect(readyRow).toBeDefined();
    if (!readyRow) {
      throw new Error("Expected ready source row");
    }
    expect(
      within(readyRow).getByRole("link", { name: "Refund Policy" }),
    ).toHaveAttribute("href", `/sources/${readySource.id}`);
    expect(within(readyRow).getByText("Paste")).toBeInTheDocument();
    expect(within(readyRow).getByText("Ready")).toBeInTheDocument();
    expect(within(readyRow).getByText("4")).toBeInTheDocument();
    expect(within(readyRow).getByText("2.0 KB")).toBeInTheDocument();
    expect(within(readyRow).getByText("Jan 15, 2026")).toBeInTheDocument();

    const viewLink = within(readyRow).getByRole("link", {
      name: "View Refund Policy",
    });
    expect(viewLink).toHaveAttribute("href", `/sources/${readySource.id}`);

    await user.click(
      within(readyRow).getByRole("button", { name: "Delete Refund Policy" }),
    );
    expect(mocks.setSelectedSource).toHaveBeenCalledWith(readySource);
    expect(mocks.setAction).toHaveBeenCalledWith("delete");

    const failedRow = rows[2];
    expect(failedRow).toBeDefined();
    if (!failedRow) {
      throw new Error("Expected failed source row");
    }
    expect(within(failedRow).getByText("Upload")).toBeInTheDocument();
    expect(within(failedRow).getByText("Failed")).toBeInTheDocument();
    expect(
      within(failedRow).getByText(truncateText(failedError, 120)),
    ).toBeInTheDocument();
    const retryButton = within(failedRow).getByRole("button", {
      name: "Retry Old Upload",
    });
    expect(retryButton).toBeEnabled();
    await user.click(retryButton);
    expect(retryMutate).toHaveBeenCalledWith({ id: failedSource.id });
    expect(
      within(readyRow).queryByRole("button", { name: /retry/i }),
    ).not.toBeInTheDocument();
  });

  it("disables the retry button while a retry is pending", () => {
    const failedSource = createSourceListItem({
      id: "55555555-5555-4555-8555-555555555555",
      title: "Failed Pending",
      status: "failed",
      error: "Provider failed",
    });
    mockTableContext({
      listQuery: createListQuery({
        data: {
          data: [failedSource],
          pagination: { page: 1, limit: 10, total: 1 },
        },
      }),
      retryMutation: createMutationFixture({ isPending: true }),
    });

    render(<SourceTable />);

    expect(
      screen.getByRole("button", { name: "Retry Failed Pending" }),
    ).toBeDisabled();
  });

  it("renders pagination and moves between pages", async () => {
    const user = userEvent.setup();
    const { setPage } = mockTableContext({
      searchParams: { page: 2 },
      listQuery: createListQuery({
        data: {
          data: [sourceListItemFixture],
          pagination: { page: 2, limit: 10, total: 25 },
        },
      }),
    });

    render(<SourceTable />);

    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader")[0]).toHaveAttribute(
      "scope",
      "col",
    );
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    expect(screen.getByText("Showing 11–20 of 25 sources")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(setPage).toHaveBeenCalledWith(1);

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(setPage).toHaveBeenCalledWith(3);
  });

  it("disables pagination buttons at the bounds", () => {
    mockTableContext({
      listQuery: createListQuery({
        data: {
          data: [sourceListItemFixture],
          pagination: { page: 1, limit: 10, total: 3 },
        },
      }),
    });

    render(<SourceTable />);

    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–3 of 3 sources")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });
});
