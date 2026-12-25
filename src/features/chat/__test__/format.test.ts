import { describe, expect, it } from "vitest";

import { extractCitationMarkers } from "../format";

describe("extractCitationMarkers", () => {
  it("extracts unique valid marker numbers in first-occurrence order", () => {
    expect(
      extractCitationMarkers("First [2] then [1] then [2] again and [3]."),
    ).toEqual([2, 1, 3]);
  });

  it("returns an empty list when there are no markers", () => {
    expect(extractCitationMarkers("No citations here.")).toEqual([]);
  });

  it("ignores zero and malformed markers", () => {
    expect(extractCitationMarkers("[0] [abc] [] [4a] [-1] [ 5 ] [6]")).toEqual([
      6,
    ]);
  });

  it("handles repeated and adjacent markers", () => {
    expect(extractCitationMarkers("[1][1][2][1]")).toEqual([1, 2]);
  });
});
