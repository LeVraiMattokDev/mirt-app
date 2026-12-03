import { cn } from "~/lib/utils";
import type { ModelCost, ModelSpeed } from "./modelPickerHints";

export const SPEED_LEVEL: Record<ModelSpeed, 1 | 2 | 3> = { fast: 3, balanced: 2, thorough: 1 };

const BAR_HEIGHT = ["h-1", "h-1.5", "h-2"] as const;
const BAR_HEIGHT_LARGE = ["h-1.5", "h-2", "h-2.5"] as const;

/** Three rising bars, `level` of them lit. Decorative: callers name the value in text. */
export function ModelHintMeter(props: {
  level: 1 | 2 | 3 | ModelCost;
  size?: "sm" | "md";
  tone?: "muted" | "signal";
}) {
  const heights = props.size === "md" ? BAR_HEIGHT_LARGE : BAR_HEIGHT;
  return (
    <span className="inline-flex items-end gap-px" aria-hidden="true">
      {heights.map((height, index) => (
        <span
          key={height}
          className={cn(
            "w-0.5 rounded-xs",
            props.size === "md" && "w-1",
            height,
            index < props.level
              ? props.tone === "signal"
                ? "bg-primary"
                : "bg-current"
              : "bg-current opacity-25",
          )}
        />
      ))}
    </span>
  );
}
