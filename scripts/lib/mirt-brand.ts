// The Mirt mark: two arches that share their middle leg, so they read as one lowercase m. Where
// the arches overlap a third, brighter color appears, and the last leg ends in a typing cursor.
// Drawn on a 24-unit grid as filled outlines (no strokes, no blend modes), so every rasterizer and
// the Android vector drawable agree. The paths are mirrored in apps/web/src/components/MirtWordmark.tsx.

export const MIRT_COLORS = {
  cream: "#F2EEE6",
  ink: "#171813",
  carbon: "#151513",
  red: "#D42418",
} as const;

/** The left arch, minus the shared leg. */
export const MARK_LEFT_PATH = "M2 22V11A6 6 0 0 1 12 6.528A6 6 0 0 0 10 11A2 2 0 0 0 6 11V22Z";
/** The shared middle leg and the lens where both arches cross. */
export const MARK_OVERLAP_PATH = "M10 22V11A6 6 0 0 1 12 6.528A6 6 0 0 1 14 11V22Z";
/** The right arch, minus the shared leg, its last leg cut short for the cursor. */
export const MARK_RIGHT_PATH =
  "M14 11A6 6 0 0 0 12 6.528A6 6 0 0 1 22 11V15.5H18V11A2 2 0 0 0 14 11Z";
/** The cursor block under the last leg. */
export const MARK_CURSOR_PATH = "M18 17H22V22H18Z";
/** Both arches as one outline: the single-color silhouette, and the base under the layers. */
export const MARK_LETTER_PATH =
  "M2 22V11A6 6 0 0 1 14 11V22H10V11A2 2 0 0 0 6 11V22ZM10 11A6 6 0 0 1 22 11V15.5H18V11A2 2 0 0 0 14 11Z";

const MARK_BOUNDS = { x: 2, y: 5, width: 20, height: 17 } as const;
const MARK_CENTER = {
  x: MARK_BOUNDS.x + MARK_BOUNDS.width / 2,
  y: MARK_BOUNDS.y + MARK_BOUNDS.height / 2,
} as const;

/** A solid color, or a vertical gradient from top to bottom. */
export type MarkFill = string | readonly [top: string, bottom: string];

export interface MarkPalette {
  readonly left: MarkFill;
  readonly right: MarkFill;
  /** The third color: brighter than either arch on dark grounds, deeper on paper. */
  readonly overlap: MarkFill;
  readonly cursor: string;
}

// Hand-tuned, not interpolated: the red slides toward a warm pink as it lightens, and the
// overlap glows rather than averaging the two arches.
export const MARK_PALETTES = {
  /** On carbon: the luminous mark. */
  carbon: {
    left: ["#D42418", "#E1323F"],
    right: ["#FF5A3D", "#FF7896"],
    overlap: ["#FFC2AE", "#FFF0E8"],
    cursor: MIRT_COLORS.cream,
  },
  /** On paper: the overlap prints deeper, like two inks laid on top of each other. */
  paper: {
    left: ["#D42418", "#DA2A3A"],
    right: ["#F0482F", "#F36581"],
    overlap: ["#8E0F0B", "#A0122B"],
    cursor: MIRT_COLORS.ink,
  },
  /** On signal red. */
  signal: {
    left: ["#FFD9CD", "#FFE6EA"],
    right: ["#FF9C86", "#FFB3C2"],
    overlap: ["#FFFFFF", "#FFFFFF"],
    cursor: MIRT_COLORS.ink,
  },
} as const satisfies Record<string, MarkPalette>;

export const monoPalette = (color: string): MarkPalette => ({
  left: color,
  right: color,
  overlap: color,
  cursor: color,
});

function fillDefs(fill: MarkFill, id: string) {
  if (typeof fill === "string") return { def: "", paint: fill };
  return {
    def: `<linearGradient id="${id}" x1="0" y1="5" x2="0" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${fill[0]}"/><stop offset="1" stop-color="${fill[1]}"/></linearGradient>`,
    paint: `url(#${id})`,
  };
}

/**
 * The mark's layers in its own 24-unit coordinates, gradients included. `idPrefix` keeps gradient
 * ids unique when one document holds several marks.
 */
