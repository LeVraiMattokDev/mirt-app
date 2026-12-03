#!/usr/bin/env node

// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - plain Node script that renders images with sharp.
// Renders every tracked Mirt icon from the vector mark in lib/mirt-brand.ts.
// `--check` verifies the tracked files still match without writing anything.

import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import sharp from "sharp";

import { BRAND_ASSET_PATHS, DEVELOPMENT_PUBLIC_ICON_OVERRIDES } from "./lib/brand-assets.ts";
import { encodePngIco, WINDOWS_ICON_SIZES } from "./lib/icon-export.ts";
import {
  faviconSvg,
  lockupSvg,
  logoSvg,
  MARK_CURSOR_PATH,
  MARK_LETTER_PATH,
  MARK_PALETTES,
  androidMarkDrawable,
  macTileSvg,
  MIRT_COLORS,
  silhouetteSvg,
  tileSvg,
  transparentMarkSvg,
  type MarkPalette,
  type TileGround,
} from "./lib/mirt-brand.ts";

const repoRoot = NodePath.resolve(NodeURL.fileURLToPath(new URL("..", import.meta.url)));
const FAVICON_ICO_SIZES = [16, 32, 48] as const;

interface Variant {
  readonly name: "development" | "nightly" | "production";
  readonly background: TileGround;
  readonly palette: MarkPalette;
}

// Each channel has its own ground so builds are told apart at a glance.
const VARIANTS: ReadonlyArray<Variant> = [
  { name: "production", background: "carbon-glow", palette: MARK_PALETTES.carbon },
  { name: "nightly", background: MIRT_COLORS.red, palette: MARK_PALETTES.signal },
  { name: "development", background: MIRT_COLORS.cream, palette: MARK_PALETTES.paper },
];

const png = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer();

const tile = (variant: Variant, size: number, widthFraction: number, radiusFraction = 0) =>
  tileSvg(size, {
    background: variant.background,
    palette: variant.palette,
    widthFraction,
    radiusFraction,
  });

async function favicon(variant: Variant, size: number) {
  return png(tile(variant, size, 0.72, 0.2));
}

async function icoFrom(sizes: ReadonlyArray<number>, render: (size: number) => Promise<Buffer>) {
  const images = await Promise.all(
    sizes.map(async (size) => ({ size, contents: await render(size) })),
  );
  return encodePngIco(images);
}

interface VariantPaths {
  readonly ios: string;
  readonly mac: string;
  readonly linux: string;
  readonly windowsIco: string;
  readonly faviconIco: string;
  readonly faviconSvg: string;
  readonly favicon16: string;
  readonly favicon32: string;
  readonly appleTouch: string;
  readonly icon192: string;
  readonly icon512: string;
}

const PATHS: Record<Variant["name"], VariantPaths> = {
  production: {
    ios: BRAND_ASSET_PATHS.productionIosIconPng,
    mac: BRAND_ASSET_PATHS.productionMacIconPng,
    linux: BRAND_ASSET_PATHS.productionLinuxIconPng,
    windowsIco: BRAND_ASSET_PATHS.productionWindowsIconIco,
    faviconIco: BRAND_ASSET_PATHS.productionWebFaviconIco,
    faviconSvg: BRAND_ASSET_PATHS.productionWebFaviconSvg,
    favicon16: BRAND_ASSET_PATHS.productionWebFavicon16Png,
    favicon32: BRAND_ASSET_PATHS.productionWebFavicon32Png,
    appleTouch: BRAND_ASSET_PATHS.productionWebAppleTouchIconPng,
    icon192: BRAND_ASSET_PATHS.productionWebIcon192Png,
    icon512: BRAND_ASSET_PATHS.productionWebIcon512Png,
  },
  nightly: {
    ios: BRAND_ASSET_PATHS.nightlyIosIconPng,
    mac: BRAND_ASSET_PATHS.nightlyMacIconPng,
    linux: BRAND_ASSET_PATHS.nightlyLinuxIconPng,
    windowsIco: BRAND_ASSET_PATHS.nightlyWindowsIconIco,
    faviconIco: BRAND_ASSET_PATHS.nightlyWebFaviconIco,
    faviconSvg: BRAND_ASSET_PATHS.nightlyWebFaviconSvg,
    favicon16: BRAND_ASSET_PATHS.nightlyWebFavicon16Png,
    favicon32: BRAND_ASSET_PATHS.nightlyWebFavicon32Png,
    appleTouch: BRAND_ASSET_PATHS.nightlyWebAppleTouchIconPng,
    icon192: BRAND_ASSET_PATHS.nightlyWebIcon192Png,
    icon512: BRAND_ASSET_PATHS.nightlyWebIcon512Png,
  },
  development: {
    ios: BRAND_ASSET_PATHS.developmentIosIconPng,
    mac: BRAND_ASSET_PATHS.developmentDesktopIconPng,
    linux: BRAND_ASSET_PATHS.developmentUniversalIconPng,
    windowsIco: BRAND_ASSET_PATHS.developmentWindowsIconIco,
    faviconIco: BRAND_ASSET_PATHS.developmentWebFaviconIco,
    faviconSvg: BRAND_ASSET_PATHS.developmentWebFaviconSvg,
    favicon16: BRAND_ASSET_PATHS.developmentWebFavicon16Png,
    favicon32: BRAND_ASSET_PATHS.developmentWebFavicon32Png,
    appleTouch: BRAND_ASSET_PATHS.developmentWebAppleTouchIconPng,
    icon192: BRAND_ASSET_PATHS.developmentWebIcon192Png,
    icon512: BRAND_ASSET_PATHS.developmentWebIcon512Png,
  },
};

