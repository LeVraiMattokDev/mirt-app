export type MatchRange = readonly [start: number, end: number];

export type MatchSegment = { readonly text: string; readonly match: boolean };

function isWordStart(text: string, index: number): boolean {
  return index === 0 || !/[\p{L}\p{N}]/u.test(text[index - 1]!);
}

function findToken(lower: string, token: string): MatchRange[] {
  let fallback = -1;
  for (let index = lower.indexOf(token); index >= 0; index = lower.indexOf(token, index + 1)) {
    if (isWordStart(lower, index)) return [[index, index + token.length]];
    if (fallback < 0) fallback = index;
  }
  if (fallback >= 0) return [[fallback, fallback + token.length]];
  // Mirrors the ranking, which only matches subsequences for tokens of three or more characters.
  if (token.length < 3) return [];
  const ranges: Array<[number, number]> = [];
  let from = 0;
  for (const char of token) {
    const index = lower.indexOf(char, from);
    if (index < 0) return [];
    const last = ranges.at(-1);
    if (last && last[1] === index) last[1] = index + 1;
    else ranges.push([index, index + 1]);
    from = index + 1;
  }
  return ranges;
}

/** Character ranges of `text` that a search query matched, sorted and merged. */
export function modelPickerMatchRanges(text: string, query: string): MatchRange[] {
  const lower = text.toLowerCase();
  const tokens = query.toLowerCase().split(/\s+/u).filter(Boolean);
  const ranges = tokens.flatMap((token) => findToken(lower, token)).toSorted((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

export function splitByMatchRanges(
  text: string,
  ranges: ReadonlyArray<MatchRange>,
): MatchSegment[] {
  const segments: MatchSegment[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) segments.push({ text: text.slice(cursor, start), match: false });
    segments.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });
  return segments;
}

export type ModelPickerFieldMatch = {
  readonly field: "name" | "subProvider" | "slug";
  readonly text: string;
  readonly ranges: MatchRange[];
};

/**
 * The first field, in display order, that the query marks. Search also ranks on the provider and
 * slug, so a row whose name shows no match can still say why it is listed.
 */
export function modelPickerFieldMatch(
  fields: { name: string; subProvider?: string | undefined; slug: string },
  query: string,
): ModelPickerFieldMatch | null {
  if (!query.trim()) return null;
  for (const field of ["name", "subProvider", "slug"] as const) {
    const text = fields[field];
    if (!text) continue;
    const ranges = modelPickerMatchRanges(text, query);
    if (ranges.length > 0) return { field, text, ranges };
  }
  return null;
}

/**
 * Groups items by key in the order each group first appears, keeping the order inside a group,
 * so the best-ranked result's group leads.
 */
export function groupByFirstAppearance<T>(
  items: ReadonlyArray<T>,
  groupOf: (item: T) => string,
): T[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = groupOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()].flat();
}
