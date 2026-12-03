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

## Architecture: Backend integration

The Mirt backend is the `mirtd` daemon in [`apps/mirtd`](./apps/mirtd): part of this workspace, but a
separate process. Start it with `vp run dev:mirtd` (or `vp run build:mirtd && vp run start:mirtd`). The
[`provider-mirt`](./packages/provider-mirt) package implements the server's `ProviderAdapterV2` on top of mirtd's
local REST API (default `http://127.0.0.1:4317`), so web, desktop, mobile, remote access and auth keep working
unchanged: clients only ever talk to this server, and only this server reads the mirtd token (`~/.mirt/token`).

| Purpose                                    | Endpoint                                  |
| ------------------------------------------ | ----------------------------------------- |
| Agent and model catalog                    | `GET /v1/agents`                          |
| Find or create the project for a workspace | `GET /v1/projects`, `POST /v1/projects`   |
| Create a session (one per thread)          | `POST /v1/projects/:id/sessions`          |
| Start a turn (a Mirt task)                 | `POST /v1/sessions/:id/tasks`             |
| Interrupt a turn                           | `POST /v1/tasks/:id/cancel`               |
| Event stream (SSE, resumed with `after`)   | `GET /v1/events?sessionId=...&taskId=...` |

A thread is a Mirt session, a run is a Mirt task, and the SSE events become `turn_item.updated`,
`message.updated` and `turn.terminal` events (a failed `task.status` is a failed turn). Capabilities mirtd lacks
(steering, rollback, native fork, approvals, plan mode, subagents, streaming deltas) are declared off so the UI
degrades cleanly. Mirt is listed first, so new threads default to it when mirtd is running. Setup is in
[docs/user/providers-mirt.md](./docs/user/providers-mirt.md).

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
