import type { AgentRegistry } from "../agents/registry.ts";
import type { AgentEvent } from "../agents/types.ts";
import { buildContextBundle, renderContextBundle, type ContextLimits } from "../context/bundle.ts";
import type { Task, TaskStatus } from "../core/types.ts";
import { TERMINAL_TASK_STATUSES } from "../core/types.ts";
import { nowIso } from "../core/util.ts";
import type { EventBus } from "../events/bus.ts";
import type { PersistedEventType } from "../events/types.ts";
import type { Store } from "../storage/store.ts";

export class DispatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DispatchError";
  }
}

export interface DispatcherOptions {
  /** Max tasks running at once across all sessions (≥ 1). One task per session at most. */
  maxConcurrency?: number | undefined;
  contextLimits?: Partial<ContextLimits> | undefined;
}

export interface EnqueueInput {
  sessionId: string;
  prompt: string;
  agentId: string;
  model?: string | null | undefined;
}

interface RunningTask {
  sessionId: string;
  controller: AbortController;
  done: Promise<void>;
}

/**
 * Task queue + runner.
 *
 * - FIFO per session, at most one running task per session (a session is a single thread of
 *   work whose context must be consistent), at most `maxConcurrency` overall.
 * - Builds the context bundle when a task *starts*, so it includes the outcome of every task
 *   that ran before it in the session, whichever agent ran them.
 * - Persists every normalized agent event, mirrors file changes into the file index and
 *   publishes everything on the bus.
 */
export class Dispatcher {
  readonly maxConcurrency: number;
  private readonly running = new Map<string, RunningTask>();
  private stopped = false;

  private readonly store: Store;
  private readonly bus: EventBus;
  private readonly registry: AgentRegistry;
  private readonly opts: DispatcherOptions;

  constructor(store: Store, bus: EventBus, registry: AgentRegistry, opts: DispatcherOptions = {}) {
    this.store = store;
    this.bus = bus;
    this.registry = registry;
    this.opts = opts;
    this.maxConcurrency = Math.max(1, Math.floor(opts.maxConcurrency ?? 2));
  }

  /** Recover from a previous crash and start processing queued tasks. */
  start(): void {
    for (const t of this.store.listTasksByStatus("running")) {
      this.finish(t, "failed", { error: "interrupted: Mirt stopped while the task was running" });
    }
    this.schedule();
  }

  enqueue(input: EnqueueInput): Task {
    if (this.stopped) throw new DispatchError("dispatcher is stopped");
    const adapter = this.registry.get(input.agentId);
    if (!adapter) throw new DispatchError(`unknown agent: ${input.agentId}`);
    if (!adapter.capabilities.implemented)
      throw new DispatchError(`agent not implemented yet: ${input.agentId}`);
    const task = this.store.createTask(input);
    this.emit(task, "task.status", this.statusData(task));
    this.schedule();
    return this.store.getTask(task.id);
  }

  /** Cancel a queued or running task. Returns the task (possibly still `running` until the agent stops). */
  async cancel(taskId: string): Promise<Task> {
    const task = this.store.getTask(taskId);
    if (task.status === "queued") {
      return this.finish(task, "cancelled", { error: "cancelled before start" });
    }
    const run = this.running.get(taskId);
    if (run) {
      run.controller.abort();
      await run.done;
    }
    return this.store.getTask(taskId);
  }

  get runningCount(): number {
    return this.running.size;
  }

  /** Resolves when nothing is running (and therefore nothing runnable is queued). */
  async waitForIdle(): Promise<void> {
    while (this.running.size > 0) {
      await Promise.all([...this.running.values()].map((r) => r.done));
    }
  }

  /** Abort every running task and stop scheduling new ones. */
  async stop(): Promise<void> {
    this.stopped = true;
    for (const r of this.running.values()) r.controller.abort();
    await this.waitForIdle();
  }

  // ------------------------------------------------------------------ internals

  private schedule(): void {
    if (this.stopped) return;
    const busy = new Set([...this.running.values()].map((r) => r.sessionId));
    for (const task of this.store.listTasksByStatus("queued")) {
      if (this.running.size >= this.maxConcurrency) return;
      if (busy.has(task.sessionId)) continue;
      busy.add(task.sessionId);
      this.launch(task);
    }
  }

