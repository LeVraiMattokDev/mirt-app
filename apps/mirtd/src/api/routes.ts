import { stat } from "node:fs/promises";
import { buildContextBundle, renderContextBundle, type ContextBundle } from "../context/bundle.ts";
import { ConflictError } from "../core/util.ts";
import type { MirtEvent } from "../events/types.ts";
import { buildOpenApi } from "./openapi.ts";
import { HttpError, Reply, type RequestContext, type Route } from "./types.ts";
import {
  ContextPreviewQuery,
  CreateMemoryBody,
  CreateProjectBody,
  CreateSessionBody,
  CreateTaskBody,
  EventsQuery,
  ListMemoryQuery,
  parseCursor,
  StreamQuery,
  UpdateMemoryBody,
  UpdateProjectBody,
  UpdateSessionBody,
} from "./schemas.ts";

const q = (ctx: RequestContext) => Object.fromEntries(ctx.query.entries());

async function assertDirectory(path: string): Promise<void> {
  const s = await stat(path).catch(() => null);
  if (!s?.isDirectory())
    throw new HttpError(400, "invalid_root_path", `rootPath is not an existing directory: ${path}`);
}

function assertNoActiveTasks(ctx: RequestContext, sessionIds: string[], what: string): void {
  for (const sid of sessionIds) {
    if (
      ctx.core.store.listTasks(sid).some((t) => t.status === "queued" || t.status === "running")
    ) {
      throw new ConflictError(`${what} has queued or running tasks; cancel them first`);
    }
  }
}

/** One page of persisted events, ordered by seq. `nextAfter` is the cursor for the next page. */
function eventPage(
  ctx: RequestContext,
  scope: { sessionId?: string; taskId?: string },
  query: { after?: number | undefined; limit?: number | undefined },
) {
  const limit = query.limit ?? DEFAULT_EVENT_PAGE;
  const rows = ctx.core.store.listEvents({ ...scope, afterSeq: query.after, limit: limit + 1 });
  const events = rows.slice(0, limit);
  return { events, nextAfter: events.at(-1)?.seq ?? null, hasMore: rows.length > limit };
}

const DEFAULT_EVENT_PAGE = 1000;

function contextResponse(bundle: ContextBundle) {
  return { bundle, rendered: renderContextBundle(bundle) };
}

/** Server-Sent Events: optional replay of persisted events after `after`/Last-Event-ID, then live. */
function streamEvents(ctx: RequestContext): undefined {
  const query = StreamQuery.parse(q(ctx));
  const { req, res, core } = ctx;
  const filter = { projectId: query.projectId, sessionId: query.sessionId, taskId: query.taskId };
  // On reconnect, EventSource re-sends the original URL (including `?after=`) plus Last-Event-ID:
  // the header is the newer cursor, so it wins; otherwise a reconnect would replay everything again.
  const after = parseCursor(req.headers["last-event-id"]) ?? query.after;

  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  res.write(": connected\n\n");

  const send = (ev: MirtEvent) => {
    res.write(
      `${ev.seq !== null ? `id: ${ev.seq}\n` : ""}event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`,
    );
  };

  // Replay and subscribe synchronously: the store and the bus are synchronous, so no event can
  // slip between the end of the replay and the subscription.
  if (after !== undefined) {
    let cursor = after;
    for (;;) {
      const page = core.store.listEvents({ ...filter, afterSeq: cursor, limit: 1000 });
      for (const ev of page) send(ev);
      if (page.length < 1000) break;
      cursor = page.at(-1)!.seq;
    }
  }
  const unsubscribe = core.bus.subscribe(send, filter);

  const heartbeat = setInterval(() => res.write(": ping\n\n"), 15_000);
  heartbeat.unref();
  const cleanup = () => {
    clearInterval(heartbeat);
    unsubscribe();
  };
  req.on("close", cleanup);
  res.on("error", cleanup);
  return undefined;
}

