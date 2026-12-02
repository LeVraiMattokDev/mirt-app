import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { MEMORY_KINDS, MEMORY_SOURCES } from '../core/types.js';

const nonEmpty = (max: number) => z.string().trim().min(1).max(max);
const absolutePath = z
  .string()
  .min(1)
  .max(4096)
  .refine((p) => isAbsolute(p), { message: 'must be an absolute path' });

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
    model: nonEmpty(200).nullable().optional(),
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

export const ListMemoryQuery = z.object({ kind: z.enum(MEMORY_KINDS).optional(), q: z.string().max(500).optional() });

export const EventsQuery = z.object({
  after: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(10_000).optional(),
});

export const ContextPreviewQuery = z.object({
  agentId: nonEmpty(100),
  model: nonEmpty(200).optional(),
  prompt: z.string().max(100_000).optional(),
});

export const StreamQuery = z.object({
  projectId: z.string().optional(),
  sessionId: z.string().optional(),
  taskId: z.string().optional(),
  after: z.coerce.number().int().min(0).optional(),
  token: z.string().optional(),
});
