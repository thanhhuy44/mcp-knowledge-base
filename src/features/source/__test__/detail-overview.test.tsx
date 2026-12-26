import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SourceDetailOverview } from "../components/detail-overview";
import * as DetailContext from "../context/detail";
import {
  createDetailQuery,
  createMutationFixture,
  createSourceDetail,
  createSourceDetailContextValue,
} from "./fixtures";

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

describe("SourceDetailOverview", () => {
  it("renders metadata, failure state and raw text preview", async () => {
    const user = userEvent.setup();
    const retryMutate = vi.fn();
    const context = mockDetailContext({
      detailQuery: createDetailQuery({
        data: createSourceDetail({
          status: "failed",
          error: "Ingestion failed safely",
          rawTextPreview: "Preview text",
          rawTextTruncated: false,
          embeddingProvider: "mock",
          embeddingModel: "mock-hash-v1",
          createdAt: new Date("2026-01-15T09:00:00.000Z"),
          updatedAt: new Date("2026-01-16T09:00:00.000Z"),
          readyAt: new Date("2026-01-17T09:00:00.000Z"),
        }),
      }),
      retryMutation: createMutationFixture({ mutate: retryMutate }),
    });

    render(<SourceDetailOverview />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Ingestion failed safely",
    );
    expect(screen.getByText("Jan 15, 2026")).toBeInTheDocument();
    expect(screen.getByText("Jan 16, 2026")).toBeInTheDocument();
    expect(screen.getByText("Jan 17, 2026")).toBeInTheDocument();
    expect(screen.getByText("2.0 KB")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("mock")).toBeInTheDocument();
    expect(screen.getByText("mock-hash-v1")).toBeInTheDocument();

    const retryButton = screen.getByRole("button", { name: "Retry source" });
    expect(retryButton).toBeEnabled();
    await user.click(retryButton);
    expect(retryMutate).toHaveBeenCalledWith({
      id: context.detailQuery.data?.id,
    });

    expect(
      screen.getByRole("heading", { name: "Source text", level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Preview text")).toBeInTheDocument();
    expect(
      screen.queryByText(/first 5,000 characters/i),
    ).not.toBeInTheDocument();
  });

  it("disables the retry button while a retry is pending", () => {
    mockDetailContext({
      detailQuery: createDetailQuery({
        data: createSourceDetail({
          status: "failed",
          error: "Still failing",
        }),
      }),
      retryMutation: createMutationFixture({ isPending: true }),
    });

    render(<SourceDetailOverview />);

    expect(screen.getByRole("button", { name: "Retrying..." })).toBeDisabled();
  });

  it("shows the truncated preview note when raw text is longer than the preview", () => {
    mockDetailContext({
      detailQuery: createDetailQuery({
        data: createSourceDetail({
          rawTextPreview: "Truncated preview",
          rawTextTruncated: true,
        }),
      }),
    });

    render(<SourceDetailOverview />);

    expect(screen.getByText("Truncated preview")).toBeInTheDocument();
    expect(
      screen.getByText(/preview is limited to the first 5,000 characters/i),
    ).toBeInTheDocument();
  });

  it("shows a clear empty-text message when no preview is stored", () => {
    mockDetailContext({
      detailQuery: createDetailQuery({
        data: createSourceDetail({
          rawTextPreview: null,
          rawTextTruncated: false,
          embeddingProvider: null,
          embeddingModel: null,
        }),
      }),
    });

    render(<SourceDetailOverview />);

    expect(screen.getByText("No extracted text stored.")).toBeInTheDocument();
    expect(screen.queryByText("Embedding provider")).not.toBeInTheDocument();
    expect(screen.queryByText("Embedding model")).not.toBeInTheDocument();
  });
});
