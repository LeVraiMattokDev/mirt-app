import { z } from "zod";
import {
  AgentInfoSchema,
  ContextBundleSchema,
  ContextResponseSchema,
  ErrorSchema,
  EventPageSchema,
  FileSummarySchema,
  HealthSchema,
  MemoryEntrySchema,
  MirtEventSchema,
  NotificationEventSchema,
  PersistedEventSchema,
  ProjectSchema,
  SessionSchema,
  TaskSchema,
} from "./resources.ts";
import {
  CreateMemoryBody,
  CreateProjectBody,
  CreateSessionBody,
  CreateTaskBody,
  UpdateMemoryBody,
  UpdateProjectBody,
  UpdateSessionBody,
} from "./schemas.ts";

/**
 * OpenAPI 3.1 description of the local API, generated from the same zod schemas the server uses
 * to validate requests (`schemas.ts`) and that tests use to check responses (`resources.ts`).
 * Served at `GET /v1/openapi.json`; `vp run --filter mirtd schema` writes `docs/openapi.json`.
 */

type JsonSchema = Record<string, unknown>;

const REF = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const listOf = (key: string, item: string): JsonSchema => ({
  type: "object",
  properties: { [key]: { type: "array", items: REF(item) } },
  required: [key],
  additionalProperties: false,
});

const RESPONSE_SCHEMAS = {
  Project: ProjectSchema,
  Session: SessionSchema,
  Task: TaskSchema,
  MemoryEntry: MemoryEntrySchema,
  FileSummary: FileSummarySchema,
  AgentInfo: AgentInfoSchema,
  ContextBundle: ContextBundleSchema,
  ContextResponse: ContextResponseSchema,
  PersistedEvent: PersistedEventSchema,
  NotificationEvent: NotificationEventSchema,
  Event: MirtEventSchema,
  EventPage: EventPageSchema,
  Error: ErrorSchema,
  Health: HealthSchema,
} as const;

const REQUEST_SCHEMAS = {
  CreateProjectBody,
  UpdateProjectBody,
  CreateSessionBody,
  UpdateSessionBody,
  CreateTaskBody,
  CreateMemoryBody,
  UpdateMemoryBody,
} as const;

type Method = "GET" | "POST" | "PATCH" | "DELETE";

interface QueryParam {
  name: string;
  description: string;
  schema: JsonSchema;
  required?: boolean;
}

interface Operation {
  method: Method;
  path: string;
  operationId: string;
  summary: string;
  tag: string;
  query?: QueryParam[];
  body?: keyof typeof REQUEST_SCHEMAS;
  /** status → component name, inline schema, or null (no body). */
  responses: Record<number, string | JsonSchema | null>;
  public?: boolean;
  sse?: boolean;
}

const uint = (description: string, extra: JsonSchema = {}): JsonSchema => ({
  type: "string",
  pattern: "^\\d{1,15}$",
  description,
  ...extra,
});
const AFTER: QueryParam = {
  name: "after",
  description: "Only events with `seq` greater than this cursor.",
  schema: uint("Non-negative integer; empty = absent"),
};
const LIMIT: QueryParam = {
  name: "limit",
  description: "Page size, 1..10000 (default 1000).",
  schema: uint("Integer between 1 and 10000"),
};

