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
  /** Skip files whose repo-relative path matches. */
  readonly except?: RegExp;
}

const MOBILE_PATHS =
  /^(apps\/mobile\/|apps\/web\/public\/\.well-known\/|infra\/relay\/|scripts\/(mobile|e2e\.config|scenarios\/))/;

const TEST_FILES = /\.(test|testkit|browser\.test)\.(ts|tsx|mts|cjs|py)$/;

const REPOSITORY_URL = "https://github.com/LeVraiMattokDev/mirt-app";
const REPOSITORY_RAW_URL = "https://raw.githubusercontent.com/LeVraiMattokDev/mirt-app/main";

// Provenance links to upstream issues and PRs (evals), upstream's model manifest and forks of
// third-party libraries stay as they are.
const KEEP_UPSTREAM_REFERENCES =
  /^(evals\/|packaging\/|patches\/|apps\/(mobile|web)\/deps\/|apps\/server\/src\/provider\/ModelManifest\.ts$|scripts\/lib\/linux-arm64-sea\.ts$)/;

const KEEP_UPSTREAM_REFERENCES_AND_TESTS = new RegExp(
  `${KEEP_UPSTREAM_REFERENCES.source}|${TEST_FILES.source}`,
);

const INSTALL_IDENTITY_PATHS =
  /^(apps\/desktop\/(scripts\/electron-launcher\.mjs|src\/(electron\/ElectronProtocol|app\/DesktopUserData|compileCache|snapShot\/(GnomeCaptureSetup|HyprlandSnapShot|KdeSnapShot))\.ts)|apps\/server\/src\/(cliCompileCache|serviceLauncher|cloud\/bootService)\.ts|packages\/shared\/src\/(codexAuthHandoff|promptLinks|managedPolicyFile)\.ts|apps\/mobile\/src\/features\/agent-awareness\/androidNotifications\.ts|scripts\/build-desktop-artifact\.ts)$/;

const CLI_SUBCOMMANDS = [
  "service",
  "workflow",
  "connect",
  "update",
  "up",
  "triage",
  "auth",
  "browser",
  "thread",
  "serve",
  "pair",
  "doctor",
  "policy",
  "feedback",
  "theme",
  "install",
  "environment",
  "uninstall",
  "trace",
  "status",
  "app",
  "project",
  "release",
  "session",
  "start",
  "issue",
].join("|");

const CLI_BINARY_PATHS =
  /^apps\/(server\/src\/(cli\/(install|invocation|update)|binCli|serviceLauncher|cloud\/(pinnedRuntime|serviceLauncherClient))|desktop\/src\/app\/DesktopCli(Command|Shim))(\.test)?\.ts$/;

// Files that resolve, install, update or describe the installed executable.
const CLI_COMMAND_PATHS =
  /^apps\/(server\/src\/(cli\/|cloud\/|persistence\/Database|feedback\/FeedbackReport)|desktop\/src\/(app\/(DesktopApp|DesktopCli|DesktopLinux)|backend\/DesktopBackendConfiguration|wsl\/))/;

const HOME_DIRECTORY_PATHS =
  /^(apps\/(server\/(src\/(os-jank|cli\/browser|device\/(sshDeviceScript|SshDeviceHost))|scripts\/(migrate-dev-db|t3-sqlite-state))|desktop\/src\/(app\/DesktopStatePaths|wsl\/DesktopWslEnvironment))|packages\/ssh\/src\/(tunnel|launcherTestHarness)|scripts\/(dev-runner|install\.ps1|npm-launcher\/mirt\.mjs|seed-issue-21397\.py))/;

const SHORTENED_MESSAGE_SEARCH = "watches it live in a browser";
const SHORTENED_MESSAGE_REPLACEMENT = "watches live in a browser";

