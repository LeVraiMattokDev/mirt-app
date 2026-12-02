/** Domain types shared across the Mirt backend. All timestamps are ISO-8601 strings (UTC). */

export interface Project {
  id: string;
  name: string;
  /** Absolute path to the workspace root the agents run in. */
  rootPath: string;
  createdAt: string;
  updatedAt: string;
}

export interface Session {
  id: string;
  projectId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export const TASK_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TERMINAL_TASK_STATUSES: readonly TaskStatus[] = ['succeeded', 'failed', 'cancelled'];

export interface Task {
  id: string;
  sessionId: string;
  projectId: string;
  prompt: string;
  /** Adapter id that ran / will run this task (e.g. `claude-code`). */
  agentId: string;
  /** Model requested for this task, or null for the agent's default. */
  model: string | null;
  status: TaskStatus;
  /** Final answer / summary produced by the agent (if any). */
  result: string | null;
  error: string | null;
  /** The agent's own session/conversation id, when it reports one (enables future native resume). */
  agentSessionId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export const MEMORY_KINDS = ['fact', 'decision', 'note', 'summary'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];
export const MEMORY_SOURCES = ['user', 'agent', 'system'] as const;
export type MemorySource = (typeof MEMORY_SOURCES)[number];

export interface MemoryEntry {
  id: string;
  projectId: string;
  /** Optional: the session this entry originated from. Memory is still project-wide. */
  sessionId: string | null;
  kind: MemoryKind;
  content: string;
  tags: string[];
  source: MemorySource;
  /** Pinned entries are always included first in context bundles. */
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export const FILE_ACTIONS = ['read', 'write', 'edit', 'create', 'delete', 'unknown'] as const;
export type FileAction = (typeof FILE_ACTIONS)[number];

export interface FileRef {
  id: string;
  projectId: string;
  sessionId: string;
  taskId: string;
  path: string;
  action: FileAction;
  createdAt: string;
}

/** Aggregated view of file references (one row per path). */
export interface FileSummary {
  path: string;
  lastAction: FileAction;
  touchCount: number;
  lastTouchedAt: string;
}
