<p align="center">
  <img src="./assets/prod/mirt-web-icon-192x192.png" width="80" height="80" alt="Mirt logo" />
</p>

<h1 align="center">Mirt</h1>

<p align="center">One workspace for all your AI coding agents. Switch between any model or agent without losing memory, files or context.</p>

> **Status: early, and an unofficial fork.** This repository is a rebrand of
> [T3 Code](https://github.com/pingdotgg/t3code) (MIT). It is the frontend for the Mirt backend, but
> the two are **not wired together yet** (see [Architecture](#architecture-backend-integration-not-wired-yet)).
> Today it behaves like the upstream app: it drives the coding agents already installed on your machine.
> Nothing here is released, signed or published. Mirt is not affiliated with T3 Tools, Inc.

## What you get

- **One workspace for every agent.** Claude Code, Codex, Cursor, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx and any [ACP](./docs/user/providers-acp.md) agent, in the same threads.
- **Your subscriptions.** Mirt does not resell tokens. It drives the agents you are already signed in to.
- **Desktop, web, and phone clients** on one server (the mobile app is not built or published for Mirt yet).
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push and open a pull request.

## Install and run from source

There are no binary releases yet. Build from source with [Vite+](https://viteplus.dev/guide/) (`vp`),
which provides the pinned Node and pnpm versions from `package.json`.

```bash
curl -fsSL https://vite.plus | bash   # installs `vp`
git clone https://github.com/LeVraiMattokDev/mirt-app.git
cd mirt-app
vp i                                  # install dependencies
```

Develop (server and web with hot reload, state in `~/.mirt-app/dev`):

```bash
vp run dev                            # open the pairing URL it prints
```

Production build of the web app and the server, then run it:

```bash
vp run build                          # builds apps/web, apps/server and apps/marketing
vp run start                          # starts the built server (`mirt`) and serves the web app
```

Checks used in CI and before pushing:

```bash
vp run typecheck
vp lint --report-unused-disable-directives
vp run test
vp run i18n:check
vp run icons:check
vp run check:changed                  # the quick pre-push check for the files you changed
```

The command line is called `mirt` (`apps/server`). To use an agent you need at least one installed and signed in,
for example [Claude Code](https://claude.com/product/claude-code) (`claude auth login`) or
[Codex CLI](https://developers.openai.com/codex/cli) (`codex login`). [Provider setup](./docs/user/install.md#providers) has the steps for each agent.

The development runbook is [docs/operations/00_development.md](./docs/operations/00_development.md). Fork-specific
notes are in [docs/FORK.md](./docs/FORK.md).

## Unofficial fork

Mirt is an unofficial fork derived from [T3 Code](https://github.com/pingdotgg/t3code), Copyright (c) 2026 T3 Tools Inc.,
used under the MIT License. It is **not** affiliated with, endorsed by, or maintained by T3 Tools, Inc.

- [LICENSE](./LICENSE) is the upstream MIT license, unmodified.
- [NOTICE](./NOTICE) states the origin of this code and the trademark position.
- [TRADEMARK.md](./TRADEMARK.md) is the upstream trademark policy. The T3 names, wordmarks, logos and icons belong to T3 Tools Inc. and are not used by Mirt.
- [docs/FORK.md](./docs/FORK.md) lists what was rebranded, what was left on purpose, and how to merge upstream changes.

## Architecture: Backend integration (not wired yet)

The Mirt backend is a separate repository and process. Its integration plan is described in
`docs/frontend-integration-t3-fork.md` on the `feature/backend-core` branch of `LeVraiMattokDev/mirt`.
In short, **Option A**: add one `provider-mirt` package that implements the server's `ProviderAdapterV2` on top of
Mirt's local REST API (default `127.0.0.1:4317`), so web, desktop, mobile, remote access and auth keep working
unchanged because clients only ever talk to this server.

Mirt API used by the driver:

| Purpose | Endpoint |
| ------- | -------- |
| Agent and model catalog | `GET /v1/agents` |
| Create a session in a project | `POST /v1/projects/:id/sessions` |
| Start a turn (a Mirt task) | `POST /v1/sessions/:id/tasks` |
| Interrupt a turn | `POST /v1/tasks/:id/cancel` |
| Event stream (SSE, resumable with `Last-Event-ID`) | `GET /v1/events?sessionId=...` |

Mapping: a thread is a Mirt session, a run is a Mirt task, and the SSE events are translated into the adapter's
`turn_item.updated` / `message.updated` / `turn.terminal` events. Capabilities Mirt lacks today (steering, rollback,
native fork, approvals, plan mode, subagents) are declared off so the UI degrades cleanly.

Where it would plug in, using the existing Pi driver as the template ([docs/internals/03_providers.md](./docs/internals/03_providers.md)):

| Step | File or directory |
| ---- | ----------------- |
| New package `@t3tools/provider-mirt` with `client.ts`, `settings.ts`, `server.ts` and `server/{driver,adapter,status}.ts`, modelled on | [packages/provider-pi](./packages/provider-pi) (`src/client.ts`, `src/settings.ts`, `src/server/driver.ts`, `src/server/adapter.ts`) |
| Adapter contract to implement (`ProviderAdapterV2`: `openSession`, `ensureThread`, `startTurn`, `interruptTurn`, events, capabilities) | [packages/provider-core/src/server/ProviderAdapter.ts](./packages/provider-core/src/server/ProviderAdapter.ts) |
| Driver and instance contract (`ProviderDriver`, `ProviderInstance`) and managed-provider status helpers | [packages/provider-core/src/server/driver.ts](./packages/provider-core/src/server/driver.ts), [adapterDriver.ts](./packages/provider-core/src/server/adapterDriver.ts), [managedProvider.ts](./packages/provider-core/src/server/managedProvider.ts) |
| Register the driver in the server | [apps/server/src/provider/builtInDrivers.ts](./apps/server/src/provider/builtInDrivers.ts) (`BUILT_IN_DRIVERS`, `BuiltInDriversEnv`) and `apps/server/package.json` dependencies |
| Policy and secret hooks that enumerate provider clients | [apps/server/src/policy/managedProviders.ts](./apps/server/src/policy/managedProviders.ts), [apps/server/src/settingsSecrets.ts](./apps/server/src/settingsSecrets.ts) |
| Register the client definition (label, icon, settings schema) for web and mobile | [packages/client-runtime/src/providerClients.ts](./packages/client-runtime/src/providerClients.ts) |
| Driver kind, display name and default-disabled list in the wire contracts | [packages/contracts/src/model.ts](./packages/contracts/src/model.ts) (driver kind constants and labels), [packages/contracts/src/settings.ts](./packages/contracts/src/settings.ts) (`DEFAULT_DISABLED_PROVIDER_DRIVERS`) |
| Settings UI (the add-instance dialog and settings form are generated from the settings schema) | [apps/web/src/components/settings/](./apps/web/src/components/settings) (`ProviderSettingsForm.tsx`, `AddProviderInstanceDialog.tsx`, `providerDriverMeta.ts`), plus labels in [apps/web/src/providerModels.ts](./apps/web/src/providerModels.ts) and [apps/mobile/src/lib/modelOptions.ts](./apps/mobile/src/lib/modelOptions.ts) |
| Replay fixtures for tests | [apps/server/src/orchestration-v2/Adapters/](./apps/server/src/orchestration-v2/Adapters) (testkits) and [packages/provider-testing](./packages/provider-testing) |

This is a plan only. No code for it exists in this repository, and nothing in the app makes network calls to Mirt.

## Documentation

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [FAQ](./docs/user/faq.md)
- [All docs](./docs/README.md)

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Upstream review rules there describe T3 Code's own project; for this fork, small and focused
changes are the easiest to review.

## License

The source code in this repository is licensed under the [MIT License](./LICENSE). See [NOTICE](./NOTICE) for attribution.
