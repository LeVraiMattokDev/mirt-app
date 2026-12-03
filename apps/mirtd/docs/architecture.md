# Mirt backend architecture

Mirt is an **orchestrator**, not an agent harness. It never runs an LLM loop
itself: it dispatches tasks to existing coding agents (Claude Code, Codex,
Gemini CLI, Cursor Agent, OpenCode, ACP agents…) and keeps a shared,
per-project memory, file index and session history at the center, so switching
agent or model mid-session loses nothing.

This document describes the backend core. There is deliberately no UI here; a
frontend will plug into the local API described in [`api.md`](./api.md).

## Stack

- **TypeScript (strict, ESM) on Node ≥ 22.13 LTS** (developed on Node 24).
  Every agent we drive ships as a Node or native CLI. Node gives first-class
  child-process streaming, and keeping the core in TS means a future
  Electron/Tauri/web frontend can share the types.
- **Storage: Node's built-in `node:sqlite`.** A local SQLite file
  (`~/.mirt/mirt.db`) with no native addon to compile and no extra dependency.
  All storage access sits behind one `Store` class, so moving to
  `better-sqlite3` later only touches one file. The file runs in WAL mode with
  `synchronous = NORMAL`: every agent event is its own commit, and an fsync per
  commit capped the daemon at tens of events per second while blocking its event
  loop. A crash of mirtd loses nothing; an OS crash or power loss can drop the
  last commits but leaves the file consistent.
- **HTTP: plain `node:http`** with a ~60-line router. **Live streaming: SSE.**
  Neither needs a dependency, and SSE resumes naturally through `Last-Event-ID`.
- **Validation: `zod`**, the only runtime dependency. Tests run on the
  repository's vite-plus test runner, and development runs the TypeScript
  sources directly on Node's type stripping; the repository's native TypeScript
  compiler (`effect-tsgo tsrs`) type-checks and builds `dist/`.

## Components

```
            ┌──────────── HTTP API (127.0.0.1, bearer token) ────────────┐
            │  REST: projects · sessions · tasks · memory · agents · ctx  │
            │  SSE : /v1/events  (replay from seq + live)                 │
            └───────────────┬─────────────────────────────▲──────────────┘
                            │                             │
                     ┌──────▼──────┐   events      ┌──────┴──────┐
                     │ Dispatcher  ├──────────────►│  EventBus   │
                     │ (queue)     │               └──────▲──────┘
                     └──┬───────┬──┘                      │
          build bundle  │       │ run(input, signal)      │ persisted events
                 ┌──────▼──┐  ┌─▼──────────────┐   ┌──────┴──────┐
                 │ Context │  │ AgentRegistry  │   │    Store    │
                 │ builder │  │  mock · claude │   │  (SQLite)   │
                 └────┬────┘  │  stubs…        │   └─────────────┘
                      │       └───────┬────────┘
                      └─reads Store───┘ spawns agent CLIs (cwd = project root)
```

- **Store** (`src/storage`): schema migrations plus typed CRUD for every table.
- **EventBus** (`src/events`): an in-process pub/sub. Task events are persisted
  first, so they get a monotonically increasing `seq`, and are then published.
- **Context builder** (`src/context`): builds and renders the handoff bundle.
- **Agent adapters** (`src/agents`): normalize each agent into one contract.
- **Dispatcher** (`src/dispatch`): queues tasks, enforces concurrency, wires
  adapter events into the store, bus and file index, and handles cancellation.
- **API** (`src/api`): REST, SSE, auth and the Host-header guard, plus the
  OpenAPI 3.1 description (`openapi.ts`, generated from the zod request
  schemas and the response/event schemas in `resources.ts`).
- **CLI** (`src/cli.ts`): the `mirtd` daemon binary, with `mirtd serve`, `mirtd token`,
  `mirtd agents`. The name `mirt` belongs to the user-facing app (the T3 Code fork).
  The two commands are installed side by side, so the backend must not reuse it.

