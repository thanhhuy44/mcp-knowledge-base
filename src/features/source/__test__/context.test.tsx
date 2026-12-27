import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SourceContextProvider, useSourceContext } from "../context";
import { type SourceSearch, toSourceListInput } from "../search";
import type { DeleteSourceInput, SourceListResponse } from "../types";
import { createSourceListItem, sourceListItemFixture } from "./fixtures";

const mocks = vi.hoisted(() => {
  const initialSearch: SourceSearch = { page: 1 };
  const initialListData: SourceListResponse = {
    data: [],
    pagination: { page: 1, limit: 10, total: 0 },
  };

  return {
    mockNavigate: vi.fn(),
    searchState: { value: initialSearch },
    listDataState: { value: initialListData },
    deleteMutationFn: vi.fn(
      async (_variables: DeleteSourceInput): Promise<{ success: boolean }> => ({
        success: true,
      }),
    ),
    createMutationFn: vi.fn(),
    uploadMutationFn: vi.fn(),
    urlMutationFn: vi.fn(),
    retryMutationFn: vi.fn(),
    lastListOptions: {
      value: undefined as
        | {
            refetchInterval?: (query: {
              state: { data?: SourceListResponse };
            }) => unknown;
          }
        | undefined,
    },
  };
});

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof TanstackRouter>();
  return {
    ...actual,
    useSearch: () => mocks.searchState.value,
    useNavigate: () => mocks.mockNavigate,
  };
});

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/orpc/client", () => ({
  orpc: {
    source: {
      list: {
        queryOptions: (options: {
          input: unknown;
          refetchInterval?: (query: {
            state: { data?: SourceListResponse };
          }) => unknown;
        }) => {
          mocks.lastListOptions.value = options;
          return {
            queryKey: ["source", "list", options.input],
            queryFn: async () => mocks.listDataState.value,
          };
        },
        key: () => ["source", "list"],
      },
      createPaste: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.createMutationFn,
          ...callbacks,
        }),
      },
      createUpload: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.uploadMutationFn,
          ...callbacks,
        }),
      },
      createUrl: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.urlMutationFn,
          ...callbacks,
        }),
      },
      retry: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.retryMutationFn,
          ...callbacks,
        }),
      },
      delete: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.deleteMutationFn,
          ...callbacks,
        }),
      },
      get: {
        key: () => ["source", "get"],
      },
    },
  },
}));

const ContextProbe = (): React.ReactNode => {
  const context = useSourceContext();

  return (
    <div>
      <p data-testid="filter-reset-key">{context.filterResetKey}</p>
      <p data-testid="action">{context.action ?? "null"}</p>
      <p data-testid="selected">{context.selectedSource?.title ?? "none"}</p>
      <button type="button" onClick={context.clearFilters}>
        Clear filters
      </button>
      <button
        type="button"
        onClick={(): void => {
          context.setAction("create");
        }}
      >
        Set create
      </button>
      <button
        type="button"
        onClick={(): void => {
          context.setSelectedSource(sourceListItemFixture);
        }}
      >
        Select source
      </button>
      <button
        type="button"
        onClick={(): void => {
          context.createUploadMutation.mutate({
            fileName: "handbook.md",
            mimeType: "text/markdown",
            fileBase64: "",
          });
        }}
      >
        Upload source
      </button>
      <button
        type="button"
        onClick={(): void => {
          context.createUrlMutation.mutate({
            url: "https://example.com/handbook",
          });
        }}
      >
        URL source
      </button>
      <button
        type="button"
        onClick={(): void => {
          context.retryMutation.mutate({ id: sourceListItemFixture.id });
        }}
      >
        Retry source
      </button>
      <button
        type="button"
        onClick={(): void => {
          context.deleteMutation.mutate({ id: sourceListItemFixture.id });
        }}
      >
        Delete source
      </button>
    </div>
  );
};