/** Every route of `routes.ts`, plus `/health`. Kept complete by a test. */
export const OPERATIONS: readonly Operation[] = [
  {
    method: "GET",
    path: "/health",
    operationId: "health",
    summary: "Liveness probe (no auth)",
    tag: "meta",
    public: true,
    responses: { 200: "Health" },
  },
  {
    method: "GET",
    path: "/v1/openapi.json",
    operationId: "getOpenApi",
    summary: "This document",
    tag: "meta",
    responses: { 200: { type: "object" } },
  },
  {
    method: "GET",
    path: "/v1/agents",
    operationId: "listAgents",
    summary: "Agent adapters with capabilities and availability",
    tag: "agents",
    responses: { 200: listOf("agents", "AgentInfo") },
  },

  {
    method: "GET",
    path: "/v1/projects",
    operationId: "listProjects",
    summary: "List projects",
    tag: "projects",
    responses: { 200: listOf("projects", "Project") },
  },
  {
    method: "POST",
    path: "/v1/projects",
    operationId: "createProject",
    summary: "Create a project (rootPath must be an existing directory)",
    tag: "projects",
    body: "CreateProjectBody",
    responses: { 201: "Project" },
  },
  {
    method: "GET",
    path: "/v1/projects/:projectId",
    operationId: "getProject",
    summary: "Get a project",
    tag: "projects",
    responses: { 200: "Project" },
  },
  {
    method: "PATCH",
    path: "/v1/projects/:projectId",
    operationId: "updateProject",
    summary: "Update a project",
    tag: "projects",
    body: "UpdateProjectBody",
    responses: { 200: "Project" },
  },
  {
    method: "DELETE",
    path: "/v1/projects/:projectId",
    operationId: "deleteProject",
    summary: "Delete a project and everything in it (409 if tasks are active)",
    tag: "projects",
    responses: { 204: null },
  },

  {
    method: "GET",
    path: "/v1/projects/:projectId/sessions",
    operationId: "listSessions",
    summary: "List sessions of a project",
    tag: "sessions",
    responses: { 200: listOf("sessions", "Session") },
  },
  {
    method: "POST",
    path: "/v1/projects/:projectId/sessions",
    operationId: "createSession",
    summary: "Create a session",
    tag: "sessions",
    body: "CreateSessionBody",
    responses: { 201: "Session" },
  },
  {
    method: "GET",
    path: "/v1/sessions/:sessionId",
    operationId: "getSession",
    summary: "Get a session",
    tag: "sessions",
    responses: { 200: "Session" },
  },
  {
    method: "PATCH",
    path: "/v1/sessions/:sessionId",
    operationId: "updateSession",
    summary: "Rename a session",
    tag: "sessions",
    body: "UpdateSessionBody",
    responses: { 200: "Session" },
  },
  {
    method: "DELETE",
    path: "/v1/sessions/:sessionId",
    operationId: "deleteSession",
    summary: "Delete a session (409 if tasks are active)",
    tag: "sessions",
    responses: { 204: null },
  },
  {
    method: "GET",
    path: "/v1/sessions/:sessionId/events",
    operationId: "listSessionEvents",
    summary: "Session transcript (persisted events), paginated by seq",
    tag: "events",
    query: [AFTER, LIMIT],
    responses: { 200: "EventPage" },
  },
  {
    method: "GET",
    path: "/v1/sessions/:sessionId/context",
    operationId: "previewContext",
    summary: "Preview the handoff bundle the next task would receive",
    tag: "context",
    query: [
      {
        name: "agentId",
        description: "Agent that would run the task",
        schema: { type: "string" },
        required: true,
      },
      { name: "model", description: "Model that would be requested", schema: { type: "string" } },
      {
        name: "prompt",
        description: "Prompt of the hypothetical task",
        schema: { type: "string" },
      },
    ],
    responses: { 200: "ContextResponse" },
  },

  {
    method: "GET",
    path: "/v1/sessions/:sessionId/tasks",
    operationId: "listTasks",
    summary: "Tasks of a session in creation order",
    tag: "tasks",
    responses: { 200: listOf("tasks", "Task") },
  },
  {
    method: "POST",
    path: "/v1/sessions/:sessionId/tasks",
    operationId: "createTask",
    summary: "Queue a task on an agent",
    tag: "tasks",
    body: "CreateTaskBody",
    responses: { 202: "Task" },
  },
  {
    method: "GET",
    path: "/v1/tasks/:taskId",
    operationId: "getTask",
    summary: "Get a task",
    tag: "tasks",
    responses: { 200: "Task" },
  },
  {
    method: "POST",
    path: "/v1/tasks/:taskId/cancel",
    operationId: "cancelTask",
    summary: "Cancel a queued or running task (resolves once the agent stopped)",
    tag: "tasks",
    responses: { 200: "Task" },
  },
  {
    method: "GET",
    path: "/v1/tasks/:taskId/context",
    operationId: "getTaskContext",
    summary: "The exact handoff bundle the task received (404 before start)",
    tag: "context",
    responses: { 200: "ContextResponse" },
  },
  {
    method: "GET",
    path: "/v1/tasks/:taskId/events",
    operationId: "listTaskEvents",
    summary: "Events of one task, paginated by seq",
    tag: "events",
    query: [AFTER, LIMIT],
    responses: { 200: "EventPage" },
  },

  {
    method: "GET",
    path: "/v1/projects/:projectId/memory",
    operationId: "listMemory",
    summary: "Project memory, pinned first then newest",
    tag: "memory",
    query: [
      {
        name: "kind",
        description: "Filter by kind",
        schema: { type: "string", enum: ["fact", "decision", "note", "summary"] },
      },
      { name: "q", description: "Substring search", schema: { type: "string", maxLength: 500 } },
    ],
    responses: { 200: listOf("memory", "MemoryEntry") },
  },
  {
    method: "POST",
    path: "/v1/projects/:projectId/memory",
    operationId: "createMemory",
    summary: "Add a memory entry",
    tag: "memory",
    body: "CreateMemoryBody",
    responses: { 201: "MemoryEntry" },
  },
  {
    method: "GET",
    path: "/v1/memory/:memoryId",
    operationId: "getMemory",
    summary: "Get a memory entry",
    tag: "memory",
    responses: { 200: "MemoryEntry" },
  },
  {
    method: "PATCH",
    path: "/v1/memory/:memoryId",
    operationId: "updateMemory",
    summary: "Update a memory entry",
    tag: "memory",
    body: "UpdateMemoryBody",
    responses: { 200: "MemoryEntry" },
  },
  {
    method: "DELETE",
    path: "/v1/memory/:memoryId",
    operationId: "deleteMemory",
    summary: "Delete a memory entry",
    tag: "memory",
    responses: { 204: null },
  },

  {
    method: "GET",
    path: "/v1/projects/:projectId/files",
    operationId: "listFiles",
    summary: "Files touched by agents, most recent first",
    tag: "files",
    query: [
      { name: "sessionId", description: "Restrict to one session", schema: { type: "string" } },
    ],
    responses: { 200: listOf("files", "FileSummary") },
  },

  {
    method: "GET",
    path: "/v1/events",
    operationId: "streamEvents",
    summary: "Server-Sent Events stream of `Event` (replay after a cursor, then live)",
    tag: "events",
    sse: true,
    query: [
      { name: "projectId", description: "Filter", schema: { type: "string" } },
      { name: "sessionId", description: "Filter", schema: { type: "string" } },
      { name: "taskId", description: "Filter", schema: { type: "string" } },
      {
        name: "after",
        description: "Replay persisted events after this seq (`Last-Event-ID` takes precedence)",
        schema: uint("Non-negative integer; empty = absent"),
      },
      {
        name: "token",
        description: "Bearer token (only here, for browser EventSource)",
        schema: { type: "string" },
      },
    ],
    responses: { 200: "Event" },
  },
];

