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
        queryOptions: ({ input }: { input: unknown }) => ({
          queryKey: ["source", "list", input],
          queryFn: async () => mocks.listDataState.value,
        }),
        key: () => ["source", "list"],
      },
      createPaste: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.createMutationFn,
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
      <button type="button" onClick={context.clearFilters}>
        Clear filters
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
});
