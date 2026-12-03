import { useGT } from "gt-react";
import { BrainIcon, GaugeIcon, ZapIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Kbd } from "../ui/kbd";
import { getDisplayModelName } from "./providerIconUtils";
import {
  formatContextTokens,
  getModelHints,
  type ModelCost,
  type ModelSpeed,
  type ModelStrength,
} from "./modelPickerHints";

/**
 * Holds the highlighted row outside React state, so moving the highlight re-renders this strip
 * and not the whole picker.
 */
export function createModelPickerHighlightStore() {
  let value: string | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: string | null) {
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type ModelPickerHighlightStore = ReturnType<typeof createModelPickerHighlightStore>;

export type ModelPickerDetailModel = {
  slug: string;
  name: string;
  subProvider?: string | undefined;
  instanceDisplayName: string;
};

const SPEED_ICON = { fast: ZapIcon, balanced: GaugeIcon, thorough: BrainIcon } as const;

/** One line below the list: what the highlighted model is good for, or the keyboard map. */
export function ModelPickerDetail(props: {
  store: ModelPickerHighlightStore;
  resolve: (modelKey: string) => ModelPickerDetailModel | undefined;
  multiple: boolean;
  searching: boolean;
}) {
  const gt = useGT();
  const highlightedKey = useSyncExternalStore(props.store.subscribe, props.store.get);
  const model = highlightedKey ? props.resolve(highlightedKey) : undefined;

  const speedLabel: Record<ModelSpeed, string> = {
    fast: gt({ context: "model speed hint" })`Fast`,
    balanced: gt({ context: "model speed hint" })`Balanced`,
    thorough: gt({ context: "model speed hint" })`Thorough`,
  };
  const costLabel: Record<ModelCost, string> = {
    1: gt`Low cost`,
    2: gt`Medium cost`,
    3: gt`High cost`,
  };
  const strengthLabel: Record<ModelStrength, string> = {
    hardProblems: gt`Best for hard problems`,
    coding: gt`Best for everyday coding`,
    everyday: gt`Good all-rounder`,
    quickEdits: gt`Best for quick edits`,
    longContext: gt`Best for large codebases`,
  };

  if (!model) {
    return (
      <div
        className="mt-auto flex h-9 shrink-0 items-center gap-3 border-t border-border/70 px-3 text-2xs text-muted-foreground"
        aria-hidden="true"
      >
        <span className="flex items-center gap-1">
          <Kbd>↑↓</Kbd>
          {gt({ context: "keyboard hint: arrow keys" })`Move`}
        </span>
        <span className="flex items-center gap-1">
          <Kbd>↵</Kbd>
          {gt({ context: "keyboard hint: Enter" })`Choose`}
        </span>
        {props.multiple ? (
          <span className="flex items-center gap-1">
            <Kbd>⇧↵</Kbd>
            {gt({ context: "keyboard hint: Shift+Enter" })`Add`}
          </span>
        ) : null}
        <span className="flex items-center gap-1">
          <Kbd>Esc</Kbd>
          {props.searching
            ? gt({ context: "keyboard hint: Escape clears the search" })`Clear`
            : gt({ context: "keyboard hint: Escape" })`Close`}
        </span>
      </div>
    );
  }

  const hints = getModelHints(model.slug);
  const SpeedIcon = hints ? SPEED_ICON[hints.speed] : null;
  return (
    <div
      data-model-picker-detail
      className="mt-auto flex h-9 shrink-0 items-center gap-2 border-t border-border/70 px-3 text-2xs text-muted-foreground"
    >
      {hints && SpeedIcon ? (
        <>
          <span className="flex shrink-0 items-center gap-1 text-foreground">
            <SpeedIcon className="size-3" aria-hidden="true" />
            {speedLabel[hints.speed]}
          </span>
          <span className="shrink-0 tabular-nums">
            <span className="text-foreground" aria-hidden="true">
              {"$".repeat(hints.cost)}
            </span>
            <span className="opacity-35" aria-hidden="true">
              {"$".repeat(3 - hints.cost)}
            </span>
            <span className="sr-only">{costLabel[hints.cost]}</span>
          </span>
          {hints.contextTokens ? (
            <span className="shrink-0 tabular-nums">
              {gt`${{ size: formatContextTokens(hints.contextTokens) }} context`}
            </span>
          ) : null}
          <span className="min-w-0 truncate">{strengthLabel[hints.strength]}</span>
        </>
      ) : (
        <span className="min-w-0 truncate">
          <span className="text-foreground">{getDisplayModelName(model)}</span>
          {" · "}
          {model.instanceDisplayName}
          {" · "}
          <span className="font-mono">{model.slug}</span>
        </span>
      )}
    </div>
  );
}
