import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { BrainIcon, GaugeIcon, StarIcon, ZapIcon } from "lucide-react";
import { type ReactNode, useSyncExternalStore } from "react";
import { Kbd } from "../ui/kbd";
import { cn } from "~/lib/utils";
import { getDisplayModelName } from "./providerIconUtils";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ModelHintMeter, SPEED_LEVEL } from "./ModelHintMeter";
import { providerModelKey } from "../../modelOrdering";
import {
  formatContextTokens,
  getModelHints,
  type ModelCost,
  type ModelHints,
  type ModelSpeed,
  type ModelStrength,
} from "./modelPickerHints";

export type ModelPickerInspectorModel = {
  key: string;
  slug: string;
  name: string;
  subProvider?: string | undefined;
  instanceDisplayName: string;
  driverKind: ProviderDriverKind;
  instanceAccentColor?: string | undefined;
  acpRegistryAgentId?: string | undefined;
  acpRegistryIconUrl?: string | undefined;
  instanceId: ProviderInstanceId;
  isUnavailable?: boolean | undefined;
};

/**
 * Holds the highlighted model outside React state, so moving the highlight re-renders the
 * inspector and the announcer, not the virtualized list.
 */
export function createModelPickerHighlightStore() {
  let value: ModelPickerInspectorModel | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: ModelPickerInspectorModel | null) {
      if (next === value || (next && value && next.key === value.key && sameFlags(next, value))) {
        return;
      }
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

function sameFlags(a: ModelPickerInspectorModel, b: ModelPickerInspectorModel) {
  return a.isUnavailable === b.isUnavailable;
}

export type ModelPickerHighlightStore = ReturnType<typeof createModelPickerHighlightStore>;

function useHighlighted(store: ModelPickerHighlightStore) {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

const SPEED_ICON = { fast: ZapIcon, balanced: GaugeIcon, thorough: BrainIcon } as const;

function useHintLabels() {
  const gt = useGT();
  const speed: Record<ModelSpeed, string> = {
    fast: gt({ context: "model speed hint" })`Fast`,
    balanced: gt({ context: "model speed hint" })`Balanced`,
    thorough: gt({ context: "model speed hint" })`Thorough`,
  };
  const cost: Record<ModelCost, string> = {
    1: gt`Low cost`,
    2: gt`Medium cost`,
    3: gt`High cost`,
  };
  const strength: Record<ModelStrength, string> = {
    hardProblems: gt`Best for hard problems`,
    coding: gt`Best for everyday coding`,
    everyday: gt`Good all-rounder`,
    quickEdits: gt`Best for quick edits`,
    longContext: gt`Best for large codebases`,
  };
  const context = (tokens: number) => gt`${{ size: formatContextTokens(tokens) }} context`;
  return { speed, cost, strength, context };
}

function HintPill(props: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-xs border border-border/80 bg-background px-1.5 text-2xs tabular-nums text-foreground",
        props.className,
      )}
    >
      {props.children}
    </span>
  );
}

/**
 * The inspector: a preview of the highlighted model (or the one in use when nothing is
 * highlighted), above the effort column. Text sits on the solid surface; only the band at the
 * top carries the ribbon gradient.
 */
