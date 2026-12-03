import { describe, expect, it } from "vite-plus/test";

import { parseModelPickerRecents, pushModelPickerRecent } from "./modelPickerRecents";

const a = { instanceId: "claude", slug: "claude-opus-5-5" };
const b = { instanceId: "codex", slug: "gpt-5.5" };
const c = { instanceId: "claude", slug: "claude-haiku-5-5" };

describe("pushModelPickerRecent", () => {
  it("puts the newest first without duplicates", () => {
    expect(pushModelPickerRecent([a, b], b)).toEqual([b, a]);
    expect(pushModelPickerRecent([], a)).toEqual([a]);
  });

  it("tells instances apart for the same slug", () => {
    const other = { instanceId: "claude-work", slug: a.slug };
    expect(pushModelPickerRecent([a], other)).toEqual([other, a]);
  });

  it("keeps at most the limit", () => {
    expect(pushModelPickerRecent([a, b], c, 2)).toEqual([c, a]);
  });
});

describe("parseModelPickerRecents", () => {
  it("reads one environment's list", () => {
    expect(parseModelPickerRecents({ env: [a, b], other: [c] }, "env")).toEqual([a, b]);
  });

  it("ignores malformed values", () => {
    expect(parseModelPickerRecents(null, "env")).toEqual([]);
    expect(parseModelPickerRecents({ env: "nope" }, "env")).toEqual([]);
    expect(parseModelPickerRecents({ env: [a, { slug: 1 }, null, "x"] }, "env")).toEqual([a]);
  });
});
