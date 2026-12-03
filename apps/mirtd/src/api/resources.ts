import { z } from "zod";
import type { AgentAvailability, AgentCapabilities } from "../agents/types.ts";
import type { ContextBundle } from "../context/bundle.ts";
import {
  FILE_ACTIONS,
  MEMORY_KINDS,
  MEMORY_SOURCES,
  TASK_STATUSES,
  type FileSummary,
  type MemoryEntry,
  type Project,
  type Session,
  type Task,
} from "../core/types.ts";

/**
 * Response-side schemas of the public API (resources and events), in zod so they can be exported
 * as JSON Schema / OpenAPI (`vp run --filter mirtd schema`, `GET /v1/openapi.json`) and used by tests to check
 * that real responses match what is documented. Compile-time assertions below keep them in sync
 * with the TypeScript domain types.
 */

const isoDate = z.string().describe("ISO-8601 UTC timestamp");
const id = (prefix: string) => z.string().describe(`Prefixed id (\`${prefix}_…\`)`);

export const ProjectSchema = z
  .object({
    id: id("prj"),
    name: z.string(),
    rootPath: z.string(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

export const SessionSchema = z
  .object({
    id: id("ses"),
    projectId: id("prj"),
    title: z.string(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

export const TaskStatusSchema = z.enum(TASK_STATUSES);

export const TaskSchema = z
  .object({
    id: id("tsk"),
    sessionId: id("ses"),
    projectId: id("prj"),
    prompt: z.string(),
    agentId: z.string(),
    model: z.string().nullable(),
    status: TaskStatusSchema,
    result: z.string().nullable(),
    error: z.string().nullable(),
    agentSessionId: z.string().nullable(),
    createdAt: isoDate,
    startedAt: isoDate.nullable(),
    finishedAt: isoDate.nullable(),
  })
  .strict();

export const MemoryEntrySchema = z
  .object({
    id: id("mem"),
    projectId: id("prj"),
    sessionId: id("ses").nullable(),
    kind: z.enum(MEMORY_KINDS),
    content: z.string(),
    tags: z.array(z.string()),
    source: z.enum(MEMORY_SOURCES),
    pinned: z.boolean(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const FileActionSchema = z.enum(FILE_ACTIONS);

export const FileSummarySchema = z
  .object({
    path: z.string(),
    lastAction: FileActionSchema,
    touchCount: z.number().int(),
    lastTouchedAt: isoDate,
  })
  .strict();

export const AgentCapabilitiesSchema = z
  .object({
    transport: z.enum(["mock", "cli", "acp"]),
    implemented: z.boolean(),
    streaming: z.boolean(),
    cancel: z.boolean(),
    toolCalls: z.boolean(),
    fileEvents: z.boolean(),
    resume: z.boolean(),
    models: z.array(z.string()),
  })
  .strict();

export const AgentAvailabilitySchema = z
  .object({
    available: z.boolean(),
    path: z.string().optional(),
    version: z.string().optional(),
    reason: z.string().optional(),
  })
  .strict();

export const AgentInfoSchema = z
  .object({
    id: z.string(),
    displayName: z.string(),
    capabilities: AgentCapabilitiesSchema,
    availability: AgentAvailabilitySchema,
  })
  .strict();

export const ContextBundleSchema = z
  .object({
    version: z.literal(1),
    project: z.object({ id: z.string(), name: z.string(), rootPath: z.string() }).strict(),
    session: z.object({ id: z.string(), title: z.string() }).strict(),
    task: z
      .object({
        id: z.string(),
        prompt: z.string(),
        agentId: z.string(),
        model: z.string().nullable(),
      })
      .strict(),
    previousAgent: z
      .object({ agentId: z.string(), model: z.string().nullable() })
      .strict()
      .nullable(),
    memory: z.array(
      z
        .object({
          id: z.string(),
          kind: z.enum(MEMORY_KINDS),
          content: z.string(),
          tags: z.array(z.string()),
          pinned: z.boolean(),
          source: z.enum(MEMORY_SOURCES),
        })
        .strict(),
    ),
    history: z.array(
      z
        .object({
          taskId: z.string(),
          agentId: z.string(),
          model: z.string().nullable(),
          status: TaskStatusSchema,
          prompt: z.string(),
          result: z.string().nullable(),
          files: z.array(z.string()),
          finishedAt: isoDate.nullable(),
        })
        .strict(),
    ),
    files: z.array(FileSummarySchema),
    truncated: z
      .object({ memory: z.number().int(), history: z.number().int(), files: z.number().int() })
      .strict(),
  })
  .strict();

export const ContextResponseSchema = z
  .object({
    bundle: ContextBundleSchema,
    rendered: z.string().describe("Exact text sent to text-based agents (preamble + current task)"),
  })
  .strict();

export const ErrorSchema = z
  .object({
    error: z
      .object({ code: z.string(), message: z.string(), details: z.unknown().optional() })
      .strict(),
  })
  .strict();

export const HealthSchema = z
  .object({ ok: z.literal(true), name: z.literal("mirt"), apiVersion: z.literal(1) })
  .strict();

// ------------------------------------------------------------------ events

const persistedBase = {
  seq: z
    .number()
    .int()
    .positive()
    .describe("Global, strictly increasing; usable as SSE id / resume cursor"),
  id: id("evt"),
  projectId: id("prj"),
  sessionId: id("ses"),
  taskId: id("tsk"),
  createdAt: isoDate,
};
const notificationBase = {
  seq: z.null(),
  id: id("evt"),
  projectId: id("prj"),
  sessionId: id("ses").nullable(),
  taskId: z.null(),
  createdAt: isoDate,
};

const persisted = <T extends string, D extends z.ZodRawShape>(type: T, data: D) =>
  z.object({ ...persistedBase, type: z.literal(type), data: z.object(data).strict() }).strict();
const notification = <T extends string, D extends z.ZodRawShape>(type: T, data: D) =>
  z.object({ ...notificationBase, type: z.literal(type), data: z.object(data).strict() }).strict();

export const PersistedEventSchema = z.discriminatedUnion("type", [
  persisted("task.status", {
    status: TaskStatusSchema,
    agentId: z.string(),
    model: z.string().nullable(),
    result: z.string().nullable(),
    error: z.string().nullable(),
  }),
  persisted("agent.message", { role: z.enum(["assistant", "system"]), text: z.string() }),
  persisted("agent.tool_call", { callId: z.string(), name: z.string(), input: z.unknown() }),
  persisted("agent.tool_result", { callId: z.string(), output: z.string(), isError: z.boolean() }),
  persisted("agent.file_change", { path: z.string(), action: FileActionSchema }),
  persisted("agent.status", {
    status: z.string(),
    detail: z.string().optional(),
    agentSessionId: z.string().optional(),
    model: z.string().optional(),
  }),
  persisted("agent.error", { message: z.string(), fatal: z.boolean() }),
  persisted("agent.done", {
    result: z.string().nullable(),
    isError: z.boolean().optional(),
    costUsd: z.number().optional(),
    usage: z.record(z.string(), z.unknown()).optional(),
  }),
]);

export const NotificationEventSchema = z.discriminatedUnion("type", [
  notification("project.created", { project: ProjectSchema }),
  notification("project.updated", { project: ProjectSchema }),
  notification("project.deleted", { projectId: z.string() }),
  notification("session.created", { session: SessionSchema }),
  notification("session.updated", { session: SessionSchema }),
  notification("session.deleted", { sessionId: z.string() }),
  notification("memory.changed", {
    action: z.enum(["created", "updated", "deleted"]),
    entry: MemoryEntrySchema,
  }),
]);

export const MirtEventSchema = z.union([PersistedEventSchema, NotificationEventSchema]);

export const EventPageSchema = z
  .object({
    events: z.array(PersistedEventSchema),
    nextAfter: z
      .number()
      .int()
      .nullable()
      .describe("Pass as `after` to fetch the next page; null when the page is empty"),
    hasMore: z.boolean(),
  })
  .strict();

// ------------------------------------------------------------------ type sync checks

type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;
export type ResourceSchemaChecks = [
  Assert<Equals<z.infer<typeof ProjectSchema>, Project>>,
  Assert<Equals<z.infer<typeof SessionSchema>, Session>>,
  Assert<Equals<z.infer<typeof TaskSchema>, Task>>,
  Assert<Equals<z.infer<typeof MemoryEntrySchema>, MemoryEntry>>,
  Assert<Equals<z.infer<typeof FileSummarySchema>, FileSummary>>,
  Assert<Equals<z.infer<typeof AgentCapabilitiesSchema>, AgentCapabilities>>,
  Assert<Equals<z.infer<typeof ContextBundleSchema>["version"], ContextBundle["version"]>>,
  Assert<z.infer<typeof ContextBundleSchema> extends ContextBundle ? true : false>,
  Assert<ContextBundle extends z.infer<typeof ContextBundleSchema> ? true : false>,
  Assert<z.infer<typeof AgentAvailabilitySchema> extends AgentAvailability ? true : false>,
];
