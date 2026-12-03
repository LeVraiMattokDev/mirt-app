# Mirt fork notes

Mirt is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code) (MIT, Copyright (c) 2026 T3 Tools Inc.).
It is not affiliated with T3 Tools, Inc. See [NOTICE](../NOTICE), [LICENSE](../LICENSE) and [TRADEMARK.md](../TRADEMARK.md).

The repository is a full-history import of upstream `main`, so Git can find a merge base. The fork keeps its diff
small on purpose: names that users see are rebranded, internal identifiers are not. That way upstream changes keep
merging cleanly.

## Updating from upstream

One-time setup (the `upstream` remote is fetch-only in practice; never push to it):

```bash
git remote add upstream https://github.com/pingdotgg/t3code.git   # skip if it already exists
git remote set-url --push upstream DISABLED                        # optional: make accidental pushes fail
```

Each update:

```bash
git switch main && git pull
git switch -c chore/merge-upstream-$(date +%Y%m%d)
git fetch upstream
git merge upstream/main          # resolve conflicts; see "Where conflicts show up" below
. ~/.config/vite-plus/env        # if `vp` is not on your PATH
vp i
node scripts/rebrand.ts          # re-applies the rebrand to files upstream added or changed (idempotent)
vp fmt apps/web/src/i18n/translations apps/mobile/src/i18n/translations apps/desktop/src/i18n/translations
vp run icons:export              # only if upstream changed icon inputs; then review the diff
vp run typecheck && vp lint --report-unused-disable-directives && vp run test
vp run i18n:check && vp run icons:check
```

`node scripts/rebrand.ts --check` lists files that still need the rebrand without writing anything. The script does
three things: it rewrites product names, reverse-DNS ids, hosts and the CLI name in tracked text files (the rules and
their path scopes are at the top of [scripts/rebrand.ts](../scripts/rebrand.ts)); it runs `gt generate` so the
translation catalogs get keys for the reworded English messages; and it carries every existing translation over to
those new keys. It leaves `LICENSE`, `TRADEMARK.md`, `NOTICE`, `third-party-licenses/` and `patches/` alone.

Where conflicts show up:

- Files the rebrand touched: take upstream's version, then run `node scripts/rebrand.ts`.
- `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`: keep ours, port anything new by hand.
- `apps/marketing/`: upstream's marketing site was replaced by a small stub. Keep ours.
- Translation catalogs (`apps/*/src/i18n/translations/*.json`): take upstream's, then run the rebrand script.
- `.github/workflows/`: removed from this fork, see TODOs. Do not re-add upstream's workflows blindly: they publish to
  T3's infrastructure.
- Files this fork deleted (see "Removed upstream tooling" below): when upstream changes one, the merge stops with
  `CONFLICT (modify/delete)`. Keep them deleted, unless you now want that tool:

  ```bash
  git status --porcelain | awk '$1 == "DU" { print $2 }' | xargs -r git rm
  ```

## What was rebranded

- **Name and artwork.** The product is "Mirt" everywhere a user can see it: UI strings, translation catalogs (all
  locales), docs, window titles, manifest, HTML title and meta description, desktop and mobile app names. Icons are
  rendered from the vector mark in [scripts/lib/mirt-brand.ts](../scripts/lib/mirt-brand.ts) by
  [scripts/export-brand-icons.ts](../scripts/export-brand-icons.ts) (`vp run icons:check` verifies them). The T3
  wordmark and logo components were replaced by `MirtWordmark` / `MirtMark` / `MirtAppIcon`.
- **Description.** "One workspace for all your AI coding agents. Switch between any model or agent without losing
  memory, files or context." is used in the README, package descriptions, web metadata and manifest, mobile and desktop
  metadata.
- **CLI and packages.** The server package and its binary are `mirt` (`apps/server`). `vp run start` runs it. The npm
  launcher and the service launcher use the new name. Release archive stems stay `t3-<version>-<platform>` on
  purpose (the release scripts and installers agree on them). The Mirt backend's binary is `mirtd`, so `mirt` stays
  the app's CLI; the backend keeps `~/.mirt` and the app uses `~/.mirt-app`.
