#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - A one-shot maintenance script; synchronous Node APIs keep it small.
// Re-applies the Mirt text rebrand after merging upstream T3 Code. See docs/FORK.md ("Updating from upstream").
//
// 1. Rewrites product names and reverse-DNS ids in tracked text files (rules below).
// 2. Runs `gt generate` per app. Catalog keys are hashes of the English message, so every reworded
//    message gets a new key and an English seed value.
// 3. Carries each existing translation over to its new key, so the locales keep their translations.
//
// The script is idempotent: a second run changes nothing. Pass `--check` to fail instead of writing.

import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "..");
const check = process.argv.includes("--check");

interface Rule {
  readonly pattern: RegExp;
  readonly replacement: string;
  /** Only files whose repo-relative path matches. */
  readonly only?: RegExp;
}

const MOBILE_PATHS = /^(apps\/mobile\/|infra\/relay\/|scripts\/(mobile|e2e\.config|scenarios\/))/;

// Order matters: specific ids before the generic product-name rules.
const RULES: ReadonlyArray<Rule> = [
  { pattern: /com\.t3tools\.t3code(?=\.(?:dev|preview)\b)/g, replacement: "app.mirt.mobile", only: MOBILE_PATHS },
  { pattern: /com\.t3tools\.t3code\b/g, replacement: "app.mirt.mobile", only: MOBILE_PATHS },
  { pattern: /com\.t3tools\.t3code\b/g, replacement: "app.mirt.desktop" },
  { pattern: /com\.t3tools\.T3Code\b/g, replacement: "app.mirt.Mirt" },
  { pattern: /com\.t3tools\.(?=SnapShot|KdeCapture)/g, replacement: "app.mirt." },
  { pattern: /\bT3Code(Dev|Nightly|Beta)?(?=\.(?:app|AppImage|xcworkspace)\b)/g, replacement: "Mirt$1" },
  { pattern: /\bT3-Code\b/g, replacement: "Mirt" },
  { pattern: /\bT3 Code\b/g, replacement: "Mirt" },
  { pattern: /\bT3 Connect\b/g, replacement: "Mirt Connect" },
  { pattern: /\bT3 (thread|threads|home|session|sessions|team|server|Desktop|Account)\b/g, replacement: "Mirt $1" },
  { pattern: /\bT3 CODE\b/g, replacement: "MIRT" },
  // Bare "T3" is the product in prose and comments. "T3 Chat" and the T3-published forks are other
  // products, and the device-stream generator derives native class names from it.
  {
    pattern: /\bT3\b(?! Chat| Tools| Screens| Pierre)/g,
    replacement: "Mirt",
    only: /^(?!apps\/mobile\/scripts\/generate-device-stream\.mts$)/,
  },
  { pattern: /\bt3code:\/\//g, replacement: "mirt://" },
  { pattern: /\bt3code-dev:\/\//g, replacement: "mirt-dev://" },
  { pattern: /\bt3-thread:\/\//g, replacement: "mirt-thread://" },
];

const INCLUDED =
  /^(apps|packages|scripts|docs|infra|evals|native|packaging|skills|oxlint-plugin-t3code|\.devcontainer|\.cursor)\/|^\.env\.example$|^t3\.json$/;
const EXCLUDED = [
  /^docs\/FORK\.md$/,
  /^scripts\/rebrand\.ts$/,
  /^patches\//,
  /^third-party-licenses\//,
  /pnpm-lock\.yaml$/,
  /\.(png|webp|ico|icns|jpe?g|gif|mp4|webm|woff2?|ttf|otf|tgz|node|a|so|dylib|jar|aar)$/,
];

export function rebrandText(text: string, relativePath = "") {
  let result = text;
  for (const rule of RULES) {
    if (rule.only && !rule.only.test(relativePath)) continue;
    result = result.replace(rule.pattern, rule.replacement);
  }
  return result;
}

// Translators often wrote a bare "T3" (for example "T3-Home") where the English said "T3 home".
const rebrandTranslation = (text: string) => rebrandText(text).replace(/\bT3\b(?! Chat)/g, "Mirt");

const mapStrings = (value: unknown, map: (text: string) => string): unknown =>
  typeof value === "string"
    ? map(value)
    : Array.isArray(value)
      ? value.map((entry) => mapStrings(entry, map))
      : value;

function trackedFiles() {
  return NodeChildProcess.execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter((file) => file && INCLUDED.test(file) && !EXCLUDED.some((pattern) => pattern.test(file)));
}

const CATALOG_APPS = ["apps/web", "apps/mobile", "apps/desktop"] as const;
const catalogDirectory = (app: string) => NodePath.join(root, app, "src/i18n/translations");
type Catalog = Record<string, unknown>;

function readCatalogs(app: string) {
  const directory = catalogDirectory(app);
  const catalogs = new Map<string, Catalog>();
  for (const name of NodeFS.readdirSync(directory)) {
    if (name.endsWith(".json")) {
      catalogs.set(name, JSON.parse(NodeFS.readFileSync(NodePath.join(directory, name), "utf8")) as Catalog);
    }
  }
  return catalogs;
}

function rewriteSources() {
  const changed: Array<string> = [];
  for (const file of trackedFiles()) {
    const absolute = NodePath.join(root, file);
    if (!NodeFS.existsSync(absolute)) continue;
    const text = NodeFS.readFileSync(absolute, "utf8");
    if (text.includes("\0")) continue;
    const next = rebrandText(text, file);
    if (next !== text) {
      changed.push(file);
      if (!check) NodeFS.writeFileSync(absolute, next);
    }
  }
  return changed;
}

function regenerateCatalog(app: string) {
  const result = NodeChildProcess.spawnSync(process.execPath, ["node_modules/gt/bin/main.js", "generate"], {
    cwd: NodePath.join(root, app),
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`gt generate failed in ${app}\n${result.stdout}${result.stderr}`);
}

function carryTranslations(app: string, before: Map<string, Catalog>) {
  const oldEnglish = before.get("en.json");
  if (!oldEnglish) return 0;
  const after = readCatalogs(app);
  const newEnglish = after.get("en.json")!;
  const orphans = Object.keys(oldEnglish).filter((key) => !(key in newEnglish));
  const orphansByText = new Map<string, Array<string>>();
  for (const key of orphans) {
    const text = JSON.stringify(mapStrings(oldEnglish[key], rebrandText));
    orphansByText.set(text, [...(orphansByText.get(text) ?? []), key]);
  }
  let carried = 0;
  for (const [name, catalog] of after) {
    if (name === "en.json") continue;
    const previous = before.get(name) ?? {};
    const used = new Set<string>();
    let touched = false;
    for (const key of Object.keys(newEnglish)) {
      if (key in previous) continue;
      const candidates = orphansByText.get(JSON.stringify(newEnglish[key])) ?? [];
      const source = candidates.find((candidate) => candidate in previous && !used.has(candidate));
      if (source === undefined) continue;
      used.add(source);
      catalog[key] = mapStrings(previous[source], rebrandTranslation);
      touched = true;
      carried += 1;
    }
    for (const key of Object.keys(catalog)) {
      const value = mapStrings(catalog[key], rebrandTranslation);
      if (JSON.stringify(value) !== JSON.stringify(catalog[key])) {
        catalog[key] = value;
        touched = true;
      }
    }
    if (touched) {
      NodeFS.writeFileSync(NodePath.join(catalogDirectory(app), name), `${JSON.stringify(catalog, null, 2)}\n`);
    }
  }
  return carried;
}

const before = new Map(CATALOG_APPS.map((app) => [app, readCatalogs(app)]));
const changed = rewriteSources();
console.log(`${check ? "Would rewrite" : "Rewrote"} ${changed.length} files.`);
if (check) {
  for (const file of changed) console.log(`  ${file}`);
  process.exitCode = changed.length > 0 ? 1 : 0;
} else {
  for (const app of CATALOG_APPS) {
    regenerateCatalog(app);
    console.log(`${app}: carried ${carryTranslations(app, before.get(app)!)} translations to new keys.`);
  }
}
