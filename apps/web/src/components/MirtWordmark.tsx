import type { SVGProps } from "react";

import { cn } from "../lib/utils";

const MARK_VIEW_BOX = "205 255 614 513";
const LETTER_PATH =
  "M205 255H341L512 426L683 255H819V768H699V410L597 512V597H427V512L325 410V768H205Z";

/**
 * The Mirt mark: an M locked onto a square. `signal` paints the square in the
 * brand vermilion over the letter; the default is a single-color glyph.
 */
export function MirtMark({
  tone = "mono",
  ...props
}: SVGProps<SVGSVGElement> & { readonly tone?: "mono" | "signal" }) {
  return (
    <svg {...props} viewBox={MARK_VIEW_BOX} xmlns="http://www.w3.org/2000/svg">
      <path d={LETTER_PATH} fill="currentColor" />
      {tone === "signal" ? (
        <rect x="427" y="427" width="170" height="170" fill="var(--mirt-signal)" />
      ) : null}
    </svg>
  );
}

/** The lockup: two-tone mark and the "Mirt" name, sized by the parent's font size. */
export function MirtWordmark({
  className,
  tone = "signal",
}: {
  readonly className?: string;
  /** mono over artwork, where the vermilion square would lose contrast. */
  readonly tone?: "mono" | "signal";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 leading-none font-semibold tracking-display",
        className,
      )}
    >
      <MirtMark tone={tone} aria-hidden className="h-[0.86em] w-auto shrink-0" />
      <span>Mirt</span>
    </span>
  );
}
