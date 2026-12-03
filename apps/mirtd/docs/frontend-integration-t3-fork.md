# Frontend integration: a T3 Code fork on top of Mirt

The Mirt frontend is a fork of [T3 Code](https://github.com/pingdotgg/t3code). The backend has
since moved into that fork's repository as `apps/mirtd` and the integration below shipped as
`packages/provider-mirt`; mirtd is still a separate process, and the app's server is its only
client. This note covers four things: how the fork consumes Mirt, how the two models map onto
each other, what is missing, and which backend changes would make the integration easier. It was
written before the merge; nothing in `apps/mirtd` imports T3 Code source.

All facts about T3 Code come from its public repository at commit `951f1f8` (2026-12-02): the
`docs/internals/*` pages, `packages/contracts`, and
`packages/provider-core/src/server/ProviderAdapter.ts`. Statements marked _(inference)_ are my
reading of that material and have not been checked against running code.

## License and branding

- T3 Code's source is under the **MIT License** ("Copyright (c) 2026 T3 Tools Inc."). A fork may
  reuse, modify and redistribute the code, as long as it keeps the copyright and permission notice
  (and the bundled `third-party-licenses/` notices) in copies.
- `TRADEMARK.md` says MIT covers **code only**. The names "T3 Code", "T3 Connect" and "T3 Tools",
  the T3 wordmark, logos, icons (`assets/`) and trade dress are **not** licensed. A published fork
  must:
  - use its own branding, replacing the name, logos and icons;
  - state prominently that it is unofficial and not affiliated with T3 Tools;
  - limit references to plain-text, factual attribution (for example "An unofficial fork based on
    the T3 Code source code").
- For the Mirt fork, that means rebranding before any public build: the app name, icons, the
  marketing app, store listings, and the `t3` CLI/package name. Official T3 domains and endpoints
  (the T3 Connect relay, the `app.t3.codes` origin) must not be presented as Mirt's own.

## How T3 Code is structured (what matters here)

- **One server per machine.** In T3's vocabulary this is an "environment". `apps/server` is a Node
  server that owns provider processes, terminals, git, checkpoints and durable state.
- **Clients never run agents.** Web, desktop (Electron, which bundles the server) and mobile (React
  Native) talk to it over **Effect RPC on a WebSocket (`/ws`, JSON serialization)**.
  `packages/client-runtime` owns the connections, reconnects and cached projections.
  `packages/contracts` is the typed wire boundary, written with Effect Schema.
- **Event-sourced orchestration ("orchestration V2").** Clients send commands with
  `orchestration.dispatchCommand`. The orchestrator decides events, and the server commits events,
  projections and outbox effects in one transaction. Clients follow
  `orchestration.subscribeShell` / `subscribeThread` and read projections such as
  `getThreadProjection`.
- **Domain model.** Environment → **project** (workspace root, optionally across several folders)
  → **thread**, which is a durable conversation and may run in a **worktree** → **runs/turns**
  (statuses `preparing, queued, starting, running, waiting, completed, interrupted, failed,
  cancelled, rolled_back`) → **turn items**, also called nodes. Item types include:
  - messages: `user_message`, `assistant_message` (with a `streaming` flag), `reasoning`
  - planning: `proposed_plan`, `todo_list`
  - interaction: `user_input_request`, `approval_request`
  - tool work: `file_change`, `command_execution`, `file_search`, `web_search`, `dynamic_tool`,
    `subagent`
  - lifecycle: `checkpoint`, `error`, `handoff`, `fork`, `compaction`, `system_notice`
- **Providers.** Each provider is a driver in `packages/provider-<name>`. It implements
  `ProviderAdapterV2`: `openSession`, `getCapabilities`, `ensureThread`/`resumeThread`,
  `startTurn`, `steerTurn`, `interruptTurn`, `respondToRuntimeRequest`, `readThreadSnapshot`,
  `rollbackThread` and `forkThread`. It also emits a stream of events: `provider_session.updated`,
  `provider_thread.updated`, `provider_turn.updated`, `turn_item.updated`, `message.updated`,
  `runtime_request.updated`, `command_output.delta`, `plan.updated` and `turn.terminal`. The
  orchestrator and clients rely on declared **capabilities**, never on provider names, and T3's
  guidelines say an adapter should turn off any capability the provider lacks.
- **Turn input.** It carries the user message, `modelSelection`, a `runtimePolicy` (permission
  mode) and an optional **`appContext`** (keyed text notes with `updatedAt`).
- **T3 already does context handoff.** When a thread switches provider, T3 emits
  `thread.provider-switched` and chooses a context-transfer strategy: `native_fork`,
  `portable_context`, `delta_context`, `fork_delta_context` or `checkpoint_context`. The handoff
  budget is 16k tokens by default (`T3CODE_CONTEXT_HANDOFF_TOKEN_CAP`). This overlaps with Mirt's
  core feature (see "Risks" below).
- **Auth.** Scoped sessions (bearer, DPoP or cookies), pairing links, short-lived WebSocket tickets
  so long-lived tokens never appear in URLs, and per-RPC scope checks.

## (a) How a fork should consume Mirt

| Option                                                | Description                                                                                                                                                                                                                   | Verdict          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| **A. Mirt as a provider driver in the fork's server** | Add a `provider-mirt` package that implements `ProviderAdapterV2` by calling Mirt's REST API and following its SSE stream, server to server on loopback. A T3 thread maps to a Mirt session and a T3 run maps to a Mirt task. | **Recommended**  |
| B. Web client talks to Mirt directly                  | Replace `client-runtime`'s RPC, subscriptions and projections with calls to the Mirt REST/SSE API.                                                                                                                            | Rejected for now |
| C. Mirt replaces the fork's server                    | Re-implement T3's server surface (RPC, auth, projections, remote access) in Mirt.                                                                                                                                             | Rejected         |

**Why A:**

1. **It is the extension point T3 was designed around.** Providers are already isolated behind
   `ProviderAdapterV2` and capability flags. Every surface — web, desktop, mobile, remote access,
   pairing and auth — keeps working unchanged, because clients only talk to the T3 server.
2. **The smallest fork diff.** One new package plus registration and branding keeps rebasing onto
   upstream T3 cheap. B and C would rewrite the most actively developed parts of T3
   (`client-runtime`, `ws.ts`, orchestration), so the fork would diverge almost immediately.
3. **Security stays simple.** Mirt's bearer token never reaches a browser, there is no CORS, and
   Mirt keeps binding to 127.0.0.1. T3's own auth handles remote clients.
4. **Mirt stays frontend-agnostic.** Its API remains a plain local contract (OpenAPI below) that
   any other client can also use.

**Costs of A:**

- State is duplicated. T3 keeps its thread projection and Mirt keeps sessions, tasks and events.
  The driver stores the id mapping: T3 thread ↔ Mirt session id (as the provider thread's native
  id), and run ↔ task id.
- Features Mirt lacks have to be declared off (see the gaps below), which degrades parts of the UI
  until Mirt adds them.

**Driver sketch** _(inference)_:

- **Catalog.** `getCapabilities` and the model catalog come from `GET /v1/agents`. Model ids are
  `<agentId>/<model>`, for example `claude-code/sonnet`.
- **Sessions.** `ensureThread` creates a Mirt session (`POST /v1/projects/:id/sessions`), creating
  the Mirt project from the T3 project's workspace root if it does not exist yet.
- **Turns.**
  - `startTurn`: `POST /v1/sessions/:id/tasks` with `{ prompt, agentId, model }`.
  - `interruptTurn`: `POST /v1/tasks/:id/cancel`.
  - Events: one SSE subscription per session (`GET /v1/events?sessionId=…`, resumable with
    `Last-Event-ID`), translated as in table (c).
- **Capabilities to declare off** (until the matching TODO below lands): steering, rollback,
  native fork, approvals, plan mode and subagents.

## (b) Concept mapping: T3 → Mirt

| T3 concept                                                       | Mirt concept                                                                              | Gap / note                                                                                 |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Environment (one server)                                         | One `mirtd` daemon per machine (127.0.0.1:4317), next to the fork's server                | Mirt has no remote access of its own. The fork server provides it.                         |
| Project / workspace root                                         | `Project.rootPath`                                                                        | **Gap:** multi-folder projects                                                             |
| Worktree                                                         | none (agents run in the project root)                                                     | **Gap:** per-session working directory or git worktree                                     |
| Thread                                                           | `Session` (title ↔ title)                                                                 | Archive, pin, settle, snooze, tags and unread stay T3-only UI state                        |
| Run / turn                                                       | `Task`                                                                                    | Status mapping below. **Gap:** queue reorder/edit, steering                                |
| `user_message`                                                   | `task.prompt`                                                                             | **Gap:** attachments                                                                       |
| `assistant_message`                                              | `agent.message`                                                                           | **Gap:** no streaming deltas, no message id                                                |
| `reasoning`                                                      | none (Claude thinking blocks are dropped)                                                 | **Gap** (could be opt-in)                                                                  |
| `command_execution`, `file_search`, `web_search`, `dynamic_tool` | `agent.tool_call` + `agent.tool_result` (paired by `callId`)                              | Mirt is generic, so the driver classifies items by tool name. **Gap:** live command output |
| `file_change`                                                    | `agent.file_change` (path, action; only after the edit succeeded)                         | **Gap:** no diff or patch content                                                          |
| Checkpoints, turn/thread diffs, rollback                         | none                                                                                      | **Gap**                                                                                    |
| `approval_request`, runtime requests, `user_input_request`       | none (Claude runs with `-p` and a permission-mode passthrough)                            | **Gap:** the biggest one for an interactive UI                                             |
| Runtime mode (permission policy)                                 | `MIRT_CLAUDE_PERMISSION_MODE` (global)                                                    | **Gap:** per task or session                                                               |
| Interaction mode (plan), `proposed_plan`, `todo_list`            | none                                                                                      | **Gap**                                                                                    |
| Provider / driver / provider instance                            | `AgentAdapter` (`agentId`)                                                                | One instance per adapter; no multi-account support                                         |
| Model selection                                                  | `task.model` (free-form; suggestions in `capabilities.models`)                            |                                                                                            |
| Provider session / native thread                                 | `task.agentSessionId` (per task)                                                          | **Gap:** native resume across tasks                                                        |
| Context transfer (`portable_context`…), `appContext`             | `ContextBundle`, built per task and auditable via `/v1/tasks/:id/context`; project memory | Overlapping features. Use one per thread (see "Risks")                                     |
| Subagents, background work                                       | none                                                                                      | **Gap**                                                                                    |
| Usage / token accounting                                         | `agent.done.usage`, `costUsd`                                                             | **Gap:** usage-limit error classification                                                  |
| Orchestration events and projections                             | Flat persisted event log (`seq`) + SSE + REST reads                                       | Adequate for a driver: T3 builds its own projections                                       |
| Scoped auth, pairing, DPoP                                       | One local bearer token                                                                    | Fine for loopback server-to-server                                                         |

Run status mapping:

| Mirt task                                 | T3 run        |
| ----------------------------------------- | ------------- |
| `queued`                                  | `queued`      |
| `running` (until `agent.status: started`) | `starting`    |
| `running` (after `agent.status: started`) | `running`     |
| `succeeded`                               | `completed`   |
| `failed`                                  | `failed`      |
| `cancelled` with `startedAt = null`       | `cancelled`   |
| `cancelled` after start                   | `interrupted` |

T3's `preparing`, `waiting` and `rolled_back` have no Mirt equivalent.

## (c) Mirt events → what a T3-style UI needs

| Mirt event (`docs/api.md`)                         | T3-side translation in the driver _(inference)_                                                                                                                                                                                                |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task.status` `queued`                             | run queued (queue position = order in the session)                                                                                                                                                                                             |
| `task.status` `running`                            | `provider_turn.updated` (turn opened, startup phase)                                                                                                                                                                                           |
| `agent.status` `started` `{agentSessionId, model}` | `provider_session.updated` / `provider_thread.updated` (native ref); ends the startup phase                                                                                                                                                    |
| `agent.message`                                    | `turn_item.updated` → `assistant_message` (`streaming: false`), `message.updated`                                                                                                                                                              |
| `agent.tool_call`                                  | `turn_item.updated` by tool name: `Bash` → `command_execution`; `Grep`/`Glob` → `file_search`; `WebSearch`/`WebFetch` → `web_search`; `Edit`/`Write`/`MultiEdit` → `file_change` (pending); anything else → `dynamic_tool`; status in progress |
| `agent.tool_result`                                | Same item (by `callId`) → completed or failed (`isError`); output attached                                                                                                                                                                     |
| `agent.file_change`                                | `file_change` item paths (no diff yet)                                                                                                                                                                                                         |
| `agent.error` (`fatal: false`)                     | `system_notice`                                                                                                                                                                                                                                |
| `agent.error` (`fatal: true`)                      | `error` item, then `turn.terminal` failed                                                                                                                                                                                                      |
| `agent.done`                                       | `turn.terminal` completed, with usage; `isError` → failed                                                                                                                                                                                      |
| `task.status` `cancelled`                          | `turn.terminal` interrupted or cancelled                                                                                                                                                                                                       |
| `project.*`, `session.*` notifications             | Not needed by the driver (T3 owns its threads)                                                                                                                                                                                                 |
| `memory.changed`                                   | Refreshes an optional Mirt memory panel                                                                                                                                                                                                        |

**Missing for a full T3 UI** (needed in roughly this order):

- streaming text deltas
- approval and user-input requests
- live command output
- diffs and checkpoints
- reasoning
- plan and todo items
- subagents
- usage-limit classification

## (d) Backend changes that would ease the integration

**Done in this PR (cheap, low-risk):**

- **OpenAPI 3.1 description** of every route, with JSON Schemas for all resources and the event
  union (`PersistedEvent` / `NotificationEvent`, discriminated on `type`).
  - It is generated from the same zod schemas the server validates with, plus response schemas
    (`src/api/resources.ts`) that are compile-time checked against the TypeScript domain types.
  - It is served at `GET /v1/openapi.json` and committed as `docs/openapi.json` (`npm run schema`).
  - Tests check that the spec covers exactly the served routes, that every `$ref` resolves, that the
    committed file is current, and that real responses and SSE events validate against it.
  - The fork can generate its client types from it.
- **Consistent event pagination.** `GET /v1/sessions/:id/events` and `GET /v1/tasks/:id/events`
  return `{ events, nextAfter, hasMore }`; pass `after=nextAfter` for the next page.

**TODO, priority 1 (needed for a usable driver):**

1. **Streaming deltas.** Run Claude with `--include-partial-messages` and emit an
   `agent.message_delta` event with `{ messageId, text }`. Give `agent.message` a stable
   `messageId`.
2. **Item-shaped projection.** Add stable item ids and a projection endpoint
   (`GET /v1/sessions/:id/items`) that pairs tool calls with their results and classifies tools as
   command, search, web, edit or other, so every client does not have to re-derive it.
3. **Approvals and permission requests.** Add an `agent.permission_request` event and an endpoint to
   answer it (`POST /v1/tasks/:id/requests/:requestId`), backed by ACP `session/request_permission`
   or Claude's `--permission-prompt-tool`. Pass native option ids through unchanged. Until this
   exists, report `approvals: false` honestly.
4. **Per-task permission mode.** Accept `permissionMode` (runtime policy) on task creation, and
   expose only the modes each adapter enforces natively.
5. **Idempotent task creation.** Accept a `clientRequestId` so the driver can retry after a
   reconnect without creating duplicate tasks.
6. **Opt-in reasoning events.**

**TODO, priority 2:**

7. A per-session working directory or **git worktree**, plus a git info endpoint (branch, dirty
   state).
8. Per-task file **diffs** (snapshots or `git diff`), and later checkpoints.
9. **Native resume** when the same agent runs consecutive tasks (`agentSessionId` is already
   recorded).
10. Cursor pagination for project, session and task lists. Only event lists are paginated today.
11. Usage-limit error classification, queue reorder/edit, steering, subagent events.
12. An automatic session title from the first prompt. This is low priority because T3 titles its
    own threads.

**Not needed with option A** (only if a browser ever talks to Mirt directly, option B):

- A WebSocket transport. SSE works well for a server-to-server client.
- Short-lived stream tickets instead of `?token=`.
- A CORS allowlist. This already exists (`MIRT_ALLOWED_ORIGINS`).

## Risks and open questions

- **Two context-handoff mechanisms.** _(inference)_ If the fork also switches T3 provider instances
  inside one thread, T3's `portable_context` handoff would stack on top of Mirt's bundle. Mirt-backed
  threads should use a single T3 provider instance ("Mirt") and switch agents through model
  selection (`claude-code/sonnet` → `codex/…`). This needs checking in a prototype: does a
  model-only change within one instance trigger a T3 context transfer?
- **Which side owns memory.** T3 passes `appContext` notes to providers. Mirt builds its own bundle
  with project memory. The driver should not send both. A Mirt memory panel in the fork would call
  Mirt (through the fork server) rather than T3 settings.
- **Upstream policy vs. fork policy.** T3's guidelines reserve dedicated drivers for maintainer
  decisions and prefer ACP for third-party agents. That governs upstream contributions, not a fork.
  Even so, `provider-mirt` should follow T3's honest-capabilities rules so the UI degrades cleanly.
- **Process ownership.** Mirt, not the fork's server, spawns the agent CLIs. The fork's own native
  providers should be disabled or hidden in the Mirt build, so the same agent cannot run outside
  Mirt's memory and queue.
