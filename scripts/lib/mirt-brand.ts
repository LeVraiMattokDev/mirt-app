// Vector rebuild of brand/mirt-logo-source.png: black "M" with a vermilion square, on cream.
// Coordinates are in the 1024px space of the source image.

export const MIRT_COLORS = {
  cream: "#F2EEE6",
  ink: "#171813",
  vermilion: "#DA4622",
} as const;

const MARK_BOUNDS = { x: 205, y: 255, width: 614, height: 513 } as const;
const MARK_CENTER = {
  x: MARK_BOUNDS.x + MARK_BOUNDS.width / 2,
  y: MARK_BOUNDS.y + MARK_BOUNDS.height / 2,
} as const;
const SQUARE = { x: 427, y: 427, size: 170 } as const;

export interface MarkPalette {
  readonly letter: string;
  readonly square: string;
}

/** The M and the square, centered on (512, 512) when `widthFraction` is applied to a 1024 canvas. */
export function markGroup(palette: MarkPalette, widthFraction: number, clipId = "mirt-mark-clip") {
  const scale = (widthFraction * 1024) / MARK_BOUNDS.width;
  const tx = 512 - MARK_CENTER.x * scale;
  const ty = 512 - MARK_CENTER.y * scale;
  return `<g transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${scale.toFixed(5)})">
<defs><clipPath id="${clipId}"><rect x="${MARK_BOUNDS.x}" y="${MARK_BOUNDS.y}" width="${MARK_BOUNDS.width}" height="${MARK_BOUNDS.height}"/></clipPath></defs>
<g clip-path="url(#${clipId})" fill="${palette.letter}"><rect x="205" y="255" width="120" height="513"/><rect x="699" y="255" width="120" height="513"/><polygon points="171,255 340,255 597,512 428,512"/><polygon points="852,255 683,255 426,512 595,512"/></g>
<rect x="${SQUARE.x}" y="${SQUARE.y}" width="${SQUARE.size}" height="${SQUARE.size}" fill="${palette.square}"/>
</g>`;
}

export interface TileOptions {
  readonly background: string;
  readonly palette: MarkPalette;
  readonly widthFraction: number;
  /** Corner radius as a fraction of the canvas. 0 is a full-bleed square. */
  readonly radiusFraction?: number;
}

/** A 1024-unit square tile. Rendered at any pixel size by setting the svg width/height. */
export function tileSvg(size: number, options: TileOptions) {
  const radius = (options.radiusFraction ?? 0) * 1024;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
<rect width="1024" height="1024" rx="${radius}" fill="${options.background}"/>
${markGroup(options.palette, options.widthFraction)}
</svg>`;
}

/** Classic macOS icon: an 824px rounded body inset 100px, with a soft shadow in the margin. */
export function macTileSvg(options: Omit<TileOptions, "radiusFraction">) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter><clipPath id="body"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath></defs>
<rect x="100" y="112" width="824" height="824" rx="185" fill="#000" opacity="0.3" filter="url(#shadow)"/>
<g clip-path="url(#body)"><rect x="100" y="100" width="824" height="824" fill="${options.background}"/>
<g transform="translate(100 100) scale(0.80469)">${markGroup(options.palette, options.widthFraction, "mirt-mac-mark-clip")}</g></g>
</svg>`;
}

/** Single-color silhouette for alpha-only uses (Android monochrome and notification icons). */
export function silhouetteSvg(size: number, widthFraction: number, color = "#FFFFFF") {
  const group = markGroup({ letter: color, square: color }, widthFraction, "mirt-silhouette-clip");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${group}</svg>`;
}

/** Transparent-background mark for adaptive icon foregrounds. */
export function transparentMarkSvg(size: number, widthFraction: number) {
  const group = markGroup(
    { letter: MIRT_COLORS.ink, square: MIRT_COLORS.vermilion },
    widthFraction,
    "mirt-foreground-clip",
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${group}</svg>`;
}

/** Standalone, tightly cropped logo for use as an SVG asset. */
export function logoSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="Mirt">
<rect width="1024" height="1024" fill="${MIRT_COLORS.cream}"/>
${markGroup({ letter: MIRT_COLORS.ink, square: MIRT_COLORS.vermilion }, 0.6)}
</svg>
`;
}
