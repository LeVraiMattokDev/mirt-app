import type { SVGProps } from "react";

import { cn } from "../lib/utils";

// Kept in sync with scripts/lib/mirt-brand.ts, which renders the icons from the same paths.
const MARK_VIEW_BOX = "2 5 20 17";
const LETTER_PATH =
  "M2 22V11A6 6 0 0 1 14 11V22H10V11A2 2 0 0 0 6 11V22ZM10 11A6 6 0 0 1 22 11V15.5H18V11A2 2 0 0 0 14 11Z";
const CURSOR_PATH = "M18 17H22V22H18Z";

/**
 * The Mirt mark: a lowercase m whose last leg ends in a typing cursor. `signal` paints the
 * cursor in the brand red; the default is a single-color glyph.
 */
export function MirtMark({
  tone = "mono",
  ...props
}: SVGProps<SVGSVGElement> & { readonly tone?: "mono" | "signal" }) {
  return (
    <svg {...props} viewBox={MARK_VIEW_BOX} xmlns="http://www.w3.org/2000/svg">
      <path d={LETTER_PATH} fill="currentColor" />
      <path d={CURSOR_PATH} fill={tone === "signal" ? "var(--mirt-signal)" : "currentColor"} />
    </svg>
  );
}

/** The lockup: the mark and the lowercase name, sized by the parent's font size. */
export function MirtWordmark({
  className,
  tone = "signal",
}: {
  readonly className?: string;
  /** mono over artwork, where the red cursor would lose contrast. */
  readonly tone?: "mono" | "signal";
}) {
  return (
    <span
      role="img"
      aria-label="Mirt"
      // Spacing in em so the lockup scales with the parent's font size.
      style={{ gap: "0.3em" }}
      className={cn(
        "inline-flex items-baseline leading-none font-semibold tracking-display",
        className,
      )}
    >
      <MirtMark
        tone={tone}
        aria-hidden
        style={{ height: "0.78em" }}
        className="w-auto shrink-0 self-center"
      />
      <span aria-hidden="true" style={{ transform: "translateY(-0.04em)" }}>
        mirt
      </span>
    </span>
  );
}
