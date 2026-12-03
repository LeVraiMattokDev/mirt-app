/**
 * Event model.
 *
 * Every event flowing through the bus uses one envelope. Task-scoped events are persisted in
 * the `events` table and have a monotonically increasing `seq` (usable as an SSE id / resume
 * cursor). Notifications (project/session/memory changes) are broadcast live only and have
 * `seq: null`.
 */

export const PERSISTED_EVENT_TYPES = [
  "task.status",
  "agent.message",
  "agent.tool_call",
  "agent.tool_result",
  "agent.file_change",
  "agent.status",
  "agent.error",
  "agent.done",
] as const;
export type PersistedEventType = (typeof PERSISTED_EVENT_TYPES)[number];

export const NOTIFICATION_EVENT_TYPES = [
  "project.created",
  "project.updated",
  "project.deleted",
  "session.created",
  "session.updated",
  "session.deleted",
  "memory.changed",
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

export type MirtEventType = PersistedEventType | NotificationEventType;

export interface MirtEvent<T extends MirtEventType = MirtEventType> {
  /** Persistence sequence number; null for live-only notifications. */
  seq: number | null;
  id: string;
  type: T;
  projectId: string;
  sessionId: string | null;
  taskId: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface PersistedEvent extends MirtEvent<PersistedEventType> {
  seq: number;
  sessionId: string;
  taskId: string;
}
