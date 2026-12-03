import { describe, expect, it } from "vite-plus/test";

import { modelPickerMatchRanges, splitByMatchRanges } from "./modelPickerMatch";

describe("modelPickerMatchRanges", () => {
  it("prefers a match at the start of a word", () => {
    expect(modelPickerMatchRanges("Claude Sonnet 5.5", "son")).toEqual([[7, 10]]);
    expect(modelPickerMatchRanges("Personal Sonnet", "son")).toEqual([[9, 12]]);
  });

  it("falls back to a match inside a word", () => {
    expect(modelPickerMatchRanges("GPT-5 Codex", "dex")).toEqual([[8, 11]]);
  });

  it("matches each token and merges overlapping ranges", () => {
    expect(modelPickerMatchRanges("Claude Opus 5.5", "opus 5.5")).toEqual([
      [7, 11],
      [12, 15],
    ]);
    expect(modelPickerMatchRanges("Claude Opus", "opus op")).toEqual([[7, 11]]);
    expect(modelPickerMatchRanges("Claude Opus", "CLAUDE op")).toEqual([
      [0, 6],
      [7, 9],
    ]);
  });

  it("highlights a subsequence for longer tokens only", () => {
    expect(modelPickerMatchRanges("Gemini Flash", "gfl")).toEqual([
      [0, 1],
      [7, 9],
    ]);
    expect(modelPickerMatchRanges("Gemini Flash", "gf")).toEqual([]);
  });

  it("returns nothing for an empty query or a miss", () => {
    expect(modelPickerMatchRanges("Haiku", "  ")).toEqual([]);
    expect(modelPickerMatchRanges("Haiku", "xyz")).toEqual([]);
  });
});

describe("splitByMatchRanges", () => {
  it("covers the whole text in order", () => {
    expect(splitByMatchRanges("GPT-5 Codex", [[6, 9]])).toEqual([
      { text: "GPT-5 ", match: false },
      { text: "Cod", match: true },
      { text: "ex", match: false },
    ]);
    expect(splitByMatchRanges("Haiku", [])).toEqual([{ text: "Haiku", match: false }]);
  });
});
