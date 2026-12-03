import { describe, expect, it } from "vite-plus/test";

import { formatContextTokens, getModelHints, modelHintKey } from "./modelPickerHints";

describe("modelHintKey", () => {
  it("drops path and vendor prefixes and normalizes dots", () => {
    expect(modelHintKey("claude-opus-5.5")).toBe("claude-opus-5-5");
    expect(modelHintKey("openrouter/google/Gemini-2.5-Pro")).toBe("gemini-2-5-pro");
    expect(modelHintKey("openai.gpt-5.6-luna")).toBe("gpt-5-6-luna");
  });
});

describe("getModelHints", () => {
  it("matches exact slugs before families", () => {
    expect(getModelHints("gpt-5-mini")).toMatchObject({ speed: "fast", strength: "everyday" });
  });

  it("gives new versions their family's hints", () => {
    expect(getModelHints("claude-opus-5-5")).toEqual(getModelHints("claude-opus-4.6"));
    expect(getModelHints("claude-sonnet-5-5")).toMatchObject({ speed: "balanced", cost: 2 });
    expect(getModelHints("github/gpt-5")).toMatchObject({ strength: "coding" });
    expect(getModelHints("openai.gpt-5.6-luna")).toMatchObject({ speed: "fast", cost: 1 });
    expect(getModelHints("gpt-live-codex")).toMatchObject({ strength: "coding" });
    expect(getModelHints("gemini-3.7-flash-high")).toMatchObject({
      speed: "fast",
      contextTokens: 1_000_000,
    });
    expect(getModelHints("openrouter/google/gemini-2.5-pro")).toMatchObject({
      strength: "longContext",
    });
  });

  it("returns null for unknown models", () => {
    expect(getModelHints("opencode/big-pickle")).toBeNull();
    expect(getModelHints("")).toBeNull();
    expect(getModelHints("custom-model")).toBeNull();
  });
});

describe("formatContextTokens", () => {
  it("rounds to K and M", () => {
    expect(formatContextTokens(200_000)).toBe("200K");
    expect(formatContextTokens(128_000)).toBe("128K");
    expect(formatContextTokens(1_000_000)).toBe("1M");
    expect(formatContextTokens(1_048_576)).toBe("1M");
    expect(formatContextTokens(1_500_000)).toBe("1.5M");
  });
});