function componentSchemas(
  schemas: Record<string, z.ZodType>,
  io: "input" | "output",
): Record<string, JsonSchema> {
  const registry = z.registry<{ id: string }>();
  for (const [name, schema] of Object.entries(schemas)) registry.add(schema, { id: name });
  const out = z.toJSONSchema(registry, { io, uri: (name) => `#/components/schemas/${name}` }) as {
    schemas: Record<string, JsonSchema>;
  };
  return Object.fromEntries(
    Object.entries(out.schemas).map(([name, s]) => {
      const { $schema: _schema, $id: _id, ...rest } = s;
      return [name, rest];
    }),
  );
}

const ERROR_RESPONSES = {
  "400": {
    description: "Invalid request",
    content: { "application/json": { schema: REF("Error") } },
  },
  "401": {
    description: "Missing or invalid bearer token",
    content: { "application/json": { schema: REF("Error") } },
  },
  "403": {
    description: "Host or Origin not allowed",
    content: { "application/json": { schema: REF("Error") } },
  },
  "404": { description: "Not found", content: { "application/json": { schema: REF("Error") } } },
};

let cached: JsonSchema | undefined;

export function buildOpenApi(): JsonSchema {
  if (cached) return cached;
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of OPERATIONS) {
    const oaPath = op.path.replace(/:([A-Za-z]+)/g, "{$1}");
    const pathParams = [...op.path.matchAll(/:([A-Za-z]+)/g)].map((m) => ({
      name: m[1],
      in: "path",
      required: true,
      schema: { type: "string" },
    }));
    const responses: Record<string, unknown> = {};
    for (const [status, schema] of Object.entries(op.responses)) {
      if (schema === null) {
        responses[status] = { description: "No content" };
      } else if (op.sse) {
        responses[status] = {
          description:
            "text/event-stream; each frame: `id: <seq>` (persisted only), `event: <type>`, `data: <Event JSON>`",
          content: {
            "text/event-stream": { schema: typeof schema === "string" ? REF(schema) : schema },
          },
        };
      } else {
        responses[status] = {
          description: "OK",
          content: {
            "application/json": { schema: typeof schema === "string" ? REF(schema) : schema },
          },
        };
      }
    }
    if (!op.public) Object.assign(responses, ERROR_RESPONSES);
    paths[oaPath] ??= {};
    paths[oaPath][op.method.toLowerCase()] = {
      operationId: op.operationId,
      summary: op.summary,
      tags: [op.tag],
      ...(op.public ? { security: [] } : {}),
      parameters: [
        ...pathParams,
        ...(op.query ?? []).map((q) => ({
          name: q.name,
          in: "query",
          required: q.required ?? false,
          description: q.description,
          schema: q.schema,
        })),
      ],
      ...(op.body
        ? {
            requestBody: {
              required: true,
              content: { "application/json": { schema: REF(op.body) } },
            },
          }
        : {}),
      responses,
    };
  }

  cached = {
    openapi: "3.1.0",
    info: {
      title: "Mirt local API",
      version: "1",
      description:
        "Local API of the Mirt backend (orchestrator for AI coding agents). Binds to 127.0.0.1; every /v1 route needs " +
        "`Authorization: Bearer <token>` (token in ~/.mirt/token). See docs/api.md for semantics.",
    },
    servers: [{ url: "http://127.0.0.1:4317" }],
    security: [{ bearer: [] }],
    paths,
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
      schemas: {
        ...componentSchemas(RESPONSE_SCHEMAS, "output"),
        ...componentSchemas(REQUEST_SCHEMAS, "input"),
      },
    },
  };
  return cached;
}