  private launch(queued: Task): void {
    const controller = new AbortController();
    const task = this.store.updateTask(queued.id, { status: "running", startedAt: nowIso() });
    // Register before emitting, so a listener reacting to `running` (e.g. cancel) finds it.
    const entry: RunningTask = { sessionId: task.sessionId, controller, done: Promise.resolve() };
    this.running.set(task.id, entry);
    this.emit(task, "task.status", this.statusData(task));
    // `execute` only settles once the adapter's iterator has fully returned, which for CLI adapters
    // means the agent process (tree) has exited; only then is the session slot released.
    entry.done = this.execute(task, controller.signal).finally(() => {
      this.running.delete(task.id);
      this.schedule();
    });
  }

  private async execute(task: Task, signal: AbortSignal): Promise<void> {
    let result: string | null = null;
    let fatal: string | null = null;
    let lastAssistantText: string | null = null;
    let gotDone = false;

    try {
      const adapter = this.registry.get(task.agentId);
      if (!adapter) throw new Error(`unknown agent: ${task.agentId}`);
      const project = this.store.getProject(task.projectId);
      const context = buildContextBundle(this.store, task, this.opts.contextLimits);
      this.store.setTaskContext(task.id, context);

      const iterator = adapter.run(
        {
          taskId: task.id,
          prompt: task.prompt,
          model: task.model,
          cwd: project.rootPath,
          context,
          renderedPrompt: renderContextBundle(context),
        },
        signal,
      );

      for await (const ev of iterator) {
        if (signal.aborted) break;
        this.recordAgentEvent(task, ev);
        if (ev.type === "message" && ev.role === "assistant") lastAssistantText = ev.text;
        if (ev.type === "error" && ev.fatal) {
          fatal = ev.message;
          break;
        }
        if (ev.type === "done") {
          if (ev.isError) {
            fatal = ev.result ?? "agent reported an error";
            break;
          }
          gotDone = true;
          result = ev.result ?? lastAssistantText;
          break;
        }
      }
    } catch (err) {
      if (!signal.aborted) {
        fatal = err instanceof Error ? err.message : String(err);
        this.emit(task, "agent.error", { message: fatal, fatal: true });
      }
    }

    if (signal.aborted)
      this.finish(task, "cancelled", { error: "cancelled", result: lastAssistantText });
    else if (fatal !== null)
      this.finish(task, "failed", { error: fatal, result: lastAssistantText });
    else if (!gotDone)
      this.finish(task, "failed", {
        error: "agent finished without a result",
        result: lastAssistantText,
      });
    else this.finish(task, "succeeded", { result });
  }

  private recordAgentEvent(task: Task, ev: AgentEvent): void {
    const { type, ...data } = ev;
    if (ev.type === "file_change") {
      this.store.addFileRef({ taskId: task.id, path: ev.path, action: ev.action });
    }
    if (ev.type === "status" && ev.agentSessionId) {
      this.store.updateTask(task.id, { agentSessionId: ev.agentSessionId });
    }
    this.emit(task, `agent.${type}` as PersistedEventType, data);
  }

  private finish(
    task: Task,
    status: TaskStatus,
    extra: { result?: string | null; error?: string | null },
  ): Task {
    if (TERMINAL_TASK_STATUSES.includes(this.store.getTask(task.id).status))
      return this.store.getTask(task.id);
    const updated = this.store.updateTask(task.id, {
      status,
      result: extra.result ?? null,
      error: status === "succeeded" ? null : (extra.error ?? null),
      finishedAt: nowIso(),
    });
    this.emit(updated, "task.status", this.statusData(updated));
    return updated;
  }

  private statusData(t: Task): Record<string, unknown> {
    return {
      status: t.status,
      agentId: t.agentId,
      model: t.model,
      result: t.result,
      error: t.error,
    };
  }

  private emit(task: Task, type: PersistedEventType, data: Record<string, unknown>): void {
    const event = this.store.appendEvent({
      taskId: task.id,
      sessionId: task.sessionId,
      projectId: task.projectId,
      type,
      data,
    });
    this.bus.publish(event);
  }
}
