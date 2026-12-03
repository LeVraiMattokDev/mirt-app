import { type ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { memo } from "react";
import { BrainIcon, GaugeIcon, StarIcon, ZapIcon } from "lucide-react";
import { getDisplayModelName } from "./providerIconUtils";
import { ComboboxItem } from "../ui/combobox";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Kbd } from "../ui/kbd";
import { cn } from "~/lib/utils";
import { modelPickerModelKey } from "./modelPickerKeys";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  type MatchRange,
  modelPickerFieldMatch,
  modelPickerMatchRanges,
  splitByMatchRanges,
} from "./modelPickerMatch";
import { formatContextTokens, getModelHints } from "./modelPickerHints";
import { ModelHintMeter } from "./ModelHintMeter";

const SPEED_ICON = { fast: ZapIcon, balanced: GaugeIcon, thorough: BrainIcon } as const;

function MatchedText(props: { text: string; ranges: ReadonlyArray<MatchRange> }) {
  if (props.ranges.length === 0) return props.text;
  return splitByMatchRanges(props.text, props.ranges).map((segment, index) =>
    segment.match ? (
      <mark
        // oxlint-disable-next-line react/no-array-index-key -- segments have no identity
        key={index}
        className="bg-transparent font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-3"
      >
        {segment.text}
      </mark>
    ) : (
      segment.text
    ),
  );
}

export const ModelListRow = memo(function ModelListRow(props: {
  index: number;
  slug: string;
  name: string;
  subProvider?: string | undefined;
  instanceId: ProviderInstanceId;
  driverKind: ProviderDriverKind;
  providerDisplayName: string;
  providerAccentColor?: string | undefined;
  acpRegistryAgentId?: string | undefined;
  acpRegistryIconUrl?: string | undefined;
  isFavorite: boolean;
  /** In Favorites every row is starred, so the star shows only on hover. */
  favoriteStarOnHover?: boolean;
  isSelected: boolean;
  /** Marks this instance apart from another of the same provider. */
  showInstanceBadge: boolean;
  showNewBadge?: boolean;
  unavailable?: boolean;
  jumpLabel?: string | null;
  /** The search text, so the row can mark what matched. */
  query?: string;
  disabledReason?: string | null;
  onToggleFavorite: (instanceId: ProviderInstanceId, slug: string) => void;
}) {
  const gt = useGT();
  const model = {
    slug: props.slug,
    name: props.name,
    subProvider: props.subProvider,
  };

  const displayName = getDisplayModelName(model);
  const matchRanges = props.query ? modelPickerMatchRanges(displayName, props.query) : [];
  const hints = getModelHints(props.slug);
  // Search also ranks on the backend and slug; when the name shows no match, mark the field that did.
  const fieldMatch =
    matchRanges.length === 0 && props.query
      ? modelPickerFieldMatch(
          { name: displayName, subProvider: props.subProvider, slug: props.slug },
          props.query,
        )
      : null;
  const SpeedIcon = hints ? SPEED_ICON[hints.speed] : null;

  const row = (
    <ComboboxItem
      hideIndicator
      selectedFill={false}
      highlightEdge
      index={props.index}
      value={modelPickerModelKey(props.instanceId, props.slug)}
      disabled={Boolean(props.disabledReason)}
      className={cn(
        "group relative w-full !min-w-0 max-w-full cursor-pointer",
        props.disabledReason &&
          "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
      )}
    >
      {/* One row shape in every tab: the logo names the provider, so Favorites needs no second line. */}
      <ProviderInstanceIcon
        driverKind={props.driverKind}
        displayName={props.providerDisplayName}
        accentColor={props.providerAccentColor}
        acpRegistryAgentId={props.acpRegistryAgentId}
        acpRegistryIconUrl={props.acpRegistryIconUrl}
        showBadge={props.showInstanceBadge}
        className="size-4"
        iconClassName="size-4"
        indicatorBackground="var(--popover)"
        badgeClassName="right-[-0.125rem] bottom-[-0.125rem] h-3 min-w-3 px-0.5 text-5xs"
      />
      <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <div
          className="min-w-0 truncate text-sm font-normal leading-snug"
          // Names the row in full on hover only when it is cut off.
          onPointerEnter={(event) => {
            const name = event.currentTarget;
            name.title = name.scrollWidth > name.clientWidth ? displayName : "";
          }}
        >
          <MatchedText text={displayName} ranges={matchRanges} />
          {/* The logo is decorative, so name the provider for screen readers. */}
          <span className="sr-only">, {props.providerDisplayName}</span>
        </div>
        {props.isSelected ? (
          // The logo's cursor block marks the model in use.
          <span className="size-1.5 shrink-0 translate-y-1 bg-primary" aria-hidden="true" />
        ) : null}
        {props.subProvider ? (
          <span className="min-w-0 shrink truncate text-xs text-muted-foreground">
            <MatchedText
              text={props.subProvider}
              ranges={fieldMatch?.field === "subProvider" ? fieldMatch.ranges : []}
            />
          </span>
        ) : null}
        {fieldMatch?.field === "slug" ? (
          <span className="min-w-0 shrink truncate font-mono text-3xs text-muted-foreground">
            <MatchedText text={fieldMatch.text} ranges={fieldMatch.ranges} />
          </span>
        ) : null}
        {props.showNewBadge ? (
          <span
            className="shrink-0 rounded border border-update/35 bg-update/15 px-0.5 py-px text-3xs font-bold uppercase leading-none tracking-wide text-update-foreground"
            aria-label={gt`New model`}
          >
            {gt({ context: "badge on a newly added model" })`New`}
          </span>
        ) : null}
        {props.unavailable ? (
          <Badge variant="outline" size="sm">
            <T context="badge on a model that cannot be selected">Unavailable</T>
          </Badge>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {/* Fixed slots, so context, speed and cost line up down the list. */}
        <span
          className="flex w-14 items-center justify-end gap-1.5 text-3xs tabular-nums text-muted-foreground"
          aria-hidden="true"
        >
          {hints?.contextTokens ? formatContextTokens(hints.contextTokens) : null}
          <span className="grid size-3 place-items-center">
            {SpeedIcon ? <SpeedIcon className="size-3" /> : null}
          </span>
          <span className="grid w-2 place-items-center">
            {hints ? <ModelHintMeter level={hints.cost} /> : null}
          </span>
        </span>
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              onClick={(event) => {
                event.stopPropagation();
                props.onToggleFavorite(props.instanceId, props.slug);
              }}
              onKeyDown={(event) => {
                event.stopPropagation();
              }}
              disabled={Boolean(props.disabledReason)}
              aria-label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
            >
              <StarIcon
                className={cn(
                  "size-3.5 sm:size-3",
                  props.isFavorite && "fill-current text-warning",
                  (!props.isFavorite || props.favoriteStarOnHover) &&
                    "opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100 in-focus-visible:opacity-100 pointer-coarse:opacity-100",
                )}
              />
            </Button>
          }
          label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
          align="center"
        />
        {props.jumpLabel ? <Kbd>{props.jumpLabel}</Kbd> : null}
      </div>
    </ComboboxItem>
  );

  if (!props.disabledReason) {
    return row;
  }

  return (
    <SharedTooltipTrigger render={row} label={props.disabledReason} side="left" align="center" />
  );
});
