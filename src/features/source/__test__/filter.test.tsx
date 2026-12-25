import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SourceFilter } from "../components/filter";
import * as SourceContext from "../context";
import { createSourceContextValue } from "./fixtures";

const mockFilterContext = (
  overrides: Parameters<typeof createSourceContextValue>[0] = {},
) => {
  const value = createSourceContextValue(overrides);
  vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(value);
  return value;
};

// Testing Library's React asyncWrapper checks the global `jest` API to
// advance fake timers; expose that bridge so userEvent does not wait forever.
const enableFakeTimerBridge = (): void => {
  vi.stubGlobal("jest", {
    advanceTimersByTime: (ms: number): void => {
      vi.advanceTimersByTime(ms);
    },
  });
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("SourceFilter", () => {
  it("debounces title search 500ms and trims q", async () => {
    vi.useFakeTimers();
    enableFakeTimerBridge();
    const user = userEvent.setup({ delay: null });
    const { updateFilters } = mockFilterContext();

    render(<SourceFilter />);

    const input = screen.getByLabelText("Search sources");
    expect(input).toHaveAttribute("placeholder", "Search by title...");

    await user.type(input, "  refund  ");

    await act(async () => {
      vi.advanceTimersByTime(499);
    });
    expect(updateFilters).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(updateFilters).toHaveBeenCalledTimes(1);
    expect(updateFilters).toHaveBeenCalledWith({ q: "refund" });
  });

  it("does not navigate when the trimmed search matches the current q", async () => {
    vi.useFakeTimers();
    enableFakeTimerBridge();
    const user = userEvent.setup({ delay: null });
    const { updateFilters } = mockFilterContext({
      searchParams: { page: 1, q: "refund" },
    });

    render(<SourceFilter />);

    await user.type(screen.getByLabelText("Search sources"), " ");

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(updateFilters).not.toHaveBeenCalled();
  });

  it("clears q when the search input is emptied", async () => {
    vi.useFakeTimers();
    enableFakeTimerBridge();
    const user = userEvent.setup({ delay: null });
    const { updateFilters } = mockFilterContext({
      searchParams: { page: 1, q: "refund" },
    });

    render(<SourceFilter />);

    await user.clear(screen.getByLabelText("Search sources"));

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(updateFilters).toHaveBeenCalledWith({ q: undefined });
  });

  it("clears a pending debounce timer on unmount", async () => {
    vi.useFakeTimers();
    enableFakeTimerBridge();
    const user = userEvent.setup({ delay: null });
    const { updateFilters } = mockFilterContext();

    const { unmount } = render(<SourceFilter />);
    await user.type(screen.getByLabelText("Search sources"), "refund");

    unmount();

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(updateFilters).not.toHaveBeenCalled();
  });

  it("updates status and kind filters immediately and resets page through context helpers", async () => {
    const user = userEvent.setup();
    const { updateFilters } = mockFilterContext({
      searchParams: { page: 2, status: "ready", kind: "paste" },
    });

    render(<SourceFilter />);

    await user.click(screen.getByRole("combobox", { name: "Status" }));
    await user.click(await screen.findByRole("option", { name: "Failed" }));
    expect(updateFilters).toHaveBeenLastCalledWith({ status: "failed" });

    await user.click(screen.getByRole("combobox", { name: "Kind" }));
    await user.click(await screen.findByRole("option", { name: "Upload" }));
    expect(updateFilters).toHaveBeenLastCalledWith({ kind: "upload" });
  });

  it("clears a pending search timer and resets input and URL filters", async () => {
    vi.useFakeTimers();
    enableFakeTimerBridge();
    const user = userEvent.setup({ delay: null });
    const { clearFilters, updateFilters } = mockFilterContext({
      searchParams: { page: 2, q: "refund", status: "ready", kind: "paste" },
    });

    render(<SourceFilter />);

    const input = screen.getByLabelText("Search sources");
    await user.type(input, "x");
    await user.click(screen.getByRole("button", { name: "Reset" }));

    expect(clearFilters).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue("");

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(updateFilters).not.toHaveBeenCalled();
  });

  it("renders friendly labels for default all and selected status/kind values", () => {
    mockFilterContext();

    const { rerender } = render(<SourceFilter />);
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveTextContent(
      "All statuses",
    );
    expect(screen.getByRole("combobox", { name: "Kind" })).toHaveTextContent(
      "All kinds",
    );

    vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(
      createSourceContextValue({
        searchParams: { page: 1, status: "ready", kind: "paste" },
      }),
    );
    rerender(<SourceFilter />);

    expect(screen.getByRole("combobox", { name: "Status" })).toHaveTextContent(
      "Ready",
    );
    expect(screen.getByRole("combobox", { name: "Kind" })).toHaveTextContent(
      "Paste",
    );
  });

  it("shows Reset only when a filter or search draft is active", async () => {
    mockFilterContext();

    const { rerender } = render(<SourceFilter />);
    expect(
      screen.queryByRole("button", { name: "Reset" }),
    ).not.toBeInTheDocument();

    vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(
      createSourceContextValue({ searchParams: { page: 1, status: "ready" } }),
    );
    rerender(<SourceFilter />);
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();
  });

  it("clears the input and cancels a pending debounce when context clears filters", async () => {
    vi.useFakeTimers();
    enableFakeTimerBridge();
    const user = userEvent.setup({ delay: null });
    const initial = createSourceContextValue({
      searchParams: { page: 1, q: "refund" },
      filterResetKey: 0,
    });
    const spy = vi
      .spyOn(SourceContext, "useSourceContext")
      .mockReturnValue(initial);

    const { rerender } = render(<SourceFilter />);
    const input = screen.getByLabelText("Search sources");
    expect(input).toHaveValue("refund");

    await user.type(input, "x");
    spy.mockReturnValue(
      createSourceContextValue({
        searchParams: { page: 1 },
        filterResetKey: 1,
      }),
    );
    rerender(<SourceFilter />);

    expect(screen.getByLabelText("Search sources")).toHaveValue("");
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(initial.updateFilters).not.toHaveBeenCalled();
  });

  it("reflects URL q changes from browser navigation when no draft is active", () => {
    const spy = vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(
      createSourceContextValue({
        searchParams: { page: 1, q: "refund" },
      }),
    );

    const { rerender } = render(<SourceFilter />);
    expect(screen.getByLabelText("Search sources")).toHaveValue("refund");

    spy.mockReturnValue(
      createSourceContextValue({
        searchParams: { page: 1, q: "billing" },
      }),
    );
    rerender(<SourceFilter />);

    expect(screen.getByLabelText("Search sources")).toHaveValue("billing");
  });

  it("cancels a pending draft and follows URL q when q changes externally", async () => {
    vi.useFakeTimers();
    enableFakeTimerBridge();
    const user = userEvent.setup({ delay: null });
    const initial = createSourceContextValue({
      searchParams: { page: 1, q: "refund" },
    });
    const spy = vi
      .spyOn(SourceContext, "useSourceContext")
      .mockReturnValue(initial);

    const { rerender } = render(<SourceFilter />);
    await user.type(screen.getByLabelText("Search sources"), "x");

    spy.mockReturnValue(
      createSourceContextValue({
        searchParams: { page: 1, q: "billing" },
      }),
    );
    rerender(<SourceFilter />);

    expect(screen.getByLabelText("Search sources")).toHaveValue("billing");
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(initial.updateFilters).not.toHaveBeenCalled();
  });
});
