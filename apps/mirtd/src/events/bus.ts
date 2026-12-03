import type { MirtEvent } from './types.ts';

export interface EventFilter {
  projectId?: string | undefined;
  sessionId?: string | undefined;
  taskId?: string | undefined;
}

export type EventListener = (event: MirtEvent) => void;

export function matchesFilter(event: MirtEvent, filter: EventFilter): boolean {
  if (filter.projectId && event.projectId !== filter.projectId) return false;
  if (filter.sessionId && event.sessionId !== filter.sessionId) return false;
  if (filter.taskId && event.taskId !== filter.taskId) return false;
  return true;
}

/**
 * Minimal synchronous in-process pub/sub. Listener errors are isolated so one broken
 * subscriber (e.g. a dead SSE socket) cannot break dispatch.
 */
export class EventBus {
  private readonly listeners = new Set<{ fn: EventListener; filter: EventFilter }>();

  subscribe(fn: EventListener, filter: EventFilter = {}): () => void {
    const entry = { fn, filter };
    this.listeners.add(entry);
    return () => {
      this.listeners.delete(entry);
    };
  }

  publish(event: MirtEvent): void {
    for (const { fn, filter } of Array.from(this.listeners)) {
      if (!matchesFilter(event, filter)) continue;
      try {
        fn(event);
      } catch (err) {
        console.error('[mirtd] event listener failed', err);
      }
    }
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}
