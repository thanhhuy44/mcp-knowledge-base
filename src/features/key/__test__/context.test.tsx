import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import { KeyContextProvider, useKeyContext } from "../context";
import type { KeyListResponse } from "../types";
import {
  createdKeyFixture,
  createKeyListItem,
  keyListItemFixture,
} from "./fixtures";

const mocks = vi.hoisted(() => {
  return {
    listDataState: { value: [] as KeyListResponse },
    createMutationFn: vi.fn(),
    revokeMutationFn: vi.fn(),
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
    key: {
      list: {
        queryOptions: () => ({
          queryKey: ["key", "list"],
          queryFn: async () => mocks.listDataState.value,
        }),
        key: () => ["key", "list"],
      },
      create: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.createMutationFn,
          ...callbacks,
        }),
      },
      revoke: {
        mutationOptions: (callbacks: Record<string, unknown>) => ({
          mutationFn: mocks.revokeMutationFn,
          ...callbacks,
        }),
      },
    },
  },
}));

const ContextProbe = (): React.ReactNode => {
  const context = useKeyContext();

  return (
    <div>
      <p data-testid="action">{context.action ?? "null"}</p>
      <p data-testid="selected">{context.selectedKey?.name ?? "none"}</p>
      <p data-testid="created">{context.createdKey?.key ?? "none"}</p>
      <p data-testid="mutation-data">
        {context.createMutation.data?.key ?? "none"}
      </p>
      <p data-testid="list-count">{context.listQuery.data?.length ?? 0}</p>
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
          context.setAction("revoke");
        }}
      >
        Set revoke
      </button>
      <button
        type="button"
        onClick={(): void => {
          context.setSelectedKey(createKeyListItem());
        }}
      >
        Select key
      </button>
      <button
        type="button"
        onClick={(): void => {
          context.createMutation.mutate({ name: "My key" });
        }}
      >
        Create key
      </button>
      <button
        type="button"
        onClick={(): void => {
          context.revokeMutation.mutate({ id: keyListItemFixture.id });
        }}
      >
        Revoke key
      </button>
      <button type="button" onClick={context.dismissCreatedKey}>
        Dismiss key
      </button>
    </div>
  );
};

const renderContext = (
  listData: KeyListResponse,
): {
  queryClient: QueryClient;
  invalidateSpy: ReturnType<typeof vi.spyOn>;
} => {
  mocks.listDataState.value = listData;
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  queryClient.setQueryData(["key", "list"], listData);
  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

  render(
    <QueryClientProvider client={queryClient}>
      <KeyContextProvider>
        <ContextProbe />
      </KeyContextProvider>
    </QueryClientProvider>,
  );

  return { queryClient, invalidateSpy };
};

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("KeyContextProvider", () => {
  it("loads the workspace key list into context", async () => {
    renderContext([keyListItemFixture]);

    expect(await screen.findByText("1")).toBeInTheDocument();
    expect(screen.getByTestId("list-count")).toHaveTextContent("1");
  });

  it("stores the created key once, closes modals, invalidates the list, and resets on dismiss", async () => {
    const user = userEvent.setup();
    mocks.createMutationFn.mockResolvedValue(createdKeyFixture);
    const { invalidateSpy } = renderContext([]);

    await user.click(screen.getByRole("button", { name: "Set create" }));
    await user.click(screen.getByRole("button", { name: "Select key" }));
    expect(screen.getByTestId("action")).toHaveTextContent("create");
    expect(screen.getByTestId("selected")).toHaveTextContent("Production key");

    await user.click(screen.getByRole("button", { name: "Create key" }));

    await waitFor(() => {
      expect(screen.getByTestId("created")).toHaveTextContent(
        createdKeyFixture.key,
      );
    });
    expect(mocks.createMutationFn.mock.calls[0]?.[0]).toEqual({
      name: "My key",
    });
    expect(screen.getByTestId("action")).toHaveTextContent("null");
    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(screen.getByTestId("mutation-data")).toHaveTextContent(
      createdKeyFixture.key,
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["key", "list"] });
    expect(toast.success).toHaveBeenCalledWith("API key created");

    await user.click(screen.getByRole("button", { name: "Dismiss key" }));

    expect(screen.getByTestId("created")).toHaveTextContent("none");
    expect(screen.getByTestId("mutation-data")).toHaveTextContent("none");
  });

  it("keeps the create modal state and toasts when key creation fails", async () => {
    const user = userEvent.setup();
    mocks.createMutationFn.mockRejectedValue(
      new Error("Maximum of 20 active API keys reached"),
    );
    renderContext([]);

    await user.click(screen.getByRole("button", { name: "Set create" }));
    await user.click(screen.getByRole("button", { name: "Select key" }));
    await user.click(screen.getByRole("button", { name: "Create key" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Maximum of 20 active API keys reached",
      );
    });
    expect(screen.getByTestId("action")).toHaveTextContent("create");
    expect(screen.getByTestId("selected")).toHaveTextContent("Production key");
    expect(screen.getByTestId("created")).toHaveTextContent("none");
  });

  it("revokes a key, closes the modal, invalidates the list, and toasts", async () => {
    const user = userEvent.setup();
    const revokedKey = createKeyListItem({
      revokedAt: new Date("2026-01-20T10:00:00.000Z"),
    });
    mocks.revokeMutationFn.mockResolvedValue(revokedKey);
    const { invalidateSpy } = renderContext([keyListItemFixture]);

    await user.click(screen.getByRole("button", { name: "Set revoke" }));
    await user.click(screen.getByRole("button", { name: "Select key" }));
    await user.click(screen.getByRole("button", { name: "Revoke key" }));

    await waitFor(() => {
      expect(screen.getByTestId("action")).toHaveTextContent("null");
    });
    expect(mocks.revokeMutationFn.mock.calls[0]?.[0]).toEqual({
      id: keyListItemFixture.id,
    });
    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["key", "list"] });
    expect(toast.success).toHaveBeenCalledWith("API key revoked");
  });

  it("keeps the revoke modal open and toasts when revocation fails", async () => {
    const user = userEvent.setup();
    mocks.revokeMutationFn.mockRejectedValue(new Error("API key not found"));
    renderContext([keyListItemFixture]);

    await user.click(screen.getByRole("button", { name: "Set revoke" }));
    await user.click(screen.getByRole("button", { name: "Select key" }));
    await user.click(screen.getByRole("button", { name: "Revoke key" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("API key not found");
    });
    expect(screen.getByTestId("action")).toHaveTextContent("revoke");
    expect(screen.getByTestId("selected")).toHaveTextContent("Production key");
  });

  it("uses fallback toast messages for non-Error rejections", async () => {
    const user = userEvent.setup();
    mocks.createMutationFn.mockRejectedValue("nope");
    mocks.revokeMutationFn.mockRejectedValue(undefined);
    renderContext([]);

    await user.click(screen.getByRole("button", { name: "Create key" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to create API key");
    });

    await user.click(screen.getByRole("button", { name: "Revoke key" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to revoke API key");
    });
  });
});
