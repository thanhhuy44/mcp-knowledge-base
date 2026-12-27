import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SourceHeader } from "../components/header";
import * as SourceContext from "../context";
import { createSourceContextValue, createSourceListItem } from "./fixtures";

const mockSourceContext = (
  overrides: Parameters<typeof createSourceContextValue>[0] = {},
) => {
  const value = createSourceContextValue(overrides);
  vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SourceHeader", () => {
  it("renders the Sources heading and helper copy", () => {
    mockSourceContext();

    render(<SourceHeader />);

    expect(
      screen.getByRole("heading", { name: "Sources", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/PDF, Markdown, or TXT/i)).toBeInTheDocument();
    expect(
      screen.getByText(/extracted, chunked and embedded in the background/i),
    ).toBeInTheDocument();
  });

  it("opens the add source dialog and clears the selected source", async () => {
    const user = userEvent.setup();
    const { setAction, setSelectedSource } = mockSourceContext({
      selectedSource: createSourceListItem(),
    });

    render(<SourceHeader />);

    await user.click(screen.getByRole("button", { name: "Add source" }));

    expect(setSelectedSource).toHaveBeenCalledWith(null);
    expect(setAction).toHaveBeenCalledWith("create");
  });
});