export function markLayers(palette: MarkPalette, idPrefix = "mirt") {
  const left = fillDefs(palette.left, `${idPrefix}-left`);
  const right = fillDefs(palette.right, `${idPrefix}-right`);
  const overlap = fillDefs(palette.overlap, `${idPrefix}-overlap`);
  const defs = left.def + right.def + overlap.def;
  // The silhouette goes down first in the left color, so the seams between layers never show
  // the ground through their antialiased edges. A one-color palette needs nothing else.
  const layered =
    palette.left !== palette.right || palette.left !== palette.overlap
      ? `
<path d="${MARK_RIGHT_PATH}" fill="${right.paint}"/>
<path d="${MARK_OVERLAP_PATH}" fill="${overlap.paint}"/>`
      : "";
  return `${defs ? `<defs>${defs}</defs>` : ""}
<path d="${MARK_LETTER_PATH}" fill="${left.paint}"/>${layered}
<path d="${MARK_CURSOR_PATH}" fill="${palette.cursor}"/>`;
}

/** The mark, centered on (512, 512) of a 1024 canvas and `widthFraction` of its width. */
export function markGroup(palette: MarkPalette, widthFraction: number, idPrefix?: string) {
  const scale = (widthFraction * 1024) / MARK_BOUNDS.width;
  const tx = 512 - MARK_CENTER.x * scale;
  const ty = 512 - MARK_CENTER.y * scale;
  return `<g transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${scale.toFixed(5)})">
${markLayers(palette, idPrefix)}
</g>`;
}

// The wordmark: "mirt" outlined from Google Sans Flex (SIL OFL 1.1) at wght 600, opsz 144, ROND 0,
// with the i's dot squared off into the mark's cursor and the letters respaced by hand.
// Regenerate with scripts/outline-wordmark.py. Units are font units; the baseline is y=0.
/** min-x, min-y, width, height of the outlined word. */
export const WORDMARK_VIEW_BOX = "0 -1466 3499 1486";
export const WORDMARK_LETTERS_PATH =
  "M0 0L0 -1053L257 -1053L257 -865L230 -899L257 -899Q305 -978 389 -1026Q473 -1073 587 -1073Q699 -1073 788 -1014Q877 -956 904 -867Q968 -970 1058 -1022Q1148 -1073 1259 -1073Q1424 -1073 1521 -970Q1619 -866 1619 -699L1619 0L1355 0L1355 -617Q1355 -722 1307 -781Q1259 -840 1172 -840Q1081 -840 1011 -771Q941 -703 941 -589L941 0L678 0L678 -616Q678 -718 630 -779Q582 -840 492 -840Q400 -840 332 -771Q263 -702 263 -590L263 0ZM1769 0L1769 -1053L2032 -1053L2032 0ZM2182 0L2182 -1053L2426 -1053L2426 -869L2409 -889L2426 -889Q2480 -985 2552 -1029Q2625 -1073 2700 -1073Q2719 -1073 2741 -1070Q2763 -1067 2797 -1059L2797 -819Q2764 -827 2737 -831Q2710 -834 2690 -834Q2592 -834 2519 -761Q2445 -688 2445 -557L2445 0ZM3301 20Q3171 20 3090 -53Q3009 -127 3009 -289L3009 -1308L3272 -1308L3272 -315Q3272 -248 3299 -222Q3326 -196 3372 -196Q3402 -196 3432 -202Q3462 -208 3499 -221L3499 -19Q3449 1 3401 10Q3352 20 3301 20ZM2861 -831L2861 -1053L3499 -1053L3499 -831Z";
export const WORDMARK_DOT_PATH = "M1769 -1466H2032V-1203H1769Z";

/** The lockup: the mark, then the word, both standing on the baseline. */
export function lockupSvg(options: {
  readonly palette: MarkPalette;
  readonly letters: string;
  readonly dot: string;
  readonly height: number;
  readonly idPrefix?: string;
}) {
  const [, wordTop, wordWidth, wordHeight] = WORDMARK_VIEW_BOX.split(" ").map(Number) as [
    number,
    number,
    number,
    number,
  ];
  // The mark spans from the top of the cursor dot to the baseline.
  const markScale = -wordTop / MARK_BOUNDS.height;
  const markWidth = MARK_BOUNDS.width * markScale;
  const gap = markWidth * 0.3;
  const width = markWidth + gap + wordWidth;
  const scale = options.height / wordHeight;
  return {
    width: width * scale,
    svg: `<g transform="scale(${scale.toFixed(5)}) translate(0 ${-wordTop})">
<g transform="translate(0 ${wordTop}) scale(${markScale.toFixed(4)}) translate(${-MARK_BOUNDS.x} ${-MARK_BOUNDS.y})">${markLayers(options.palette, options.idPrefix)}</g>
<g transform="translate(${(markWidth + gap).toFixed(1)} 0)"><path d="${WORDMARK_LETTERS_PATH}" fill="${options.letters}"/><path d="${WORDMARK_DOT_PATH}" fill="${options.dot}"/></g>
</g>`,
  };
}