type Outputs = Map<string, Buffer>;

async function renderVariant(variant: Variant, outputs: Outputs) {
  const paths = PATHS[variant.name];
  outputs.set(paths.ios, await png(tile(variant, 1024, 0.6)));
  outputs.set(
    paths.mac,
    await png(
      macTileSvg({ background: variant.background, palette: variant.palette, widthFraction: 0.6 }),
    ),
  );
  outputs.set(paths.linux, await png(tile(variant, 1024, 0.6, 0.225)));
  outputs.set(paths.faviconSvg, Buffer.from(faviconSvg(variant.background, variant.palette)));
  outputs.set(paths.favicon16, await favicon(variant, 16));
  outputs.set(paths.favicon32, await favicon(variant, 32));
  outputs.set(paths.faviconIco, await icoFrom(FAVICON_ICO_SIZES, (size) => favicon(variant, size)));
  outputs.set(paths.appleTouch, await png(tile(variant, 180, 0.6)));
  outputs.set(paths.icon192, await png(tile(variant, 192, 0.6, 0.2)));
  outputs.set(paths.icon512, await png(tile(variant, 512, 0.6, 0.2)));
  outputs.set(
    paths.windowsIco,
    await icoFrom(WINDOWS_ICON_SIZES, (size) => png(tile(variant, size, 0.66, 0.2))),
  );
}

const ANDROID_DIRECTORY = "apps/mobile/assets";
const ADAPTIVE_CANVAS = 432;
const SPLASH_CANVAS = 1152;

async function renderAndroid(outputs: Outputs) {
  const cream = { r: 0xf2, g: 0xee, b: 0xe6, alpha: 1 };
  const solid = (size: number) =>
    sharp({ create: { width: size, height: size, channels: 4, background: cream } })
      .png()
      .toBuffer();
  outputs.set(
    `${ANDROID_DIRECTORY}/android-icon-foreground.png`,
    await png(transparentMarkSvg(ADAPTIVE_CANVAS, 0.48, MARK_PALETTES.paper)),
  );
  outputs.set(
    `${ANDROID_DIRECTORY}/android-icon-mark.png`,
    await png(silhouetteSvg(ADAPTIVE_CANVAS, 0.48)),
  );
  outputs.set(
    `${ANDROID_DIRECTORY}/android-notification-icon.png`,
    await png(silhouetteSvg(96, 0.8)),
  );
  for (const name of ["dev", "nightly"] as const) {
    outputs.set(
      `${ANDROID_DIRECTORY}/android-icon-background-${name}.png`,
      await solid(ADAPTIVE_CANVAS),
    );
  }
  const splash = await png(
    tileSvg(SPLASH_CANVAS, {
      background: MIRT_COLORS.cream,
      palette: MARK_PALETTES.paper,
      widthFraction: 0.34,
    }),
  );
  for (const name of ["dev", "nightly", "prod"] as const) {
    outputs.set(`${ANDROID_DIRECTORY}/android-splash-icon-${name}.png`, splash);
  }
}

function widgetMarkSvg() {
  return `<svg width="120" height="102" viewBox="2 5 20 17" fill="none" xmlns="http://www.w3.org/2000/svg">
<path fill="#000" d="${MARK_LETTER_PATH}"/>
<path fill="#000" d="${MARK_CURSOR_PATH}"/>
</svg>
`;
}