export function buildRoutes(): Route[] {
  return [
    // ------------------------------------------------------------ agents
    // ------------------------------------------------------------ meta
    { method: "GET", path: "/v1/openapi.json", handler: () => buildOpenApi() },

    {
      method: "GET",
      path: "/v1/agents",
      handler: async ({ core }) => ({ agents: await core.registry.list() }),
    },

    // ------------------------------------------------------------ projects
    {
      method: "GET",
      path: "/v1/projects",
      handler: ({ core }) => ({ projects: core.store.listProjects() }),
    },
    {
      method: "POST",
      path: "/v1/projects",
      handler: async (ctx) => {
        const body = CreateProjectBody.parse(ctx.body);
        await assertDirectory(body.rootPath);
        const project = ctx.core.store.createProject(body);
        ctx.core.notify("project.created", project.id, { project });
        return new Reply(201, project);
      },
    },
    {
      method: "GET",
      path: "/v1/projects/:projectId",
      handler: ({ core, params }) => core.store.getProject(params.projectId!),
    },
    {
      method: "PATCH",
      path: "/v1/projects/:projectId",
      handler: async (ctx) => {
        const body = UpdateProjectBody.parse(ctx.body ?? {});
        if (body.rootPath) await assertDirectory(body.rootPath);
        const project = ctx.core.store.updateProject(ctx.params.projectId!, body);
        ctx.core.notify("project.updated", project.id, { project });
        return project;
      },
    },
    {
      method: "DELETE",
      path: "/v1/projects/:projectId",
      handler: (ctx) => {
        const id = ctx.params.projectId!;
        ctx.core.store.getProject(id);
        assertNoActiveTasks(
          ctx,
          ctx.core.store.listSessions(id).map((s) => s.id),
          "project",
        );
        ctx.core.store.deleteProject(id);
        ctx.core.notify("project.deleted", id, { projectId: id });
        return undefined;
      },
    },

    // ------------------------------------------------------------ sessions
    {
      method: "GET",
      path: "/v1/projects/:projectId/sessions",
      handler: ({ core, params }) => {
        core.store.getProject(params.projectId!);
        return { sessions: core.store.listSessions(params.projectId!) };
      },
    },
    {
      method: "POST",
      path: "/v1/projects/:projectId/sessions",
      handler: (ctx) => {
        const body = CreateSessionBody.parse(ctx.body ?? {});
        const session = ctx.core.store.createSession(
          ctx.params.projectId!,
          body.title ?? "Untitled session",
        );
        ctx.core.notify("session.created", session.projectId, { session }, session.id);
        return new Reply(201, session);
      },
    },
    {
      method: "GET",
      path: "/v1/sessions/:sessionId",
      handler: ({ core, params }) => core.store.getSession(params.sessionId!),
    },
    {
      method: "PATCH",
      path: "/v1/sessions/:sessionId",
      handler: (ctx) => {
        const session = ctx.core.store.updateSession(
          ctx.params.sessionId!,
          UpdateSessionBody.parse(ctx.body),
        );
        ctx.core.notify("session.updated", session.projectId, { session }, session.id);
        return session;
      },
    },
    {
      method: "DELETE",
      path: "/v1/sessions/:sessionId",
      handler: (ctx) => {
        const id = ctx.params.sessionId!;
        const session = ctx.core.store.getSession(id);
        assertNoActiveTasks(ctx, [id], "session");
        ctx.core.store.deleteSession(id);
        ctx.core.notify("session.deleted", session.projectId, { sessionId: id }, id);
        return undefined;
      },
    },
    {
      method: "GET",
      path: "/v1/sessions/:sessionId/events",
      handler: (ctx) => {
        ctx.core.store.getSession(ctx.params.sessionId!);
        const query = EventsQuery.parse(q(ctx));
        return eventPage(ctx, { sessionId: ctx.params.sessionId! }, query);
      },
    },
    {
      method: "GET",
      path: "/v1/sessions/:sessionId/context",
      handler: (ctx) => {
        const query = ContextPreviewQuery.parse(q(ctx));
        const bundle = buildContextBundle(
          ctx.core.store,
          {
            id: "preview",
            sessionId: ctx.params.sessionId!,
            prompt: query.prompt ?? "",
            agentId: query.agentId,
            model: query.model ?? null,
          },
          ctx.core.contextLimits,
        );
        return contextResponse(bundle);
      },
    },

    // ------------------------------------------------------------ tasks
    {
      method: "GET",
      path: "/v1/sessions/:sessionId/tasks",
      handler: ({ core, params }) => {
        core.store.getSession(params.sessionId!);
        return { tasks: core.store.listTasks(params.sessionId!) };
      },
    },
    {
      method: "POST",
      path: "/v1/sessions/:sessionId/tasks",
      handler: (ctx) => {
        const body = CreateTaskBody.parse(ctx.body);
        const task = ctx.core.dispatcher.enqueue({ sessionId: ctx.params.sessionId!, ...body });
        return new Reply(202, task);
      },
    },
    {
      method: "GET",
      path: "/v1/tasks/:taskId",
      handler: ({ core, params }) => core.store.getTask(params.taskId!),
    },
    {
      method: "POST",
      path: "/v1/tasks/:taskId/cancel",
      handler: ({ core, params }) => core.dispatcher.cancel(params.taskId!),
    },
    {
      method: "GET",
      path: "/v1/tasks/:taskId/context",
      handler: ({ core, params }) => {
        const bundle = core.store.getTaskContext(params.taskId!) as ContextBundle | null;
        if (!bundle)
          throw new HttpError(
            404,
            "not_found",
            "task has not started yet; no context bundle recorded",
          );
        return contextResponse(bundle);
      },
    },
    {
      method: "GET",
      path: "/v1/tasks/:taskId/events",
      handler: (ctx) => {
        ctx.core.store.getTask(ctx.params.taskId!);
        const query = EventsQuery.parse(q(ctx));
        return eventPage(ctx, { taskId: ctx.params.taskId! }, query);
      },
    },

    // ------------------------------------------------------------ memory
    {
      method: "GET",
      path: "/v1/projects/:projectId/memory",
      handler: (ctx) => {
        ctx.core.store.getProject(ctx.params.projectId!);
        const query = ListMemoryQuery.parse(q(ctx));
        return {
          memory: ctx.core.store.listMemory(ctx.params.projectId!, {
            kind: query.kind,
            query: query.q,
          }),
        };
      },
    },
    {
      method: "POST",
      path: "/v1/projects/:projectId/memory",
      handler: (ctx) => {
        const body = CreateMemoryBody.parse(ctx.body);
        if (body.sessionId) {
          const s = ctx.core.store.getSession(body.sessionId);
          if (s.projectId !== ctx.params.projectId)
            throw new HttpError(400, "invalid_request", "session belongs to another project");
        }
        const entry = ctx.core.store.addMemory({ projectId: ctx.params.projectId!, ...body });
        ctx.core.notify("memory.changed", entry.projectId, { action: "created", entry });
        return new Reply(201, entry);
      },
    },
    {
      method: "GET",
      path: "/v1/memory/:memoryId",
      handler: ({ core, params }) => core.store.getMemory(params.memoryId!),
    },
    {
      method: "PATCH",
      path: "/v1/memory/:memoryId",
      handler: (ctx) => {
        const entry = ctx.core.store.updateMemory(
          ctx.params.memoryId!,
          UpdateMemoryBody.parse(ctx.body ?? {}),
        );
        ctx.core.notify("memory.changed", entry.projectId, { action: "updated", entry });
        return entry;
      },
    },
    {
      method: "DELETE",
      path: "/v1/memory/:memoryId",
      handler: (ctx) => {
        const entry = ctx.core.store.deleteMemory(ctx.params.memoryId!);
        ctx.core.notify("memory.changed", entry.projectId, { action: "deleted", entry });
        return undefined;
      },
    },

    // ------------------------------------------------------------ files
    {
      method: "GET",
      path: "/v1/projects/:projectId/files",
      handler: (ctx) => {
        ctx.core.store.getProject(ctx.params.projectId!);
        const sessionId = ctx.query.get("sessionId") ?? undefined;
        return {
          files: ctx.core.store.listFileSummaries({ projectId: ctx.params.projectId!, sessionId }),
        };
      },
    },

    // ------------------------------------------------------------ live events
    { method: "GET", path: "/v1/events", handler: streamEvents, allowQueryToken: true },
  ];
}