const renderContext = (
  search: SourceSearch,
  listData: SourceListResponse,
): {
  queryClient: QueryClient;
  invalidateSpy: ReturnType<typeof vi.spyOn>;
  removeSpy: ReturnType<typeof vi.spyOn>;
} => {
  mocks.searchState.value = search;
  mocks.listDataState.value = listData;

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  queryClient.setQueryData(
    ["source", "list", toSourceListInput(search)],
    listData,
  );

  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
  const removeSpy = vi.spyOn(queryClient, "removeQueries");

  render(
    <QueryClientProvider client={queryClient}>
      <SourceContextProvider>
        <ContextProbe />
      </SourceContextProvider>
    </QueryClientProvider>,
  );

  return { queryClient, invalidateSpy, removeSpy };
};

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("SourceContextProvider", () => {
  it("steps back a page and clears source-detail cache after deleting the only item on a page", async () => {
    const user = userEvent.setup();
    const listData: SourceListResponse = {
      data: [sourceListItemFixture],
      pagination: { page: 2, limit: 10, total: 11 },
    };
    const { invalidateSpy, removeSpy } = renderContext({ page: 2 }, listData);

    await user.click(screen.getByRole("button", { name: "Delete source" }));

    await waitFor(() => {
      expect(mocks.deleteMutationFn).toHaveBeenCalled();
    });
    expect(mocks.deleteMutationFn.mock.calls[0]?.[0]).toEqual({
      id: sourceListItemFixture.id,
    });
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["source", "list"],
      });
    });

    expect(removeSpy).toHaveBeenCalledWith({ queryKey: ["source", "get"] });
    expect(toast.success).toHaveBeenCalledWith("Source deleted");
    expect(mocks.mockNavigate).toHaveBeenCalledTimes(1);

    const navigateOptions = mocks.mockNavigate.mock.calls[0]?.[0] as {
      search: (prev: SourceSearch) => SourceSearch;
    };
    expect(
      navigateOptions.search({
        page: 2,
        status: "ready",
        kind: "paste",
        q: "refund",
      }),
    ).toEqual({
      page: 1,
      status: "ready",
      kind: "paste",
      q: "refund",
    });
  });

  it("does not step back when other items remain on the current page", async () => {
    const user = userEvent.setup();
    const otherSource = createSourceListItem({
      id: "44444444-4444-4444-8444-444444444444",
      title: "Other source",
    });
    const listData: SourceListResponse = {
      data: [sourceListItemFixture, otherSource],
      pagination: { page: 2, limit: 10, total: 12 },
    };
    const { invalidateSpy, removeSpy } = renderContext({ page: 2 }, listData);

    await user.click(screen.getByRole("button", { name: "Delete source" }));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["source", "list"],
      });
    });

    expect(removeSpy).toHaveBeenCalledWith({ queryKey: ["source", "get"] });
    expect(mocks.mockNavigate).not.toHaveBeenCalled();
  });

  it("increments the filter reset key and resets URL filters on clearFilters", async () => {
    const user = userEvent.setup();
    renderContext(
      { page: 3, status: "ready", kind: "paste", q: "refund" },
      { data: [], pagination: { page: 3, limit: 10, total: 0 } },
    );

    expect(screen.getByTestId("filter-reset-key")).toHaveTextContent("0");

    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(screen.getByTestId("filter-reset-key")).toHaveTextContent("1");
    expect(mocks.mockNavigate).toHaveBeenCalledTimes(1);

    const navigateOptions = mocks.mockNavigate.mock.calls[0]?.[0] as {
      search: (prev: SourceSearch) => SourceSearch;
    };
    expect(
      navigateOptions.search({
        page: 3,
        status: "ready",
        kind: "paste",
        q: "refund",
      }),
    ).toEqual({
      page: 1,
      status: undefined,
      kind: undefined,
      q: undefined,
    });
  });

  it("polls the source list every 2s only while a source is pending or processing", () => {
    renderContext(
      { page: 1 },
      { data: [], pagination: { page: 1, limit: 10, total: 0 } },
    );
    const refetchInterval = mocks.lastListOptions.value?.refetchInterval;
    expect(refetchInterval).toBeTypeOf("function");

    const dataFor = (
      status: "pending" | "processing" | "ready" | "failed",
    ) => ({
      data: [createSourceListItem({ status })],
      pagination: { page: 1, limit: 10, total: 1 },
    });
    expect(refetchInterval?.({ state: { data: dataFor("pending") } })).toBe(
      2000,
    );
    expect(refetchInterval?.({ state: { data: dataFor("processing") } })).toBe(
      2000,
    );
    expect(refetchInterval?.({ state: { data: dataFor("ready") } })).toBe(
      false,
    );
    expect(refetchInterval?.({ state: { data: dataFor("failed") } })).toBe(
      false,
    );
    expect(refetchInterval?.({ state: { data: undefined } })).toBe(false);
  });

  it("handles createUpload and createUrl success like createPaste", async () => {
    const user = userEvent.setup();
    mocks.uploadMutationFn.mockResolvedValue(sourceListItemFixture);
    mocks.urlMutationFn.mockResolvedValue(sourceListItemFixture);
    const { invalidateSpy } = renderContext(
      { page: 1 },
      { data: [], pagination: { page: 1, limit: 10, total: 0 } },
    );

    await user.click(screen.getByRole("button", { name: "Set create" }));
    await user.click(screen.getByRole("button", { name: "Select source" }));
    await user.click(screen.getByRole("button", { name: "Upload source" }));
    await waitFor(() => {
      expect(mocks.uploadMutationFn).toHaveBeenCalledTimes(1);
    });
    expect(mocks.uploadMutationFn.mock.calls[0]?.[0]).toEqual({
      fileName: "handbook.md",
      mimeType: "text/markdown",
      fileBase64: "",
    });
    await waitFor(() => {
      expect(screen.getByTestId("action")).toHaveTextContent("null");
    });
    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["source", "list"],
    });
    expect(toast.success).toHaveBeenCalledWith("Source added");

    await user.click(screen.getByRole("button", { name: "Set create" }));
    await user.click(screen.getByRole("button", { name: "Select source" }));
    await user.click(screen.getByRole("button", { name: "URL source" }));
    await waitFor(() => {
      expect(mocks.urlMutationFn).toHaveBeenCalledTimes(1);
    });
    expect(mocks.urlMutationFn.mock.calls[0]?.[0]).toEqual({
      url: "https://example.com/handbook",
    });
    await waitFor(() => {
      expect(screen.getByTestId("action")).toHaveTextContent("null");
    });
    expect(screen.getByTestId("selected")).toHaveTextContent("none");
  });

  it("retries a source, invalidates list and detail queries, and reports errors", async () => {
    const user = userEvent.setup();
    mocks.retryMutationFn.mockResolvedValue(sourceListItemFixture);
    const { invalidateSpy } = renderContext(
      { page: 1 },
      { data: [], pagination: { page: 1, limit: 10, total: 0 } },
    );

    await user.click(screen.getByRole("button", { name: "Retry source" }));
    await waitFor(() => {
      expect(mocks.retryMutationFn).toHaveBeenCalledTimes(1);
    });
    expect(mocks.retryMutationFn.mock.calls[0]?.[0]).toEqual({
      id: sourceListItemFixture.id,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["source", "list"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["source", "get"],
    });
    expect(toast.success).toHaveBeenCalledWith("Retry queued");

    mocks.retryMutationFn.mockRejectedValue(new Error("Not retryable"));
    await user.click(screen.getByRole("button", { name: "Retry source" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Not retryable");
    });
  });
});
