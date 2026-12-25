import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SourceDetailChunks } from "../components/detail-chunks";
import * as DetailContext from "../context/detail";
import {
  createDetailQuery,
  createSourceDetail,
  createSourceDetailChunk,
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

describe("SourceDetailChunks", () => {
  it("renders chunks in returned ordinal order with counts and content", () => {
    mockDetailContext({
      detailQuery: createDetailQuery({
        data: createSourceDetail({
          chunks: [
            createSourceDetailChunk({
              id: "chunk-1",
              ordinal: 1,
              content: "Second returned chunk",
              charCount: 21,
            }),
            createSourceDetailChunk({
              id: "chunk-0",
              ordinal: 0,
              content: "First returned chunk",
              charCount: 20,
            }),
          ],
        }),
      }),
    });

    render(<SourceDetailChunks />);

    expect(
      screen.getByRole("heading", { name: "Chunks", level: 2 }),
    ).toBeInTheDocument();

    const chunkLabels = screen.getAllByText(/^Chunk \d+$/);
    expect(chunkLabels.map((label) => label.textContent)).toEqual([
      "Chunk 1",
      "Chunk 0",
    ]);
    expect(screen.getByText("21 chars")).toBeInTheDocument();
    expect(screen.getByText("20 chars")).toBeInTheDocument();
    expect(screen.getByText("Second returned chunk")).toBeInTheDocument();
    expect(screen.getByText("First returned chunk")).toBeInTheDocument();
  });

  it("shows an empty message when there are no chunks", () => {
    mockDetailContext({
      detailQuery: createDetailQuery({
        data: createSourceDetail({ chunks: [] }),
      }),
    });

    render(<SourceDetailChunks />);

    expect(
      screen.getByText("No chunks stored for this source yet."),
    ).toBeInTheDocument();
  });
});
