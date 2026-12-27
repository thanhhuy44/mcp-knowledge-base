import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type * as TanstackRouter from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getShellSection,
  LOGOUT_ERROR_MESSAGE,
  ShellContextProvider,
  type ShellSection,
  useShellContext,
} from "../context";
import { shellUser } from "./fixtures";

const { mockNavigate, mockSignOut, locationState } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockSignOut: vi.fn(),
  locationState: { pathname: "/sources" },
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof TanstackRouter>();
  return {
    ...actual,
    useLocation: () => ({ pathname: locationState.pathname }),
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/lib/auth/client", () => ({
  authClient: {
    signOut: mockSignOut,
  },
}));

const ShellProbe = (): React.ReactNode => {
  const {
    user,
    activeSection,
    isMobileNavOpen,
    toggleMobileNav,
    closeMobileNav,
    logout,
    isLoggingOut,
    logoutError,
  } = useShellContext();

  return (
    <div>
      <p>{user.name}</p>
      <p data-testid="active-section">{activeSection}</p>
      <p data-testid="mobile-open">{String(isMobileNavOpen)}</p>
      {logoutError ? <p role="alert">{logoutError}</p> : null}
      <button type="button" onClick={toggleMobileNav}>
        Toggle menu
      </button>
      <button type="button" onClick={closeMobileNav}>
        Close menu
      </button>
      <button type="button" onClick={logout} disabled={isLoggingOut}>
        {isLoggingOut ? "Signing out..." : "Sign out"}
      </button>
    </div>
  );
};

const createShellQueryClient = (): QueryClient => {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: Infinity,
      },
      mutations: {
        retry: false,
      },
    },
  });
};

const renderShell = (): QueryClient => {
  const queryClient = createShellQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <ShellContextProvider user={shellUser}>
        <ShellProbe />
      </ShellContextProvider>
    </QueryClientProvider>,
  );
  return queryClient;
};

const createDeferred = <T,>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

beforeEach(() => {
  locationState.pathname = "/sources";
  mockNavigate.mockReset();
  mockNavigate.mockResolvedValue(undefined);
  mockSignOut.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getShellSection", () => {
  it.each<{ pathname: string; expected: ShellSection }>([
    { pathname: "/sources", expected: "sources" },
    { pathname: "/sources/source-1", expected: "sources" },
    { pathname: "/chat", expected: "chat" },
    { pathname: "/chat/conversation-1", expected: "chat" },
    { pathname: "/keys", expected: "keys" },
    { pathname: "/unexpected", expected: "sources" },
  ])("derives $expected from $pathname", ({ pathname, expected }) => {
    expect(getShellSection(pathname)).toBe(expected);
  });
});

describe("ShellContextProvider", () => {
  it("derives the active section from the router location", () => {
    locationState.pathname = "/chat";

    renderShell();

    expect(screen.getByTestId("active-section")).toHaveTextContent("chat");
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
  });

  it("owns the local mobile disclosure state", async () => {
    const user = userEvent.setup();
    renderShell();

    expect(screen.getByTestId("mobile-open")).toHaveTextContent("false");

    await user.click(screen.getByRole("button", { name: "Toggle menu" }));
    expect(screen.getByTestId("mobile-open")).toHaveTextContent("true");

    await user.click(screen.getByRole("button", { name: "Close menu" }));
    expect(screen.getByTestId("mobile-open")).toHaveTextContent("false");
  });

  it("signs out, clears the query cache and replaces the route on success", async () => {
    const user = userEvent.setup();
    mockSignOut.mockResolvedValueOnce({ data: { success: true }, error: null });
    const queryClient = renderShell();
    queryClient.setQueryData(["shell-probe"], "cached");

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/login",
        replace: true,
      });
    });
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(["shell-probe"])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("retains the view and cache when sign-out resolves with an error payload", async () => {
    const user = userEvent.setup();
    mockSignOut.mockResolvedValueOnce({
      data: null,
      error: {
        message: "Session service unavailable",
        status: 500,
        statusText: "Internal Server Error",
      },
    });
    const queryClient = renderShell();
    queryClient.setQueryData(["shell-probe"], "cached");

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      LOGOUT_ERROR_MESSAGE,
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent(
      "Session service unavailable",
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(["shell-probe"])).toBe("cached");
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });

  it("retains the view and cache when sign-out rejects", async () => {
    const user = userEvent.setup();
    mockSignOut.mockRejectedValueOnce(new Error("network failure"));
    const queryClient = renderShell();
    queryClient.setQueryData(["shell-probe"], "cached");

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      LOGOUT_ERROR_MESSAGE,
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(["shell-probe"])).toBe("cached");
  });

  it("disables sign-out and prevents duplicate requests while pending", async () => {
    const user = userEvent.setup();
    const deferred = createDeferred<unknown>();
    mockSignOut.mockReturnValueOnce(deferred.promise);
    const queryClient = renderShell();
    queryClient.setQueryData(["shell-probe"], "cached");

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    const pendingButton = await screen.findByRole("button", {
      name: "Signing out...",
    });
    expect(pendingButton).toBeDisabled();
    await user.click(pendingButton);
    expect(mockSignOut).toHaveBeenCalledTimes(1);

    await act(async () => {
      deferred.resolve({ data: { success: true }, error: null });
    });

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/login",
        replace: true,
      });
    });
    expect(queryClient.getQueryData(["shell-probe"])).toBeUndefined();
  });
});
