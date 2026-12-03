// Vector rebuild of brand/mirt-logo-source.png: black "M" with a vermilion square, on cream.
// Coordinates are in the 1024px space of the source image.

export const MIRT_COLORS = {
  cream: "#F2EEE6",
  ink: "#171813",
  vermilion: "#D2401C",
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

/** Android vector drawable of the silhouette, for the live agent notification. */
export function androidMarkDrawable() {
  const scale = 112 / MARK_BOUNDS.width;
  const tx = 60 - MARK_CENTER.x * scale;
  const ty = 60 - MARK_CENTER.y * scale;
  const clip = `M${MARK_BOUNDS.x},${MARK_BOUNDS.y}H${MARK_BOUNDS.x + MARK_BOUNDS.width}V${MARK_BOUNDS.y + MARK_BOUNDS.height}H${MARK_BOUNDS.x}Z`;
  const shapes = [
    "M205,255H325V768H205Z",
    "M699,255H819V768H699Z",
    "M171,255L340,255L597,512L428,512Z",
    "M852,255L683,255L426,512L595,512Z",
    `M${SQUARE.x},${SQUARE.y}H${SQUARE.x + SQUARE.size}V${SQUARE.y + SQUARE.size}H${SQUARE.x}Z`,
  ];
  return `<!-- The Mirt mark, full bleed, so it renders as large as other apps' status bar icons. Generated by scripts/export-brand-icons.ts. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp"
    android:viewportWidth="120" android:viewportHeight="120">
    <group android:translateX="${tx.toFixed(3)}" android:translateY="${ty.toFixed(3)}" android:scaleX="${scale.toFixed(5)}" android:scaleY="${scale.toFixed(5)}">
        <clip-path android:pathData="${clip}" />
${shapes.map((d) => `        <path android:fillColor="#FFFFFFFF" android:pathData="${d}" />`).join("\n")}
    </group>
</vector>
`;
}
