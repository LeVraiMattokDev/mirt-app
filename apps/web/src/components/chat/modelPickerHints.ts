export type ModelSpeed = "fast" | "balanced" | "thorough";
export type ModelCost = 1 | 2 | 3;
export type ModelStrength = "hardProblems" | "coding" | "everyday" | "quickEdits" | "longContext";

export type ModelHints = {
  readonly speed: ModelSpeed;
  readonly cost: ModelCost;
  readonly strength: ModelStrength;
  readonly contextTokens?: number;
};

// Claude families span 200K and 1M context windows, so they carry no count; the effort column shows
// the selected model's real window when the provider offers a choice.
const OPUS: ModelHints = { speed: "thorough", cost: 3, strength: "hardProblems" };
const SONNET: ModelHints = { speed: "balanced", cost: 2, strength: "coding" };
const HAIKU: ModelHints = { speed: "fast", cost: 1, strength: "quickEdits" };
const REASONING: ModelHints = { speed: "thorough", cost: 3, strength: "hardProblems" };
const SMALL: ModelHints = { speed: "fast", cost: 1, strength: "quickEdits" };
const GEMINI_PRO: ModelHints = {
  speed: "thorough",
  cost: 2,
  strength: "longContext",
  contextTokens: 1_000_000,
};
const GEMINI_FLASH: ModelHints = {
  speed: "fast",
  cost: 1,
  strength: "quickEdits",
  contextTokens: 1_000_000,
};

/** Exact slugs, checked first. Keys use {@link modelHintKey}'s normal form. */
const MODEL_HINTS_BY_SLUG: Readonly<Record<string, ModelHints>> = {
  "gpt-5-mini": { speed: "fast", cost: 1, strength: "everyday" },
};

/**
 * Families, first match wins. Hints are indicative, so a new version inherits its family's.
 * Size words match as whole dash-separated parts, so dated and effort suffixes still match.
 */
const MODEL_HINT_FAMILIES: ReadonlyArray<readonly [RegExp, ModelHints]> = [
  [/^claude-(?:fable|opus)(?:$|-)/u, OPUS],
  [/^claude-sonnet(?:$|-)/u, SONNET],
  [/^claude-haiku(?:$|-)/u, HAIKU],
  [/^o\d+-(?:mini|nano)(?:$|-)/u, { speed: "balanced", cost: 1, strength: "coding" }],
  [/^o\d+(?:$|-)/u, REASONING],
  [/codex(?:$|-)/u, { speed: "balanced", cost: 2, strength: "coding" }],
  [/^gpt-.*-(?:mini|nano|luna)(?:$|-)/u, SMALL],
  [/^gpt-.*-pro(?:$|-)/u, REASONING],
  [/^gpt-/u, { speed: "balanced", cost: 2, strength: "coding" }],
  [/^gemini-.*-pro(?:$|-)/u, GEMINI_PRO],
  [/^gemini-.*-(?:flash|lite)(?:$|-)/u, GEMINI_FLASH],
  [/^grok(?:$|-)/u, { speed: "balanced", cost: 2, strength: "everyday" }],
  [/^(?:kimi|deepseek|qwen|glm)(?:$|-)/u, { speed: "balanced", cost: 1, strength: "coding" }],
];

/**
 * The slug's last path segment, lowercased, without a vendor prefix, with dots as dashes:
 * `openrouter/openai/GPT-5.5` and `openai.gpt-5.5` both become `gpt-5-5`.
 */
export function modelHintKey(slug: string): string {
  return slug
    .slice(slug.lastIndexOf("/") + 1)
    .toLowerCase()
    .replace(/^[a-z]+\.(?=[a-z])/u, "")
    .replaceAll(".", "-");
}

/** Static hints for a model, or null when nothing is known. Never throws, never fetches. */
export function getModelHints(slug: string): ModelHints | null {
  const key = modelHintKey(slug);
  const exact = MODEL_HINTS_BY_SLUG[key];
  if (exact) return exact;
  for (const [pattern, hints] of MODEL_HINT_FAMILIES) {
    if (pattern.test(key)) return hints;
  }
  return null;
}

/** `200000` → `200K`, `1000000` → `1M`. */
export function formatContextTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(1))}M`;
  return `${Math.round(tokens / 1000)}K`;
}
