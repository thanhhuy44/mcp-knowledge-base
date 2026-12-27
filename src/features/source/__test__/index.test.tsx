import type { ComponentProps, ReactElement } from "react";

import type * as TanstackRouter from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as SourceContext from "../context";
import { SourcesPage, SourcesPageContent } from "../index";
import { createSourceContextValue, createSourceListItem } from "./fixtures";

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

describe("SourcesPageContent", () => {
  it("renders the header, filters, empty table and no modals for action null", () => {
    mockSourceContext();

    render(<SourcesPageContent />);

    expect(
      screen.getByRole("heading", { name: "Sources", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Search sources")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Status" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Kind" })).toBeInTheDocument();
    expect(screen.getByText("No sources yet")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders the add source modal only when action is create", () => {
    mockSourceContext({ action: "create" });

    render(<SourcesPageContent />);

    expect(
      screen.getByRole("dialog", { name: "Add source" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Delete source?" }),
    ).not.toBeInTheDocument();
  });

  it("renders the delete confirmation modal only when action is delete with a selected source", () => {
    mockSourceContext({
      action: "delete",
      selectedSource: createSourceListItem(),
    });

    render(<SourcesPageContent />);

    expect(
      screen.getByRole("dialog", { name: "Delete source?" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Add source" }),
    ).not.toBeInTheDocument();
  });
});

describe("SourcesPage", () => {
  it("wraps page content in the source context provider", () => {
    mockSourceContext();
    const providerSpy = vi
      .spyOn(SourceContext, "SourceContextProvider")
      .mockImplementation(({ children }) => <>{children}</>);

    render(<SourcesPage />);

    expect(providerSpy).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("heading", { name: "Sources", level: 1 }),
    ).toBeInTheDocument();
  });
});
