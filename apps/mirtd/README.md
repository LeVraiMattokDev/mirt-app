# Mirt

One workspace for all your AI coding agents. Switch between any model or agent without losing memory, files or context.

Mirt is an **orchestrator** for existing coding agents such as Claude Code,
Codex, Gemini CLI, Cursor Agent and OpenCode. It does not implement an agent
loop itself. It sends each task to whichever agent you pick, and keeps a shared,
per-project **memory**, **file index** and **session history** at the center.
When the next task goes to a different agent or model, that agent receives a
compact **context handoff bundle**, so it can pick up where the previous one
stopped.

## Status

Early backend core. It lives in the Mirt app's repository as `apps/mirtd`; the
app reaches it through [`packages/provider-mirt`](../../packages/provider-mirt)
over the local API, and so can any other client.

What works today:

- Projects (workspace root) → sessions → tasks. Each task records which agent
  and model ran it.
- Local SQLite store (Node's built-in `node:sqlite`) for project memory
  (facts, decisions, notes, summaries), the per-session event transcript, and
  file references.
- A context handoff bundle (versioned JSON plus a deterministic Markdown
  rendering), built when each task starts and stored with the task so it can be
  audited.
- An agent adapter contract with a deterministic **mock** adapter and a real
  **Claude Code CLI** adapter (`claude -p --output-format stream-json`), plus
  detection-only stubs for Codex, Gemini CLI, Cursor Agent and OpenCode.
- A dispatcher: FIFO per session with one running task per session, global
  concurrency limit, cancellation, crash recovery, and persisted normalized
  events.
- A local HTTP API (REST plus SSE) on 127.0.0.1 with a bearer token, a
  Host-header guard and a CORS allowlist.

## Quickstart

Run these from the repository root after `vp i` (see the root
[README](../../README.md)). The built daemon needs Node ≥ 22.13; running the
TypeScript sources directly needs Node's type stripping (Node ≥ 22.18), which
the repository's pinned Node has.

```sh
vp run dev:mirtd       # auto-reload; or: vp run build:mirtd && vp run start:mirtd
# [mirtd] API listening on http://127.0.0.1:4317
# [mirtd] token: ~/.mirt/token

node apps/mirtd/src/cli.ts token    # print the API token
node apps/mirtd/src/cli.ts agents   # which agents are installed / implemented
```

The backend's command is `mirtd` (the Mirt daemon): the package's `bin` is
`dist/cli.js`, so a built, globally installed copy runs as `mirtd serve`,
`mirtd token` and `mirtd agents`. The `mirt` command belongs to the Mirt
desktop/web app (`apps/server`), which talks to `mirtd` on loopback.

Then follow the curl walkthrough in [docs/api.md](docs/api.md#example). The
built-in `mock` agent lets you exercise everything without any real agent
installed. Set `MIRT_DISABLE_MOCK_AGENT=1` to hide it. To drive Claude Code,
install the `claude` CLI and sign in. Set `MIRT_CLAUDE_PERMISSION_MODE` (for
example `acceptEdits`) if you want it to edit files without prompting.

Configuration is read from environment variables, listed in
[.env.example](.env.example). Data (`mirt.db`, `token`) lives in `~/.mirt`
(override with `MIRT_HOME`), never in the repository.

## Scripts

From the repository root (inside `apps/mirtd`, drop `--filter mirtd` or the
`:mirtd` suffix, for example `vp run dev`):

| command                                     | what                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------ |
| `vp run dev:mirtd`                          | start the API with auto-reload (Node `--watch`)                                      |
| `vp run build:mirtd` / `vp run start:mirtd` | compile to `dist/` / run the compiled server                                         |
| `vp run --filter mirtd typecheck`           | strict type-check of sources and tests                                               |
| `vp run --filter mirtd test`                | unit and integration tests (no network, no API keys; a fake `claude` binary is used) |
| `vp run --filter mirtd schema`              | regenerate `docs/openapi.json` from the zod schemas                                  |

## Docs

- [Architecture](docs/architecture.md): components, data model, context handoff, adapter contract, security, non-goals
- [API](docs/api.md): endpoints, payloads, event schema, SSE; machine-readable [OpenAPI 3.1](docs/openapi.json) (also at `GET /v1/openapi.json`)
- [Frontend integration (T3 Code fork)](docs/frontend-integration-t3-fork.md): the design the app's `provider-mirt` driver follows, with concept and event mappings and the gaps

## Layout

```
src/
  core/       domain types, ids
  storage/    SQLite store + migrations
  events/     event envelope + in-process bus
  context/    context handoff bundle (build + render)
  agents/     adapter contract, mock, claude-code (+ stream parser), stubs, registry
  dispatch/   task queue / runner
  api/        HTTP server, routes, zod schemas, SSE
  app.ts      core composition · server.ts · cli.ts · index.ts
test/         vitest suites + fixtures (fake claude CLI, stream-json samples)
```

## Roadmap / TODO

- [ ] ACP (Agent Client Protocol) client adapter, which would also cover Gemini CLI and other ACP agents
- [ ] Real adapters for Codex (`codex exec --json`), Cursor Agent and OpenCode
- [ ] Native session resume when the same agent runs consecutive tasks (`agentSessionId` is already recorded)
- [ ] Relay tool-permission prompts from agents to the UI
- [ ] Kill agent process groups left running by a Mirt crash (persist their ids; today they are only marked as interrupted)
- [ ] File snapshots and diffs per task, git/worktree integration (per-session worktrees, git info endpoint)
- [ ] Automatic memory extraction and summarization at the end of a task; embeddings for semantic retrieval (today: pinning plus recency)
- [ ] Per-project agent/model defaults, event retention and compaction
- [ ] Auth beyond the local token, remote access, multi-user
- [ ] Integration items for the frontend (a T3 Code fork using a `provider-mirt` driver; see [the integration doc](docs/frontend-integration-t3-fork.md#d-backend-changes-that-would-ease-the-integration)): streaming message deltas, item-shaped projection, approval/permission requests, per-task permission mode, idempotent task creation, reasoning events, cursor pagination for list endpoints
- [x] The UI: the Mirt app in this repository (a rebranded fork of T3 Code), connected through `packages/provider-mirt`
