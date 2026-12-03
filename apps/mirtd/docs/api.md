# Mirt local API (v1)

This is the frontend-agnostic contract of the Mirt backend: a JSON REST API plus
a Server-Sent Events (SSE) stream. Source: `src/api/routes.ts`, with validation
schemas in `src/api/schemas.ts`.

A machine-readable **OpenAPI 3.1** description, with JSON Schemas for every
resource and event, is served at `GET /v1/openapi.json` and committed as
[`openapi.json`](./openapi.json). Regenerate the file with `vp run --filter mirtd schema`; a
test fails if it is stale. It is generated from the same zod schemas that
validate requests (`src/api/schemas.ts`) and describe responses
(`src/api/resources.ts`).

## Basics

- **Base URL:** `http://127.0.0.1:4317`. Set `MIRT_HOST` / `MIRT_PORT` or pass
  `mirtd serve --port N` to change it.
- **Auth:** every `/v1/*` request needs `Authorization: Bearer <token>`. Auth is
  checked before the path is resolved or decoded, so unauthenticated requests
  always get `401`, whatever the path. The
  token is generated on first run in `~/.mirt/token` (mode 0600). Print it with
  `mirtd token`. Only `GET /v1/events` also accepts `?token=<token>`, because
  browser `EventSource` cannot set headers.
- **Host guard:** the whole `Host` header must parse strictly as `name[:port]` or
  `[ipv6][:port]`, with port ≤ 65535. The name must be `127.0.0.1`, `localhost`
  or `[::1]`, or appear in `MIRT_ALLOWED_HOSTS`. Anything else gets `403
  forbidden_host`.
- **CORS:** a request that carries an `Origin` header is refused (`403
  forbidden_origin`) unless the origin is listed in `MIRT_ALLOWED_ORIGINS`.
  Allowed origins get CORS headers and preflight responses.
- **Bodies:** `Content-Type: application/json`, at most 1 MiB. Unknown fields
  are rejected.
- **IDs:** prefixed strings: `prj_…`, `ses_…`, `tsk_…`, `mem_…`, `evt_…`.
  Timestamps are ISO-8601 UTC strings.
- **Errors:** `{ "error": { "code": string, "message": string, "details"?: any } }`

| status  | code                                                                                                                                                                              |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400     | `invalid_request` (zod issues in `details`, malformed percent-encoding or request target), `invalid_json`, `invalid_root_path`, `dispatch_error` (unknown or unimplemented agent) |
| 401     | `unauthorized`                                                                                                                                                                    |
| 403     | `forbidden_host`, `forbidden_origin`                                                                                                                                              |
| 404     | `not_found`                                                                                                                                                                       |
| 405     | `method_not_allowed`                                                                                                                                                              |
| 409     | `conflict` (deleting a session or project with queued/running tasks)                                                                                                              |
| 413/415 | `payload_too_large`, `unsupported_media_type`                                                                                                                                     |

## Resources

```ts
Project  { id, name, rootPath, createdAt, updatedAt }
Session  { id, projectId, title, createdAt, updatedAt }
Task     { id, sessionId, projectId, prompt, agentId, model: string|null,
           status: 'queued'|'running'|'succeeded'|'failed'|'cancelled',
           result: string|null, error: string|null, agentSessionId: string|null,
           createdAt, startedAt: string|null, finishedAt: string|null }
MemoryEntry { id, projectId, sessionId: string|null,
              kind: 'fact'|'decision'|'note'|'summary', content, tags: string[],
              source: 'user'|'agent'|'system', pinned: boolean, createdAt, updatedAt }
FileSummary { path, lastAction: 'read'|'write'|'edit'|'create'|'delete'|'unknown',
              touchCount, lastTouchedAt }
AgentInfo { id, displayName,
            capabilities: { transport: 'mock'|'cli'|'acp', implemented, streaming, cancel,
                            toolCalls, fileEvents, resume, models: string[] },
            availability: { available, path?, version?, reason? } }
```

