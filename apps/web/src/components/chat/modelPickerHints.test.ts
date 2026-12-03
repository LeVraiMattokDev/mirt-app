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

  it("tolerates dated and effort suffixes", () => {
    expect(getModelHints("gpt-5-mini-2025-08-07")).toMatchObject({ speed: "fast", cost: 1 });
    expect(getModelHints("gpt-5.4-mini-high")).toMatchObject({ speed: "fast", cost: 1 });
    expect(getModelHints("claude-sonnet-4-5-20250929")).toMatchObject({ speed: "balanced" });
    expect(getModelHints("claude-opus-4-1[1m]")).toMatchObject({ strength: "hardProblems" });
    expect(getModelHints("gemini-3.1-pro-high")).toMatchObject({ strength: "longContext" });
  });

  it("treats pro and o-series models as reasoning models", () => {
    expect(getModelHints("gpt-5-pro")).toMatchObject({ speed: "thorough", cost: 3 });
    expect(getModelHints("gpt-5.5-pro-2026-01-10")).toMatchObject({ strength: "hardProblems" });
    expect(getModelHints("o3")).toMatchObject({ speed: "thorough", strength: "hardProblems" });
    expect(getModelHints("openai/o1-preview")).toMatchObject({ speed: "thorough" });
    expect(getModelHints("o4-mini")).toMatchObject({ cost: 1, strength: "coding" });
  });

  it("claims no context size for families that span several windows", () => {
    expect(getModelHints("claude-opus-5-5")?.contextTokens).toBeUndefined();
    expect(getModelHints("claude-haiku-5-5")?.contextTokens).toBeUndefined();
  });

  it("does not match a family name inside another word", () => {
    expect(getModelHints("claude-sonnetish")).toBeNull();
    expect(getModelHints("grokker")).toBeNull();
    expect(getModelHints("gpt-5-ministral")).toMatchObject({ speed: "balanced" });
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
