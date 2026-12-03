import { useId, type SVGProps } from "react";

import { cn } from "../lib/utils";

// Kept in sync with scripts/lib/mirt-brand.ts, which renders the icons from the same paths.
const MARK_VIEW_BOX = "2 5 20 17";
const LETTER_PATH =
  "M2 22V11A6 6 0 0 1 14 11V22H10V11A2 2 0 0 0 6 11V22ZM10 11A6 6 0 0 1 22 11V15.5H18V11A2 2 0 0 0 14 11Z";
const RIGHT_PATH = "M14 11A6 6 0 0 0 12 6.528A6 6 0 0 1 22 11V15.5H18V11A2 2 0 0 0 14 11Z";
const OVERLAP_PATH = "M10 22V11A6 6 0 0 1 12 6.528A6 6 0 0 1 14 11V22Z";
const CURSOR_PATH = "M18 17H22V22H18Z";
const WORD_VIEW_BOX = { top: -1466, width: 3499, height: 1486 } as const;
const WORD_LETTERS_PATH =
  "M0 0L0 -1053L257 -1053L257 -865L230 -899L257 -899Q305 -978 389 -1026Q473 -1073 587 -1073Q699 -1073 788 -1014Q877 -956 904 -867Q968 -970 1058 -1022Q1148 -1073 1259 -1073Q1424 -1073 1521 -970Q1619 -866 1619 -699L1619 0L1355 0L1355 -617Q1355 -722 1307 -781Q1259 -840 1172 -840Q1081 -840 1011 -771Q941 -703 941 -589L941 0L678 0L678 -616Q678 -718 630 -779Q582 -840 492 -840Q400 -840 332 -771Q263 -702 263 -590L263 0ZM1769 0L1769 -1053L2032 -1053L2032 0ZM2182 0L2182 -1053L2426 -1053L2426 -869L2409 -889L2426 -889Q2480 -985 2552 -1029Q2625 -1073 2700 -1073Q2719 -1073 2741 -1070Q2763 -1067 2797 -1059L2797 -819Q2764 -827 2737 -831Q2710 -834 2690 -834Q2592 -834 2519 -761Q2445 -688 2445 -557L2445 0ZM3301 20Q3171 20 3090 -53Q3009 -127 3009 -289L3009 -1308L3272 -1308L3272 -315Q3272 -248 3299 -222Q3326 -196 3372 -196Q3402 -196 3432 -202Q3462 -208 3499 -221L3499 -19Q3449 1 3401 10Q3352 20 3301 20ZM2861 -831L2861 -1053L3499 -1053L3499 -831Z";
const WORD_DOT_PATH = "M1769 -1466H2032V-1203H1769Z";

// The lockup stands the mark on the baseline, as tall as the word from its dot to the baseline.
const LOCKUP_MARK_SCALE = -WORD_VIEW_BOX.top / 17;
const LOCKUP_GAP = 20 * LOCKUP_MARK_SCALE * 0.3;
const LOCKUP_WORD_X = 20 * LOCKUP_MARK_SCALE + LOCKUP_GAP;
const LOCKUP_VIEW_BOX = `0 ${WORD_VIEW_BOX.top} ${(LOCKUP_WORD_X + WORD_VIEW_BOX.width).toFixed(0)} ${WORD_VIEW_BOX.height}`;

export type MirtMarkTone = "mono" | "color";

/**
 * The mark's layers. `color` paints the two arches, their brighter overlap and the cursor from
 * the --mirt-mark-* tokens, which follow the theme; `mono` is one currentColor silhouette.
 */
function MarkLayers({ tone }: { readonly tone: MirtMarkTone }) {
  // useId's punctuation is not safe in every url(#...) parser.
  const id = `mirt${useId().replace(/[^\w-]/g, "")}`;
  if (tone === "mono") {
    return (
      <>
        <path d={LETTER_PATH} fill="currentColor" />
        <path d={CURSOR_PATH} fill="currentColor" />
      </>
    );
  }
  const gradient = (name: string, layer: "left" | "right" | "overlap") => (
    <linearGradient
      id={`${id}-${name}`}
      x1="0"
      y1="5"
      x2="0"
      y2="22"
      gradientUnits="userSpaceOnUse"
    >
      <stop offset="0" style={{ stopColor: `var(--mirt-mark-${layer}-top)` }} />
      <stop offset="1" style={{ stopColor: `var(--mirt-mark-${layer}-bottom)` }} />
    </linearGradient>
  );
  return (
    <>
      <defs>
        {gradient("l", "left")}
        {gradient("r", "right")}
        {gradient("o", "overlap")}
      </defs>
      <path d={LETTER_PATH} fill={`url(#${id}-l)`} />
      <path d={RIGHT_PATH} fill={`url(#${id}-r)`} />
      <path d={OVERLAP_PATH} fill={`url(#${id}-o)`} />
      <path d={CURSOR_PATH} style={{ fill: "var(--mirt-mark-cursor)" }} />
    </>
  );
}

/**
 * The Mirt mark: two arches sharing their middle leg, read as one lowercase m, with a brighter
 * third color where they overlap and a typing cursor under the last leg.
 */
export function MirtMark({
  tone = "mono",
  ...props
}: SVGProps<SVGSVGElement> & { readonly tone?: MirtMarkTone }) {
  return (
    <svg {...props} viewBox={MARK_VIEW_BOX} xmlns="http://www.w3.org/2000/svg">
      <MarkLayers tone={tone} />
    </svg>
  );
}

/** The lockup: the mark and the outlined "mirt" word, sized by the parent's font size. */
export function MirtWordmark({
  className,
  tone = "color",
}: {
  readonly className?: string;
  /** mono over artwork, where the colored layers would lose contrast. */
  readonly tone?: MirtMarkTone;
}) {
  return (
    <svg
      role="img"
      aria-label="Mirt"
      viewBox={LOCKUP_VIEW_BOX}
      xmlns="http://www.w3.org/2000/svg"
      style={{ height: "0.78em" }}
      className={cn("inline-block w-auto shrink-0 overflow-visible", className)}
    >
      <g
        transform={`translate(0 ${WORD_VIEW_BOX.top}) scale(${LOCKUP_MARK_SCALE}) translate(-2 -5)`}
      >
        <MarkLayers tone={tone} />
      </g>
      <g transform={`translate(${LOCKUP_WORD_X} 0)`}>
        <path d={WORD_LETTERS_PATH} fill="currentColor" />
        <path
          d={WORD_DOT_PATH}
          style={{ fill: tone === "color" ? "var(--mirt-signal)" : "currentColor" }}
        />
      </g>
    </svg>
  );
}