export function ModelPickerInspector(props: {
  store: ModelPickerHighlightStore;
  /** The model in use, shown when the list has no highlight. */
  fallback: ModelPickerInspectorModel | null;
  /** Read live, so starring the highlighted row updates the badge at once. */
  favoriteKeys: ReadonlySet<string>;
}) {
  const gt = useGT();
  const labels = useHintLabels();
  const highlighted = useHighlighted(props.store);
  const model = highlighted ?? props.fallback;
  if (!model) return null;
  const isCurrent = model.key === props.fallback?.key;
  const isFavorite = props.favoriteKeys.has(providerModelKey(model.instanceId, model.slug));
  const hints = getModelHints(model.slug);
  const SpeedIcon = hints ? SPEED_ICON[hints.speed] : null;

  return (
    <section
      data-model-picker-inspector
      aria-label={gt`Model details`}
      className="shrink-0 border-b border-border/70 max-sm:hidden"
    >
      <div className="relative isolate h-20 overflow-hidden">
        <ModelAura seed={model.key} hints={hints} />
        <span className="absolute top-2 right-2 flex gap-1">
          {isFavorite ? (
            <HintPill>
              <StarIcon className="size-2.5 fill-current text-warning" aria-hidden="true" />
              <span className="sr-only">{gt`Favorite`}</span>
            </HintPill>
          ) : null}
          {model.isUnavailable ? (
            <HintPill>{gt({
              context: "badge on a model that cannot be selected",
            })`Unavailable`}</HintPill>
          ) : isCurrent ? (
            <HintPill>
              <span className="size-1.5 bg-primary" aria-hidden="true" />
              {gt({ context: "badge on the model the thread uses" })`In use`}
            </HintPill>
          ) : null}
        </span>
      </div>
      <div className="relative px-3.5 pb-3">
        <span className="-mt-5 mb-2 grid size-10 place-items-center rounded-lg border border-border/80 bg-popover shadow-sm/5">
          <ProviderInstanceIcon
            driverKind={model.driverKind}
            displayName={model.instanceDisplayName}
            accentColor={model.instanceAccentColor}
            acpRegistryAgentId={model.acpRegistryAgentId}
            acpRegistryIconUrl={model.acpRegistryIconUrl}
            className="size-5"
            iconClassName="size-5"
          />
        </span>
        <p className="truncate text-2xs text-muted-foreground">
          {model.subProvider
            ? `${model.instanceDisplayName} · ${model.subProvider}`
            : model.instanceDisplayName}
        </p>
        <h3 className="mt-0.5 line-clamp-2 text-lg leading-tight font-semibold tracking-tight text-foreground">
          {getDisplayModelName(model)}
        </h3>
        <p className="mt-0.5 truncate font-mono text-2xs text-muted-foreground">{model.slug}</p>
        {hints && SpeedIcon ? (
          <>
            <dl className="mt-3 flex flex-col gap-1.5 text-xs">
              <div className="flex items-center gap-3">
                <dt className="w-16 shrink-0 text-muted-foreground">
                  {gt({ context: "model hint label" })`Speed`}
                </dt>
                <dd className="flex items-center gap-1.5 text-foreground">
                  <ModelHintMeter level={SPEED_LEVEL[hints.speed]} size="md" tone="signal" />
                  {labels.speed[hints.speed]}
                </dd>
              </div>
              <div className="flex items-center gap-3">
                <dt className="w-16 shrink-0 text-muted-foreground">
                  {gt({ context: "model hint label" })`Cost`}
                </dt>
                <dd className="flex items-center gap-1.5 text-foreground">
                  <ModelHintMeter level={hints.cost} size="md" tone="signal" />
                  {labels.cost[hints.cost]}
                </dd>
              </div>
              {hints.contextTokens ? (
                <div className="flex items-center gap-3">
                  <dt className="w-16 shrink-0 text-muted-foreground">
                    {gt({ context: "model hint label: context window" })`Context`}
                  </dt>
                  <dd className="text-foreground tabular-nums">
                    {formatContextTokens(hints.contextTokens)}
                  </dd>
                </div>
              ) : null}
            </dl>
            <p className="mt-2.5 flex items-center gap-1.5 text-xs leading-snug text-foreground">
              <SpeedIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              {labels.strength[hints.strength]}
            </p>
          </>
        ) : (
          <p className="mt-3 text-xs leading-snug text-muted-foreground">
            {gt`No speed or cost hints for this model yet.`}
          </p>
        )}
        {!isCurrent && !model.isUnavailable ? (
          <p className="mt-2.5 flex items-center gap-1 text-2xs text-muted-foreground">
            <Kbd>↵</Kbd>
            {gt`Switch to this model`}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function seededUnit(seed: string, salt: number) {
  let hash = 2166136261 ^ salt;
  for (let index = 0; index < seed.length; index += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

/**
 * The inspector's header art: two translucent discs whose overlap blooms into a brighter third
 * color. Each model gets its own arrangement, and faster models pull the discs closer together,
 * so moving the highlight slides the layers into a new meeting point.
 */
function ModelAura(props: { seed: string; hints: ModelHints | null }) {
  const reach = props.hints
    ? { fast: 0.12, balanced: 0.22, thorough: 0.32 }[props.hints.speed]
    : 0.22;
  const ax = 18 + seededUnit(props.seed, 1) * 34;
  const ay = 20 + seededUnit(props.seed, 2) * 50;
  const bx = ax + 22 + reach * 60;
  const by = 30 + seededUnit(props.seed, 3) * 50;
  return (
    <div className="model-aura" aria-hidden="true">
      <span className="model-aura-disc model-aura-a" style={{ left: `${ax}%`, top: `${ay}%` }} />
      <span className="model-aura-disc model-aura-b" style={{ left: `${bx}%`, top: `${by}%` }} />
    </div>
  );
}

/** Reads the highlighted model's hints after its name, which the option itself announces. */
export function ModelPickerHintAnnouncer(props: { store: ModelPickerHighlightStore }) {
  const labels = useHintLabels();
  const highlighted = useHighlighted(props.store);
  const hints: ModelHints | null = highlighted ? getModelHints(highlighted.slug) : null;
  const summary = hints
    ? [
        labels.speed[hints.speed],
        labels.cost[hints.cost],
        hints.contextTokens ? labels.context(hints.contextTokens) : null,
        labels.strength[hints.strength],
      ]
        .filter(Boolean)
        .join(", ")
    : "";
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true">
      {summary}
    </div>
  );
}

/**
 * The keys that work right now. List keys hide when there is nothing to move through. Esc has its
 * own slot that never shrinks; the other hints clip first, and the narrow undocked picker leaves
 * out the arrow keys.
 */
export function ModelPickerKeyboardFooter(props: {
  hasResults: boolean;
  searching: boolean;
  multiple: boolean;
  docked: boolean;
}) {
  const gt = useGT();
  const key = (keys: string, label: string) => (
    <span className="flex shrink-0 items-center gap-1">
      <Kbd>{keys}</Kbd>
      {label}
    </span>
  );
  return (
    <div
      className={cn(
        "flex h-7 shrink-0 items-center border-t border-border/70 px-3 text-2xs text-muted-foreground",
        props.docked ? "gap-3" : "mt-auto gap-2",
      )}
      aria-hidden="true"
    >
      <span
        className={cn(
          "flex min-w-0 flex-1 items-center overflow-hidden",
          props.docked ? "gap-3" : "gap-2",
        )}
      >
        {props.hasResults ? (
          <>
            {props.docked ? key("↑↓", gt({ context: "keyboard hint: arrow keys" })`Move`) : null}
            {key("↵", gt({ context: "keyboard hint: Enter" })`Choose`)}
            {props.multiple ? key("⇧↵", gt({ context: "keyboard hint: Shift+Enter" })`Add`) : null}
            {props.docked
              ? key("→", gt({ context: "keyboard hint: move to the effort column" })`Effort`)
              : null}
          </>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap">
        <Kbd>Esc</Kbd>
        {props.searching
          ? gt({ context: "keyboard hint: Escape clears the search" })`Clear`
          : gt({ context: "keyboard hint: Escape" })`Close`}
      </span>
    </div>
  );
}