/** The social card: the lockup on carbon, lit from below like the app icon. */
function socialCardSvg() {
  const lockup = lockupSvg({
    palette: MARK_PALETTES.carbon,
    letters: MIRT_COLORS.cream,
    dot: MIRT_COLORS.red,
    height: 260,
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1260" viewBox="0 0 2400 1260">
<defs><radialGradient id="glow" cx="1200" cy="1560" r="1300" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#D42418" stop-opacity="0.6"/><stop offset="0.5" stop-color="#9E1450" stop-opacity="0.2"/><stop offset="1" stop-color="#151513" stop-opacity="0"/></radialGradient></defs>
<rect width="2400" height="1260" fill="${MIRT_COLORS.carbon}"/><rect width="2400" height="1260" fill="url(#glow)"/>
<g transform="translate(${((2400 - lockup.width) / 2).toFixed(1)} 500)">${lockup.svg}</g>
</svg>`;
}

async function renderSites(outputs: Outputs) {
  const production = VARIANTS[0]!;
  outputs.set("assets/prod/logo.svg", Buffer.from(logoSvg()));
  outputs.set("apps/mobile/assets/widget/MirtMark.svg", Buffer.from(widgetMarkSvg()));
  outputs.set(
    "apps/mobile/modules/t3-agent-notifications/android/src/main/res/drawable/agent_activity_mark.xml",
    Buffer.from(androidMarkDrawable()),
  );
  outputs.set("apps/marketing/public/apple-touch-icon.png", await png(tile(production, 180, 0.6)));
  outputs.set(
    "apps/marketing/public/favicon.svg",
    Buffer.from(faviconSvg(production.background, production.palette)),
  );
  outputs.set("apps/marketing/public/favicon-16x16.png", await favicon(production, 16));
  outputs.set("apps/marketing/public/favicon-32x32.png", await favicon(production, 32));
  outputs.set(
    "apps/marketing/public/favicon.ico",
    await icoFrom(FAVICON_ICO_SIZES, (size) => favicon(production, size)),
  );
  const card = await sharp(Buffer.from(socialCardSvg())).webp({ lossless: true }).toBuffer();
  outputs.set("apps/marketing/src/assets/social-card.webp", card);
}

async function renderAll() {
  const outputs: Outputs = new Map();
  for (const variant of VARIANTS) {
    await renderVariant(variant, outputs);
  }
  await renderAndroid(outputs);
  await renderSites(outputs);
  for (const override of DEVELOPMENT_PUBLIC_ICON_OVERRIDES) {
    outputs.set(override.targetRelativePath, outputs.get(override.sourceRelativePath)!);
  }
  return outputs;
}

function icoFrames(contents: Buffer) {
  const count = contents.readUInt16LE(4);
  return Array.from({ length: count }, (_, index) => {
    const entry = 6 + index * 16;
    const size = contents.readUInt32LE(entry + 8);
    const offset = contents.readUInt32LE(entry + 12);
    return contents.subarray(offset, offset + size);
  });
}

async function pixels(contents: Buffer) {
  const { data, info } = await sharp(contents)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function samePixels(left: Buffer, right: Buffer) {
  const [a, b] = await Promise.all([pixels(left), pixels(right)]);
  return a.width === b.width && a.height === b.height && a.data.equals(b.data);
}

async function matchesTracked(relativePath: string, expected: Buffer) {
  const absolutePath = NodePath.join(repoRoot, relativePath);
  if (!NodeFS.existsSync(absolutePath)) return false;
  const actual = NodeFS.readFileSync(absolutePath);
  if (relativePath.endsWith(".svg") || relativePath.endsWith(".xml"))
    return actual.equals(expected);
  if (relativePath.endsWith(".ico")) {
    const left = icoFrames(actual);
    const right = icoFrames(expected);
    if (left.length !== right.length) return false;
    const results = await Promise.all(left.map((frame, index) => samePixels(frame, right[index]!)));
    return results.every(Boolean);
  }
  return samePixels(actual, expected);
}

const check = process.argv.includes("--check");
const outputs = await renderAll();

if (check) {
  const stale: Array<string> = [];
  for (const [relativePath, contents] of outputs) {
    if (!(await matchesTracked(relativePath, contents))) stale.push(relativePath);
  }
  if (stale.length > 0) {
    console.error(
      `Brand icons are out of date. Run \`vp run icons:export\`.\n${stale.map((p) => `  ${p}`).join("\n")}`,
    );
    process.exit(1);
  }
  console.log(`Checked ${outputs.size} brand icon files.`);
} else {
  for (const [relativePath, contents] of outputs) {
    const absolutePath = NodePath.join(repoRoot, relativePath);
    NodeFS.mkdirSync(NodePath.dirname(absolutePath), { recursive: true });
    NodeFS.writeFileSync(absolutePath, contents);
  }
  console.log(`Wrote ${outputs.size} brand icon files.`);
}