- **Backend (`apps/mirtd`).** Imported from the former `LeVraiMattokDev/mirt` repository with its history
  rewritten under `apps/mirtd/` (`git log -- apps/mirtd`), so commit ids differ from that repository. It is
  Mirt-only code: an upstream merge never touches it, and `scripts/rebrand.ts` skips it.
- **Identities.** Desktop app id `app.mirt.desktop`, mobile `app.mirt.mobile` (`.dev` and `.preview` variants), URL
  schemes `mirt`, `mirt-dev`, `mirt-preview`, `mirt-thread`. Linux metainfo is
  `apps/desktop/resources/linux/app.mirt.desktop.metainfo.xml`. The default data directory is `~/.mirt-app` (it does not migrate or read `~/.t3`; copy a database in with
  `T3CODE_HOME` / `--base-dir` if you want one).
- **T3-operated endpoints were neutralized**, so a Mirt build never talks to T3's services:
  - product analytics is off by default (no key, no host; `AnalyticsService` has an `ingestConfigured` gate);
  - the hosted web app, relay and `t3.codes` hosts became `*.mirt.invalid` placeholders (`.invalid` never resolves,
    RFC 6761);
  - the Clerk keys and relay URL defaults were removed from `.env.example`, so Connect and relay features are inert
    until you configure your own;
  - Expo OTA updates, the EAS project, the Apple team and store IDs were removed from `apps/mobile/app.config.ts`;
  - install scripts, update feeds and download links point at this repository's releases (none exist yet);
  - Linux, AUR and other `packaging/` recipes for T3's package-manager listings were deleted;
  - the upstream marketing site was replaced with a minimal stub (`apps/marketing`);
  - legal and privacy links (`apps/web/src/legalLinks.ts`, FAQ, telemetry doc) no longer claim T3's policies.
- **Repository metadata.** `.github` issue templates, security policy and triage playbook point to this repository.
  Upstream GitHub Actions workflows were removed from the import.

## Removed upstream tooling

Upstream's GitHub Actions workflows are not in this repository, so the files only they ran were dead code (three of
their tests read workflow files that no longer exist and failed). They were deleted rather than left to rot. Restore
any of them with `git checkout upstream/main -- <path>`.

