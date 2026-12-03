/**
 * Recently picked models, per environment. Client-only presentation state: it lives in this
 * browser's localStorage and never reaches the server or the model selection itself.
 */
export type ModelPickerRecent = { readonly instanceId: string; readonly slug: string };

export const MODEL_PICKER_RECENTS_LIMIT = 5;
const STORAGE_KEY = "mirt:model-picker-recents:v1";

/** Puts `entry` first, drops its older copy, and keeps at most `limit` entries. */
export function pushModelPickerRecent(
  recents: ReadonlyArray<ModelPickerRecent>,
  entry: ModelPickerRecent,
  limit = MODEL_PICKER_RECENTS_LIMIT,
): ModelPickerRecent[] {
  return [
    entry,
    ...recents.filter(
      (recent) => recent.instanceId !== entry.instanceId || recent.slug !== entry.slug,
    ),
  ].slice(0, limit);
}

/** Keeps only well-formed entries, so a hand-edited or older value never breaks the picker. */
export function parseModelPickerRecents(
  value: unknown,
  environmentId: string,
): ModelPickerRecent[] {
  if (typeof value !== "object" || value === null) return [];
  const list = (value as Record<string, unknown>)[environmentId];
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (item): item is ModelPickerRecent =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as ModelPickerRecent).instanceId === "string" &&
        typeof (item as ModelPickerRecent).slug === "string",
    )
    .slice(0, MODEL_PICKER_RECENTS_LIMIT);
}

function readAll(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function readModelPickerRecents(environmentId: string): ModelPickerRecent[] {
  return parseModelPickerRecents(readAll(), environmentId);
}

export function writeModelPickerRecents(
  environmentId: string,
  recents: ReadonlyArray<ModelPickerRecent>,
): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...readAll(), [environmentId]: recents }),
    );
  } catch {
    // Private windows and blocked storage simply go without recents.
  }
}