`ContextBundle` (handoff format v1) is defined in `src/context/bundle.ts` and
explained in [architecture.md](./architecture.md#context-handoff).

## Endpoints

| method | path                               | body / query                                                                                                 | response                                                                                       |
| ------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| GET    | `/health` _(no auth)_              |                                                                                                              | `{ ok: true, name: "mirt", apiVersion: 1 }`                                                    |
| GET    | `/v1/openapi.json`                 |                                                                                                              | OpenAPI 3.1 document                                                                           |
| GET    | `/v1/agents`                       |                                                                                                              | `{ agents: AgentInfo[] }`                                                                      |
| GET    | `/v1/projects`                     |                                                                                                              | `{ projects: Project[] }`                                                                      |
| POST   | `/v1/projects`                     | `{ name, rootPath }` (absolute path to an existing dir)                                                      | `201 Project`                                                                                  |
| GET    | `/v1/projects/:projectId`          |                                                                                                              | `Project`                                                                                      |
| PATCH  | `/v1/projects/:projectId`          | `{ name?, rootPath? }`                                                                                       | `Project`                                                                                      |
| DELETE | `/v1/projects/:projectId`          |                                                                                                              | `204` (cascades; `409` if tasks are active)                                                    |
| GET    | `/v1/projects/:projectId/sessions` |                                                                                                              | `{ sessions: Session[] }`                                                                      |
| POST   | `/v1/projects/:projectId/sessions` | `{ title? }`                                                                                                 | `201 Session`                                                                                  |
| GET    | `/v1/sessions/:sessionId`          |                                                                                                              | `Session`                                                                                      |
| PATCH  | `/v1/sessions/:sessionId`          | `{ title }`                                                                                                  | `Session`                                                                                      |
| DELETE | `/v1/sessions/:sessionId`          |                                                                                                              | `204` (`409` if tasks are active)                                                              |
| GET    | `/v1/sessions/:sessionId/tasks`    |                                                                                                              | `{ tasks: Task[] }` (creation order)                                                           |
| POST   | `/v1/sessions/:sessionId/tasks`    | `{ prompt, agentId, model? }` (`model` must not start with `-` or contain whitespace or control characters)  | `202 Task` (queued, or already running)                                                        |
| GET    | `/v1/sessions/:sessionId/events`   | `?after=<seq>&limit=<1..10000>` (non-negative integers; an empty value counts as absent; default limit 1000) | `EventPage` (session transcript)                                                               |
| GET    | `/v1/sessions/:sessionId/context`  | `?agentId=…&model=…&prompt=…`                                                                                | `{ bundle, rendered }`: preview of what the next task would receive (same limits as real runs) |
| GET    | `/v1/tasks/:taskId`                |                                                                                                              | `Task`                                                                                         |
| POST   | `/v1/tasks/:taskId/cancel`         |                                                                                                              | `Task` (`cancelled` once the agent has stopped)                                                |
| GET    | `/v1/tasks/:taskId/context`        |                                                                                                              | `{ bundle, rendered }`: exactly what the agent received (`404` before start)                   |
| GET    | `/v1/tasks/:taskId/events`         | `?after&limit`                                                                                               | `EventPage`                                                                                    |
| GET    | `/v1/projects/:projectId/memory`   | `?kind=…&q=<substring>`                                                                                      | `{ memory: MemoryEntry[] }` (pinned first, then newest)                                        |
| POST   | `/v1/projects/:projectId/memory`   | `{ kind, content, tags?, pinned?, source?, sessionId? }`                                                     | `201 MemoryEntry`                                                                              |
| GET    | `/v1/memory/:memoryId`             |                                                                                                              | `MemoryEntry`                                                                                  |
| PATCH  | `/v1/memory/:memoryId`             | `{ kind?, content?, tags?, pinned? }`                                                                        | `MemoryEntry`                                                                                  |
| DELETE | `/v1/memory/:memoryId`             |                                                                                                              | `204`                                                                                          |
| GET    | `/v1/projects/:projectId/files`    | `?sessionId=…`                                                                                               | `{ files: FileSummary[] }` (most recent first)                                                 |
| GET    | `/v1/events`                       | `?projectId&sessionId&taskId&after&token`                                                                    | SSE stream (see below)                                                                         |

### Pagination

The event lists return
`EventPage { events: Event[], nextAfter: number | null, hasMore: boolean }`,
ordered by `seq`. To get the next page, pass `after=<nextAfter>`, and repeat
while `hasMore` is true. `nextAfter` is `null` when the page is empty. Project,
session, task and memory lists are not paginated yet.

### Task lifecycle

`POST …/tasks` validates the agent: `400 dispatch_error` if it is unknown or
only a stub. The task then goes `queued → running → succeeded | failed |
cancelled`. Within a session, tasks run one at a time in FIFO order. Across
sessions, at most `MIRT_MAX_CONCURRENCY` (default 2) run at once. The context
bundle is built when the task **starts**, so a task queued behind another one
sees that task's outcome.

## Events

All events share one envelope:

```ts
Event {
  seq: number | null;   // persisted events: global, strictly increasing; notifications: null
  id: string;           // evt_…
  type: string;
  projectId: string;
  sessionId: string | null;
  taskId: string | null;
  data: object;
  createdAt: string;
}
```

Persisted, task-scoped types and their `data`:

| type                | data                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `task.status`       | `{ status, agentId, model, result, error }`                                                                              |
| `agent.status`      | `{ status, detail?, agentSessionId?, model? }` (e.g. `started`)                                                          |
| `agent.message`     | `{ role: 'assistant'\|'system', text }`                                                                                  |
| `agent.tool_call`   | `{ callId, name, input }`                                                                                                |
| `agent.tool_result` | `{ callId, output, isError }`                                                                                            |
| `agent.file_change` | `{ path, action }` (also written to the file index). Claude Code emits it only after the edit's `tool_result` succeeded. |
| `agent.error`       | `{ message, fatal }` (fatal errors fail the task)                                                                        |
| `agent.done`        | `{ result, isError?, costUsd?, usage? }`                                                                                 |

Live-only notifications (`seq: null`): `project.created`, `project.updated`,
`project.deleted` (`{ project }` or `{ projectId }`), `session.created`,
`session.updated` (`{ session }`), `session.deleted` (`{ sessionId }`), and `memory.changed` (`{ action:
'created'|'updated'|'deleted', entry }`).

### SSE stream: `GET /v1/events`

- Filters: `projectId`, `sessionId`, `taskId`. All are optional and combine
  with AND.
- Replay: pass `after=<seq>` or the standard `Last-Event-ID` header to receive
  every persisted event with a larger `seq` first, then live events with no gap.
  If both are present, **`Last-Event-ID` wins**: an `EventSource` opened with
  `?after=0` resumes from the last event it received on reconnect instead of
  replaying everything again. Pass `after=0` to get the full history. With
  neither (or an empty `after=`), the stream is live only. An invalid `after`
  gets `400`.
- Frames: `id: <seq>` (persisted events only), `event: <type>`,
  `data: <Event JSON>`. A `: ping` comment is sent every 15 s.

```
id: 42
event: agent.message
data: {"seq":42,"id":"evt_…","type":"agent.message","projectId":"prj_…","sessionId":"ses_…","taskId":"tsk_…","data":{"role":"assistant","text":"Done."},"createdAt":"…"}
```

## Example

```sh
TOKEN=$(mirtd token 2>/dev/null)
H="authorization: Bearer $TOKEN"
P=$(curl -s -H "$H" -H 'content-type: application/json' \
      -d '{"name":"demo","rootPath":"'"$PWD"'"}' localhost:4317/v1/projects | jq -r .id)
S=$(curl -s -H "$H" -H 'content-type: application/json' -d '{"title":"try"}' \
      localhost:4317/v1/projects/$P/sessions | jq -r .id)
curl -N -H "$H" "localhost:4317/v1/events?sessionId=$S" &       # watch live
curl -s -H "$H" -H 'content-type: application/json' \
      -d '{"prompt":"Explain this repo","agentId":"mock"}' localhost:4317/v1/sessions/$S/tasks
curl -s -H "$H" -H 'content-type: application/json' \
      -d '{"prompt":"Now add tests","agentId":"claude-code","model":"sonnet"}' localhost:4317/v1/sessions/$S/tasks
```