// Order matters: specific ids before the generic product-name rules.
const RULES: ReadonlyArray<Rule> = [
  {
    pattern: /com\.t3tools\.t3code(?=\.(?:dev|preview)\b)/g,
    replacement: "app.mirt.mobile",
    only: MOBILE_PATHS,
  },
  { pattern: /com\.t3tools\.t3code\b/g, replacement: "app.mirt.mobile", only: MOBILE_PATHS },
  { pattern: /com\.t3tools\.t3code\b/g, replacement: "app.mirt.desktop" },
  { pattern: /com\.t3tools\.T3Code\b/g, replacement: "app.mirt.Mirt" },
  { pattern: /com\.t3tools\.(?=SnapShot|KdeCapture)/g, replacement: "app.mirt." },
  {
    pattern: /\bT3Code(Dev|Nightly|Beta)?(?=\.(?:app|AppImage|xcworkspace)\b)/g,
    replacement: "Mirt$1",
  },
  { pattern: /\bT3-Code\b/g, replacement: "Mirt" },
  { pattern: /<strong>T3<\/strong> Code\b/g, replacement: "<strong>Mirt</strong>" },
  { pattern: /\bT3 Code\b/g, replacement: "Mirt" },
  { pattern: /\bT3 Connect\b/g, replacement: "Mirt Connect" },
  {
    pattern: /\bT3 (thread|threads|home|session|sessions|team|server|Desktop|Account)\b/g,
    replacement: "Mirt $1",
  },
  // T3-operated hosts are not Mirt's. `.invalid` never resolves (RFC 6761), so these are inert placeholders.
  {
    pattern: /https:\/\/(nightly\.|latest\.)?app\.t3\.codes/g,
    replacement: "https://$1app.mirt.invalid",
  },
  {
    pattern: /(?<![A-Za-z0-9.-])((?:nightly\.|latest\.)?app)\.t3\.codes/g,
    replacement: "$1.mirt.invalid",
  },
  { pattern: /https:\/\/relay\.t3\.codes/g, replacement: "https://relay.mirt.invalid" },
  { pattern: /https:\/\/t3\.codes\/schema\//g, replacement: "https://mirt.invalid/schema/" },
  {
    pattern: /https:\/\/t3\.codes\/install\.(sh|ps1)/g,
    replacement: `${REPOSITORY_RAW_URL}/scripts/install.$1`,
  },
  {
    pattern: /https:\/\/t3\.codes\/(?:download|mobile)\b/g,
    replacement: `${REPOSITORY_URL}/releases`,
  },
  { pattern: /https:\/\/t3\.codes(?=[\s"'`)<\]]|$)/g, replacement: REPOSITORY_URL },
  {
    pattern: /\bpingdotgg\/t3code\b/g,
    replacement: "LeVraiMattokDev/mirt-app",
    except: KEEP_UPSTREAM_REFERENCES_AND_TESTS,
  },
  // Test fixtures name upstream repositories on purpose. These two tests mirror text the rules above
  // reword in the code they test (the installer's repository, a load warning), so they follow it.
  {
    pattern: /\bpingdotgg\/t3code\b/g,
    replacement: "LeVraiMattokDev/mirt-app",
    only: /^scripts\/install\.test\.ts$/,
  },
  {
    pattern: /\bnode\/T3\/agent\b/g,
    replacement: "node/Mirt/agent",
    only: /^scripts\/metrics\/server\/server-metrics\.test\.ts$/,
  },
  { pattern: /\bsnap-shot@t3\.codes\b/g, replacement: "snap-shot@mirt.invalid" },
  {
    pattern: /\b([A-Za-z0-9._-]+)@t3\.codes\b/g,
    replacement: "$1@mirt.invalid",
    except: /^(SECURITY\.md|TRADEMARK\.md)$/,
  },
  { pattern: /\bT3 CODE\b/g, replacement: "MIRT" },
  // Managed-policy locations: the macOS and Windows paths and the registry key follow the product name like the Linux one.
  { pattern: /Application Support\/T3Code\b/g, replacement: "Application Support/Mirt" },
  { pattern: /(Program Files\\{1,2})T3Code\b/g, replacement: "$1Mirt" },
  { pattern: /(Policies\\{1,2})T3Tools\\{1,2}T3Code\b/g, replacement: "$1Mirt" },
  // Bare "T3" is the product name in prose and in user-visible strings. It is left alone where it is a
  // code token: a hyphenated wire name (`T3-Head-Moved-At`, `X-T3-Digest`), a member or namespace
  // (`T3.workflow`, `-Namespace T3`), an object key, or an encoded name. Test files keep their fixtures.
  {
    pattern:
      /(?<![.\w-])(?<!Namespace )T3(?![\w-]|\.\w| Chat| Tools| Screens| Pierre|:\s*\{|\+|%20)/g,
    replacement: "Mirt",
    only: /^(?!apps\/mobile\/scripts\/generate-device-stream\.mts$)/,
    except: TEST_FILES,
  },
  { pattern: /\bT3%20Code\b/g, replacement: "Mirt" },
  // The Effect language service derives service keys from the package name, which is now `mirt`
  // in apps/server (deterministicKeys diagnostic).
  {
    pattern: /(^\s*|\(|, )"t3\/(?=[A-Za-z0-9-]+\/[A-Za-z])/gm,
    replacement: '$1"mirt/',
    only: /^apps\/server\/src\//,
    except: TEST_FILES,
  },
  {
    pattern: /"t3\/(?=[A-Za-z0-9/-]+\.test\/)/g,
    replacement: '"mirt/',
    only: /^apps\/server\/src\/.*\.test\.ts$/,
  },
  // The release archive and pinned runtimes ship the executable as `mirt`; the SSH launcher and its fixtures must agree.
  {
    pattern: /(\$T3_RUNTIME_DIR|\$T3_STAGING)\/t3"/g,
    replacement: '$1/mirt"',
    only: /^packages\/ssh\/src\/tunnel\.ts$/,
  },
  {
    pattern: /command -v t3 2>\/dev\/null/g,
    replacement: "command -v mirt 2>/dev/null",
    only: /^packages\/ssh\/src\/tunnel\.ts$/,
  },
  {
    pattern: /"\$T3_SYSTEM_VERSION" = "t3 v/g,
    replacement: '"$T3_SYSTEM_VERSION" = "mirt v',
    only: /^packages\/ssh\/src\/tunnel\.ts$/,
  },
  {
    pattern: /The t3 %s executable/g,
    replacement: "The mirt %s executable",
    only: /^packages\/ssh\/src\/tunnel\.ts$/,
  },
  {
    pattern: /NodePath\.join\(version, "t3"\)/g,
    replacement: 'NodePath.join(version, "mirt")',
    only: /^packages\/ssh\/src\/launcherTestHarness\.ts$/,
  },
  {
    pattern: /\$\{runtimeDir\}\/t3\b/g,
    replacement: "${runtimeDir}/mirt",
    only: /^packages\/ssh\/src\/tunnel\.test\.ts$/,
  },
  {
    pattern: /NodePath\.join\(release, "t3", "t3"\)/g,
    replacement: 'NodePath.join(release, "t3", "mirt")',
    only: /^packages\/ssh\/src\/tunnel\.test\.ts$/,
  },
  // The server package is named `mirt`, so the dev runner must filter on that name.
  {
    pattern: /"--filter=t3"/g,
    replacement: '"--filter=mirt"',
    only: /^scripts\/dev-runner(\.test)?\.ts$/,
  },
  // "Mirt Connect" is two characters longer than "T3 Connect", which pushes this row past the 200-character limit.
  {
    pattern: new RegExp(SHORTENED_MESSAGE_SEARCH, "g"),
    replacement: SHORTENED_MESSAGE_REPLACEMENT,
    only: /^apps\/web\/src\/components\/settings\/LabsSettingsPanel\.tsx$/,
  },
  {
    pattern: /\.t3\b/g,
    replacement: ".mirt-app",
    only: /^scripts\/(install\.(sh|ps1)|npm-launcher\/mirt\.mjs)$/,
  },
  // Installers and the npm launcher name the executable and the home directory. Archive stems
  // (`t3-<version>-<platform>`) keep their name; see docs/FORK.md.
  {
    pattern: /\bt3\b(?!-\$)/g,
    replacement: "mirt",
    only: /^scripts\/(install\.(sh|ps1)|npm-launcher\/mirt\.mjs)$/,
  },
  // The same names after a printf escape or format directive, where there is no word boundary.
  {
    pattern: /(?<=\\n|%s|\\x1b\[2K)t3\b(?!-\$)/g,
    replacement: "mirt",
    only: /^scripts\/(install\.(sh|ps1)|npm-launcher\/mirt\.mjs)$/,
  },
  // CLI: the `t3` binary becomes `mirt`.
  { pattern: /\bnpx t3\b/g, replacement: "npx mirt" },
  { pattern: /\bt3@(?=latest|nightly|\$\{|\d)/g, replacement: "mirt@" },
  {
    pattern: new RegExp(
      `(?<![/\\w.-])t3 (?=(?:${CLI_SUBCOMMANDS})\\b|--help|--version|\\./|<)`,
      "g",
    ),
    replacement: "mirt ",
  },
  { pattern: /\bt3(?= (?:command|CLI|launcher)\b)/g, replacement: "mirt" },
  { pattern: /(?<=\b(?:Another|add|bundled) )t3\b/g, replacement: "mirt" },
  // These files resolve or describe the installed executable (`<version>/t3`, `bin.t3`, `t3.cmd`), so every bare
  // `t3` word is the command. Hyphenated names such as the `t3-launcher` kind keep their spelling.
  {
    pattern: /(?<![\w-])t3(?![-\w/]|\.json|\.codes)/g,
    replacement: "mirt",
    only: CLI_COMMAND_PATHS,
  },
  { pattern: /`t3`/g, replacement: "`mirt`" },
  { pattern: /\\`t3\\`/g, replacement: "\\`mirt\\`" },
  {
    pattern: /"t3(\.cmd|\.exe)?"/g,
    replacement: '"mirt$1"',
    only: CLI_BINARY_PATHS,
  },
  // Default data directory. Linked-worktree dev homes keep `.t3` (see packages/shared/src/devHome.ts).
  {
    pattern:
      /(homedir\(\)|HomeDirectory\)?|home|homeDirectory|\$HOME|~)(["',/ ]+)\.t3(?=["'/\s`)\]])/g,
    replacement: "$1$2.mirt-app",
    only: HOME_DIRECTORY_PATHS,
  },
  { pattern: /~\/\.t3(?=[/\s`)\]"'.,;:]|$)/g, replacement: "~/.mirt-app" },
  // The remote home the SSH launcher and its tests use is the same directory.
  { pattern: /\.t3(?![-\w.])/g, replacement: ".mirt-app", only: /^packages\/ssh\/src\// },
  { pattern: /~\\\.t3(?=[\\\s`)\]"'.,;:]|$)/g, replacement: "~\\.mirt-app" },
  // Names that decide where state lives or which URL scheme the OS routes here must not collide
  // with an installed T3 Code. Telemetry namespaces and message attributions keep their values.
  {
    pattern: /(["'`])t3code(-dev|-v2|-preview)?(:?)\1/g,
    replacement: "$1mirt$2$3$1",
    only: INSTALL_IDENTITY_PATHS,
  },
  { pattern: /(?<=\/(?:etc|share\/doc))\/t3code\b/g, replacement: "/mirt" },
  {
    pattern: /--t3code-dev-root/g,
    replacement: "--mirt-dev-root",
    only: /^apps\/desktop\/scripts\//,
  },
  {
    pattern: /t3code\.service\b/g,
    replacement: "mirt.service",
    only: /^apps\/server\/src\/cli\/update/,
  },
  {
    pattern: /\/com\/t3tools\//g,
    replacement: "/app/mirt/",
    only: /^(apps\/desktop\/src\/snapShot\/|native\/)/,
  },
  { pattern: /\bt3code:\/\//g, replacement: "mirt://" },
  { pattern: /\bt3code-dev:\/\//g, replacement: "mirt-dev://" },
  { pattern: /\bt3code-preview:\/\//g, replacement: "mirt-preview://" },
  // Schemes spelled as a protocol string or a protocol-matching regular expression.
  { pattern: /(["'`])t3code(-dev|-preview)?:\1/g, replacement: "$1mirt$2:$1" },
  { pattern: /\^t3code(?=\(\?:-\[a-z\]\+\)\?:\$)/g, replacement: "^mirt" },
  {
    pattern: /(["'])t3code-dev\1/g,
    replacement: "$1mirt-dev$1",
    only: MOBILE_PATHS,
    except: /\.kt$/,
  },
  { pattern: /\bt3-thread:\/\//g, replacement: "mirt-thread://" },
  // The scheme as a bare constant, or inside a regular expression where the slashes are escaped.
  { pattern: /(?<![\w-])t3-thread(?=:\\\/|")/g, replacement: "mirt-thread" },
];

export const INCLUDED =
  /^(apps|packages|scripts|docs|infra|evals|native|packaging|skills|oxlint-plugin-t3code|\.devcontainer|\.cursor|\.github\/(ISSUE_TEMPLATE|triage))\/|^\.env\.example$|^t3\.json$/;
export const EXCLUDED = [
  /^docs\/FORK\.md$/,
  // Hand-written stub whose attribution must keep naming T3 Code.
  /^apps\/marketing\/src\/(pages\/index|layouts\/Layout)\.astro$/,
  // URL-parsing fixtures that spell hosts in several cases and must keep the real domain.
  /^apps\/web\/src\/markdown-clipboard(\.browser)?\.test\.ts$/,
  // Fixtures that search, spell or match the old names on purpose.
  /^packages\/shared\/src\/(paletteSearch|speech|t3McpToolPresentation)\.test\.ts$/,
  // Mirt's own backend and provider driver: they name T3 only when they mean the upstream project.
  /^apps\/mirtd\//,
  /^packages\/provider-mirt\//,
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
    if (rule.except?.test(relativePath)) continue;
    result = result.replace(rule.pattern, rule.replacement);
  }
  return result;
}

// Translators often wrote a bare "T3" (for example "T3-Home") where the English said "T3 home".
const rebrandTranslation = (text: string) =>
  rebrandText(text)
    .replace(/\b(?:T3|Mirt) Codes\b/g, "Mirts")
    .replace(/\bT3\b(?! Chat)/g, "Mirt");

const mapStrings = (value: unknown, map: (text: string) => string): unknown =>
  typeof value === "string"
    ? map(value)
    : Array.isArray(value)
      ? value.map((entry) => mapStrings(entry, map))
      : value;

function trackedFiles() {
  return NodeChildProcess.execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  })
    .split("\0")
    .filter(
      (file) => file && INCLUDED.test(file) && !EXCLUDED.some((pattern) => pattern.test(file)),
    );
}

const CATALOG_APPS = ["apps/web", "apps/mobile", "apps/desktop"] as const;
const catalogDirectory = (app: string) => NodePath.join(root, app, "src/i18n/translations");
type Catalog = Record<string, unknown>;

function readCatalogs(app: string) {
  const directory = catalogDirectory(app);
  const catalogs = new Map<string, Catalog>();
  for (const name of NodeFS.readdirSync(directory)) {
    if (name.endsWith(".json")) {
      catalogs.set(
        name,
        JSON.parse(NodeFS.readFileSync(NodePath.join(directory, name), "utf8")) as Catalog,
      );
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
  const result = NodeChildProcess.spawnSync(
    process.execPath,
    ["node_modules/gt/bin/main.js", "generate"],
    {
      cwd: NodePath.join(root, app),
      encoding: "utf8",
    },
  );
  if (result.status !== 0)
    throw new Error(`gt generate failed in ${app}\n${result.stdout}${result.stderr}`);
}

function carryTranslations(app: string, before: Map<string, Catalog>) {
  const oldEnglish = before.get("en.json");
  if (!oldEnglish) return 0;
  const after = readCatalogs(app);
  const newEnglish = after.get("en.json")!;
  const orphans = Object.keys(oldEnglish).filter((key) => !(key in newEnglish));
  const orphansByText = new Map<string, Array<string>>();
  for (const key of orphans) {
    const text = JSON.stringify(
      mapStrings(oldEnglish[key], (value) =>
        rebrandText(value).replaceAll(SHORTENED_MESSAGE_SEARCH, SHORTENED_MESSAGE_REPLACEMENT),
      ),
    );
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
      NodeFS.writeFileSync(
        NodePath.join(catalogDirectory(app), name),
        `${JSON.stringify(catalog, null, 2)}\n`,
      );
    }
  }
  return carried;
}

if (import.meta.main) {
  const before = new Map(CATALOG_APPS.map((app) => [app, readCatalogs(app)]));
  const changed = rewriteSources();
  console.log(`${check ? "Would rewrite" : "Rewrote"} ${changed.length} files.`);
  if (check) {
    for (const file of changed) console.log(`  ${file}`);
    process.exitCode = changed.length > 0 ? 1 : 0;
  } else {
    for (const app of CATALOG_APPS) {
      regenerateCatalog(app);
      console.log(
        `${app}: carried ${carryTranslations(app, before.get(app)!)} translations to new keys.`,
      );
    }
  }
}