## Data model (SQLite)

| table       | key fields                                                                                                                 |
| ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| `projects`  | id, name, root_path (absolute workspace dir), timestamps                                                                   |
| `sessions`  | id, project_id, title, timestamps                                                                                          |
| `tasks`     | id, session_id, project_id, prompt, **agent_id, model**, status, result, error, agent_session_id, context_json, timestamps |
| `events`    | **seq** (autoinc), id, task_id, session_id, project_id, type, data_json, created_at                                        |
| `memory`    | id, project_id, session_id?, kind (fact/decision/note/summary), content, tags, source, pinned                              |
| `file_refs` | id, project_id, session_id, task_id, path, action (read/write/edit/create/delete/unknown)                                  |

Task status is one of `queued → running → succeeded | failed | cancelled`. The
session transcript is the ordered `events` of its tasks. Each task stores the
exact context bundle it was given (`context_json`), so any handoff can be audited.

## Context handoff

When a task **starts** (not when it is enqueued, so it sees the results of the
tasks that ran before it), the dispatcher calls `buildContextBundle()`:

```ts
interface ContextBundle {
  version: 1;
  project: { id; name; rootPath };
  session: { id; title };
  task: { id; prompt; agentId; model };
  previousAgent: { agentId; model } | null;  // set when the agent or model changed
  memory: { id; kind; content; tags; pinned; source }[]; // pinned first, then newest
  history: { taskId; agentId; model; status; prompt; result; files[]; finishedAt }[]; // oldest→newest
  files: { path; lastAction; touchCount; lastTouchedAt }[]; // session files, newest first
  truncated: { memory; history; files };  // how many items were dropped
}
```

Limits (max memory entries, history tasks, files, characters per result, total
characters) are explicit options; a limit of 0 means none of that item. The
`maxTotalChars` budget applies to the shared-context preamble only, never to
the current task prompt, so a long prompt cannot crowd out the handoff. Over
budget, the builder drops the oldest history first, then the oldest unpinned
memory. Tasks cancelled before they started are left out of history and do not
count as the "previous agent". `renderContextBundle()` turns the bundle into a deterministic
Markdown preamble inside `<mirt-context version="1">…</mirt-context>`, followed
by the current task. The preamble is agent-agnostic: every adapter receives both
the structured bundle and the rendered text, and CLI adapters send the text as
the prompt. Both functions are pure and covered by unit tests.

## Adapter contract

```ts
interface AgentAdapter {
  id: string;
  displayName: string;
  capabilities: {
    transport: "mock" | "cli" | "acp";
    implemented;
    streaming;
    cancel;
    toolCalls;
    fileEvents;
    resume;
    models: string[];
  };
  detect(): Promise<{ available; path?; version?; reason? }>;
  run(input: AgentRunInput, signal: AbortSignal): AsyncIterable<AgentEvent>;
}
```

Cancellation is an `AbortSignal`. `detect()` looks for the binary on `PATH` (or
at a configured path) and never throws.

CLI process lifecycle (`src/agents/process.ts`):

- Nothing is spawned for a task that is already aborted.
- On POSIX each agent runs in its own process group, so stopping it also stops
  the tool subprocesses it started: `SIGTERM` to the group, then `SIGKILL` after
  `killGraceMs`.
- After the final result, the agent gets `exitGraceMs` to exit on its own
  before it is stopped.
- Once the main process has exited, Mirt reads stdout for at most `drainMs`
  more, so a leftover grandchild holding the pipe cannot hang the task.
- When a task ends, any process still in its group is stopped. Agent processes
  never outlive their task.
- An adapter's iterator only completes once its process tree is gone.
  `Dispatcher.cancel()`, the release of the session slot and `stop()` all wait
  for that, so a session never has two agent processes alive at once.

Normalized `AgentEvent` kinds are `message`, `tool_call`, `tool_result`,
`file_change`, `status`, `error` and `done`. Adapters in this PR:

- `mock`: deterministic and scriptable through prompt directives. Used in tests
  and dev.
- `claude-code`: spawns `claude -p --output-format stream-json --verbose`, sends
  the prompt on stdin and parses the JSONL stream (`system/init`, `assistant`
  text and `tool_use`, `user` `tool_result`, `result`). It derives
  `file_change` from Edit/Write/MultiEdit/NotebookEdit tool calls, once their
  `tool_result` has succeeded. Models are passed as `--model=<id>`, and the API
  rejects ids that start with `-` or contain whitespace or control characters.
- `codex`, `gemini-cli`, `cursor-agent`, `opencode`: stubs that detect their
  binary but report `implemented: false`.

## Events

Persisted envelope: `{ seq, id, taskId, sessionId, projectId, type, data, createdAt }`.
Types: `task.status` plus `agent.message`, `agent.tool_call`,
`agent.tool_result`, `agent.file_change`, `agent.status`, `agent.error` and
`agent.done`. The bus also broadcasts non-persisted notifications
(`project.*`, `session.*`, `memory.changed`) with no `seq`. The SSE endpoint
replays persisted events after `Last-Event-ID` (which takes precedence) or
`?after=`, then streams live events.

## Dispatch

- At most one running task per session, and at most `maxConcurrency` running
  tasks overall (default 2). Inside a session, tasks run FIFO.
- `cancel(taskId)`: a queued task is cancelled immediately; a running one is
  aborted through its signal and ends as `cancelled`.
- On startup, tasks left `running` by a crash are marked `failed (interrupted)`,
  and queued tasks resume.

## Security

- The server binds to **127.0.0.1** by default. A non-loopback host has to be
  set explicitly and triggers a warning.
- Every `/v1` route needs `Authorization: Bearer <token>`. The token is 32
  random bytes, created on first run in `~/.mirt/token` with mode 0600 (you can
  override the location with `MIRT_HOME` or the value with `MIRT_TOKEN`), and
  compared in constant time. SSE also accepts `?token=` because browser
  `EventSource` cannot set headers.
- A **Host-header allowlist** (`127.0.0.1`, `localhost`, `[::1]`; the whole
  header is parsed strictly) blocks DNS rebinding. No CORS headers are sent
  unless origins are configured.
- Auth runs before routing or path decoding. Malformed paths get `400`, never
  `500`.
- Agents run with the privileges of the user who runs Mirt, in the project
  root. Mirt does not sandbox them. Permission modes are passed through per
  adapter (for example `MIRT_CLAUDE_PERMISSION_MODE`).

## Non-goals and TODOs

- Not a harness: no LLM calls, no tool execution of its own.
- No UI in this package: the frontend is the Mirt app in the same repository (a rebranded
  fork of T3 Code), which talks to mirtd through this API from `packages/provider-mirt`
  (see `frontend-integration-t3-fork.md`). No multi-user support, remote access or auth
  beyond the local token.
- TODO: ACP client adapter; real Codex, Gemini, Cursor and OpenCode adapters;
  native session resume when the same agent runs consecutively
  (`agent_session_id` is already recorded).
- TODO: file snapshots and diffs per task, and git integration (worktrees).
- TODO: persist agent process-group ids so a restarted Mirt can kill agents left
  running by a crash. Today such tasks are only marked `failed (interrupted)`.
- TODO: automatic memory extraction or summarization, and embeddings for
  semantic memory retrieval. Retrieval today is recency plus pinning.
- TODO: tool-permission prompts relayed to the UI; per-project agent defaults;
  retention and compaction of old events.
- TODO: the frontend-integration items listed in
  [frontend-integration-t3-fork.md](./frontend-integration-t3-fork.md#d-backend-changes-that-would-ease-the-integration):
  streaming deltas, an item projection, approvals, per-task permission mode,
  idempotent task creation, and list pagination.