/** A tile ground: a flat color, or carbon lit from below by a soft red glow. */
export type TileGround = "carbon-glow" | string;

function groundSvg(ground: TileGround, radius: number) {
  if (ground !== "carbon-glow") {
    return `<rect width="1024" height="1024" rx="${radius}" fill="${ground}"/>`;
  }
  return `<defs><radialGradient id="mirt-glow" cx="512" cy="1160" r="820" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#D42418" stop-opacity="0.62"/><stop offset="0.45" stop-color="#9E1450" stop-opacity="0.22"/><stop offset="1" stop-color="#151513" stop-opacity="0"/></radialGradient></defs>
<rect width="1024" height="1024" rx="${radius}" fill="${MIRT_COLORS.carbon}"/>
<rect width="1024" height="1024" rx="${radius}" fill="url(#mirt-glow)"/>`;
}

export interface TileOptions {
  readonly background: TileGround;
  readonly palette: MarkPalette;
  readonly widthFraction: number;
  /** Corner radius as a fraction of the canvas. 0 is a full-bleed square. */
  readonly radiusFraction?: number;
}

/** A 1024-unit square tile. Rendered at any pixel size by setting the svg width/height. */
export function tileSvg(size: number, options: TileOptions) {
  const radius = (options.radiusFraction ?? 0) * 1024;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
${groundSvg(options.background, radius)}
${markGroup(options.palette, options.widthFraction)}
</svg>`;
}

/** Classic macOS icon: an 824px rounded body inset 100px, with a soft shadow in the margin. */
export function macTileSvg(options: Omit<TileOptions, "radiusFraction">) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter><clipPath id="body"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath></defs>
<rect x="100" y="112" width="824" height="824" rx="185" fill="#000" opacity="0.3" filter="url(#shadow)"/>
<g clip-path="url(#body)"><g transform="translate(100 100) scale(0.80469)">${groundSvg(options.background, 0)}
${markGroup(options.palette, options.widthFraction)}</g></g>
</svg>`;
}

/** Single-color silhouette for alpha-only uses (Android monochrome and notification icons). */
export function silhouetteSvg(size: number, widthFraction: number, color = "#FFFFFF") {
  const group = markGroup(monoPalette(color), widthFraction);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${group}</svg>`;
}

/** Transparent-background mark for adaptive icon foregrounds. */
export function transparentMarkSvg(size: number, widthFraction: number, palette: MarkPalette) {
  const group = markGroup(palette, widthFraction);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${group}</svg>`;
}

/** Standalone logo for use as an SVG asset: the luminous mark on carbon. */
export function logoSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="Mirt">
${groundSvg("carbon-glow", 0)}
${markGroup(MARK_PALETTES.carbon, 0.6)}
</svg>
`;
}

/** Android vector drawable of the silhouette, for the live agent notification. */
export function androidMarkDrawable() {
  const scale = 112 / MARK_BOUNDS.width;
  const tx = 60 - MARK_CENTER.x * scale;
  const ty = 60 - MARK_CENTER.y * scale;
  return `<!-- The Mirt mark, full bleed, so it renders as large as other apps' status bar icons. Generated by scripts/export-brand-icons.ts. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp"
    android:viewportWidth="120" android:viewportHeight="120">
    <group android:translateX="${tx.toFixed(3)}" android:translateY="${ty.toFixed(3)}" android:scaleX="${scale.toFixed(5)}" android:scaleY="${scale.toFixed(5)}">
        <path android:fillColor="#FFFFFFFF" android:pathData="${MARK_LETTER_PATH}" />
        <path android:fillColor="#FFFFFFFF" android:pathData="${MARK_CURSOR_PATH}" />
    </group>
</vector>
`;
}

/** Scalable favicon: the rounded tile with the mark, no fixed pixel size. */
export function faviconSvg(background: TileGround, palette: MarkPalette) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
${groundSvg(background, 205)}
${markGroup(palette, 0.72)}
</svg>
`;
}
