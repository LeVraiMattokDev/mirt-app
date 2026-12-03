import { isAbsolute } from "node:path";
import { z } from "zod";
import { MEMORY_KINDS, MEMORY_SOURCES } from "../core/types.ts";

const nonEmpty = (max: number) => z.string().trim().min(1).max(max);
const absolutePath = z
  .string()
  .min(1)
  .max(4096)
  .refine((p) => isAbsolute(p), { message: "must be an absolute path" });

/**
 * Model identifiers are forwarded to agent CLIs: refuse anything that could be read as a flag
 * (leading `-`) or that contains whitespace/control characters.
 */
const modelId = z
  .string()
  .min(1)
  .max(200)
  .regex(
    /^[^-\s\p{Cc}][^\s\p{Cc}]*$/u,
    'must not start with "-" or contain whitespace/control characters',
  );

/** Non-negative integer query parameter; an empty value counts as absent. */
const uintParam = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z
    .string()
    .regex(/^\d{1,15}$/, "must be a non-negative integer")
    .transform(Number)
    .optional(),
);

/** Parse an SSE cursor (`after` / `Last-Event-ID`); undefined when absent or invalid. */
export function parseCursor(v: unknown): number | undefined {
  if (typeof v !== "string" || !/^\d{1,15}$/.test(v)) return undefined;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : undefined;
}

export const CreateProjectBody = z.object({ name: nonEmpty(200), rootPath: absolutePath }).strict();
export const UpdateProjectBody = z
  .object({ name: nonEmpty(200).optional(), rootPath: absolutePath.optional() })
  .strict();

export const CreateSessionBody = z.object({ title: nonEmpty(200).optional() }).strict();
export const UpdateSessionBody = z.object({ title: nonEmpty(200) }).strict();

export const CreateTaskBody = z
  .object({
    prompt: nonEmpty(100_000),
    agentId: nonEmpty(100),
    model: modelId.nullable().optional(),
  })
  .strict();

export const CreateMemoryBody = z
  .object({
    kind: z.enum(MEMORY_KINDS),
    content: nonEmpty(20_000),
    tags: z.array(nonEmpty(100)).max(50).optional(),
    pinned: z.boolean().optional(),
    source: z.enum(MEMORY_SOURCES).optional(),
    sessionId: nonEmpty(100).nullable().optional(),
  })
  .strict();

export const UpdateMemoryBody = z
  .object({
    kind: z.enum(MEMORY_KINDS).optional(),
    content: nonEmpty(20_000).optional(),
    tags: z.array(nonEmpty(100)).max(50).optional(),
    pinned: z.boolean().optional(),
  })
  .strict();

export const ListMemoryQuery = z.object({
  kind: z.enum(MEMORY_KINDS).optional(),
  q: z.string().max(500).optional(),
});

export const EventsQuery = z.object({
  after: uintParam,
  limit: uintParam.refine(
    (n) => n === undefined || (n >= 1 && n <= 10_000),
    "must be between 1 and 10000",
  ),
});

export const ContextPreviewQuery = z.object({
  agentId: nonEmpty(100),
  model: modelId.optional(),
  prompt: z.string().max(100_000).optional(),
});

export const StreamQuery = z.object({
  projectId: z.string().optional(),
  sessionId: z.string().optional(),
  taskId: z.string().optional(),
  after: uintParam,
  token: z.string().optional(),
});