- `.github/actions/` (composite actions for upstream's CI, EAS builds and build tags).
- `.github/scripts/`: the nightly release check, the Google Play APK mirror, mobile preview records and comments,
  the release and mobile version setters, the preview bundle stager, the test-delta comment, and the tests of the
  release, web-preview and credential workflows. `ci-changes.cjs` (used by `vp run check:changed`),
  `thread-transfer-report.cjs` and `pr-limits.cjs` stay.
- `scripts/`: `release-smoke.ts` (and the `release:smoke` script), `resolve-nightly-release.ts`,
  `resolve-previous-release-tag.ts`, `generate-release-notes.ts`, `notify-discord-release.ts`,
  `merge-update-manifests.ts`, `merge-release-update-manifests.ts`, `lib/update-manifest.ts` and
  `smoke-cli-archive.ts`.
- `apps/web/scripts/verify-built-boot.ts` (a CI-only boot check of the built web client).
- `.task-cache.json`, which pointed Vite+'s remote task cache at a T3-operated endpoint. Without it the remote cache
  is off (`infra/task-cache/src/remoteCache.ts` returns nothing) and tasks use the local cache only.

Desktop packaging (`scripts/build-desktop-artifact.ts` and what it imports), the CLI archive and npm launcher
builders, and `scripts/smoke-desktop-app.ts` were kept: they are what a Mirt release would start from.

## Lighter checkouts and installs

Both are optional and change nothing in the repository, so they cost nothing at merge time. The numbers were measured
on Linux x64 on 2026-12-03.

- **Skip the vendored reference repositories.** `.repos/` holds about 24,500 of the roughly 33,900 tracked files. They are read-only
  references for agents working on Effect or the relay. A sparse checkout leaves them out: a new worktree went from
  33,878 files, 502 MB and 3.3 s to 9,392 files, 246 MB and 1.7 s. Read a skipped file with
  `git show origin/main:.repos/<path>`.

  ```bash
  git sparse-checkout set --no-cone '/*' '!/.repos/'    # undo: git sparse-checkout disable
  ```

- **Install without the cloud and mobile toolchains.** For work on the server, web, desktop, `mirtd` and the packages,
  leave out the relay and task-cache infrastructure (Cloudflare and Alchemy tooling), the mobile app and the marketing
  stub: `node_modules` went from 3,582 MB and 1,790 packages to 1,850 MB and 1,334. Run it directly in a checkout that
  has no `node_modules` yet (a `pnpm run` script would install everything first); `vp i` brings the rest back.

  ```bash
  pnpm install --frozen-lockfile --filter '!./infra/*' --filter '!@t3tools/mobile' --filter '!@t3tools/marketing'
  ```

  Tasks of the skipped workspaces (and repo-wide `vp run typecheck` or `vp run test`) need the full install.

## What was intentionally left

- **`@t3tools/*` package scope and `T3CODE_*` environment variables.** Renaming them would touch thousands of lines and
  make every upstream merge conflict. They are internal. Users see `mirt`.
- **Source copyright headers, `LICENSE`, `TRADEMARK.md`, `third-party-licenses/` and its generator.**
- **File and directory names that are formats, not branding:** `t3.json` project files and their schema name,
  `.t3` directories inside linked worktrees, `.well-known/t3/environment`, native module folders such as
  `apps/mobile/modules/t3-*` and their podspec authorship ("T3 Tools", which is real authorship).
- **Effect service keys** of the form `t3/...` outside `apps/server` (the language service derives the expected key
  from the package name, and only `apps/server` was renamed to `mirt`).
- **References to other products:** "T3 Chat" and T3-published forks of third-party libraries (`patches/`,
  `apps/*/deps/`), upstream model manifest URL, and links to upstream issues and PRs in `evals/`.
- **Demo content** in the mobile showcase that uses `.t3.sh` example hosts.
- **Provider names** (Claude, Codex, Cursor, ...) are third-party names used to identify tools.
- **`AGENTS.md`** keeps upstream's contributor guidance apart from a few fork-specific lines, to keep merges simple.

## TODO

Nothing below was done, because each needs an account, a decision or a tool that was not available here.

- **CI.** `.github/workflows/` was removed (the token used for the import has no `workflow` scope). A ready-to-copy
  workflow (format, lint, typecheck, test, plus mirtd's typecheck, build and tests) is in
  [operations/ci-workflow.yml](./operations/ci-workflow.yml); copy it to `.github/workflows/ci.yml` with a token
  that has that scope.
- **Releases and updates.** There are no signed desktop or mobile builds, no update feed, no install script host, no
  store listings and no Homebrew/winget/AUR packages. The npm package name `mirt` was unclaimed when this was written
  (`npm view mirt` returned 404): decide on a scope or name before publishing anything, to avoid a dependency-confusion
  surprise either way. The `app.mirt.invalid` hosts need a real deployment or removal.
- **Cloud features.** Mirt Connect and hosted sign-in need your own Clerk instance and relay (see `.env.example`).
- **Unrenderable or missing icon formats** (see [assets/README.md](../assets/README.md)):
  - macOS: the icons are a plain rounded rectangle with a shadow, not Icon Composer exports (no Liquid Glass layers);
    there are no `.icns` files (Electron Builder derives them);
  - iOS 26 layered `.icon` projects were deleted because they contained T3 artwork, so mobile builds use the flat PNG;
  - the development and nightly Android icons reuse the production artwork;
  - the macOS DMG background for nightly builds reuses the neutral stable background.
- **Marketing site and docs site.** `apps/marketing` is a stub. `docs/` still describes upstream features and some
  instructions (installers, package managers, T3 Connect) that do not apply until releases exist.
- **Translations.** Existing translations were carried over to the reworded keys. Messages whose English text only
  changed in the product name were not re-translated by hand.
- **Evals.** `evals/` check model-facing text and need provider credentials. They were not run for the rename.
- **Mobile and desktop installers** were not built here.
- **Legal review.** `TRADEMARK.md` and `docs/user/faq.md` describe T3's marks. If you ship Mirt publicly, have the
  attribution and naming reviewed.
