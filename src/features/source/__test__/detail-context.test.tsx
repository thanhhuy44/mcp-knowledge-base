import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SourceDetailContextProvider,
  useSourceDetailContext,
} from "../context/detail";
import type { SourceDetail } from "../types";
import { createSourceDetail } from "./fixtures";

interface CapturedGetOptions {
  input?: unknown;
  refetchInterval?: (query: { state: { data?: SourceDetail } }) => unknown;
}

const mocks = vi.hoisted(() => {
  return {
    getOptions: {
      value: undefined as CapturedGetOptions | undefined,
    },
    detailData: {
      value: undefined as SourceDetail | undefined,
    },
    retryMutationFn: vi.fn(),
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
      get: {
        queryOptions: (options: CapturedGetOptions) => {
          mocks.getOptions.value = options;
          return {
            queryKey: ["source", "get", options.input],
            queryFn: async () => mocks.detailData.value,
          };
        },
        key: () => ["source", "get"],
      },
      list: {
        key: () => ["source", "list"],
      },
      retry: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.retryMutationFn,
          ...callbacks,
        }),
      },
    },
  },
}));

const DetailProbe = (): React.ReactNode => {
  const { detailQuery, retryMutation } = useSourceDetailContext();

  return (
    <div>
      <p data-testid="status">{detailQuery.data?.status ?? "loading"}</p>
      <button
        type="button"
        onClick={(): void => {
          retryMutation.mutate({ id: "11111111-1111-4111-8111-111111111111" });
        }}
      >
        Retry source
      </button>
    </div>
  );
};

const renderDetailContext = (
  detail: SourceDetail,
): {
  queryClient: QueryClient;
  invalidateSpy: ReturnType<typeof vi.spyOn>;
} => {
  mocks.detailData.value = detail;
  mocks.getOptions.value = undefined;
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
  render(
    <QueryClientProvider client={queryClient}>
      <SourceDetailContextProvider sourceId={detail.id}>
        <DetailProbe />
      </SourceDetailContextProvider>
    </QueryClientProvider>,
  );
  return { queryClient, invalidateSpy };
};

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("SourceDetailContextProvider", () => {
  it("polls the detail query every 2s only while pending or processing", async () => {
    renderDetailContext(createSourceDetail({ status: "ready" }));

    await waitFor(() => {
      expect(screen.getByTestId("status")).toHaveTextContent("ready");
    });
    const refetchInterval = mocks.getOptions.value?.refetchInterval;
    expect(refetchInterval).toBeTypeOf("function");
    expect(
      refetchInterval?.({
        state: { data: createSourceDetail({ status: "pending" }) },
      }),
    ).toBe(2000);
    expect(
      refetchInterval?.({
        state: { data: createSourceDetail({ status: "processing" }) },
      }),
    ).toBe(2000);
    expect(
      refetchInterval?.({
        state: { data: createSourceDetail({ status: "ready" }) },
      }),
    ).toBe(false);
    expect(
      refetchInterval?.({
        state: { data: createSourceDetail({ status: "failed" }) },
      }),
    ).toBe(false);
    expect(refetchInterval?.({ state: { data: undefined } })).toBe(false);
  });

  it("retries the detail source, invalidates detail/list queries, and reports errors", async () => {
    const user = userEvent.setup();
    mocks.retryMutationFn.mockResolvedValue(createSourceDetail());
    const { invalidateSpy } = renderDetailContext(
      createSourceDetail({ status: "failed" }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("status")).toHaveTextContent("failed");
    });

    await user.click(screen.getByRole("button", { name: "Retry source" }));

    await waitFor(() => {
      expect(mocks.retryMutationFn).toHaveBeenCalledTimes(1);
    });
    expect(mocks.retryMutationFn.mock.calls[0]?.[0]).toEqual({
      id: "11111111-1111-4111-8111-111111111111",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["source", "get"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["source", "list"],
    });
    expect(toast.success).toHaveBeenCalledWith("Retry queued");

    mocks.retryMutationFn.mockRejectedValue(new Error("Not retryable"));
    await user.click(screen.getByRole("button", { name: "Retry source" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Not retryable");
    });
  });
});
