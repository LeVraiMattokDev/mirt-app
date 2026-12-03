import { ClaudeCodeAdapter } from "./agents/claude-code.ts";
import { MockAdapter } from "./agents/mock.ts";
import { AgentRegistry } from "./agents/registry.ts";
import { stubAdapters } from "./agents/stubs.ts";
import type { AgentAdapter } from "./agents/types.ts";
import type { MirtConfig } from "./config.ts";
import type { ContextLimits } from "./context/bundle.ts";
import { newId, nowIso } from "./core/util.ts";
import { Dispatcher } from "./dispatch/dispatcher.ts";
import { EventBus } from "./events/bus.ts";
import type { NotificationEventType } from "./events/types.ts";
import { Store } from "./storage/store.ts";

export interface MirtCoreOptions {
  /** SQLite path, or `:memory:`. */
  dbPath: string;
  adapters: AgentAdapter[];
  maxConcurrency?: number | undefined;
  contextLimits?: Partial<ContextLimits> | undefined;
}

/** The transport-independent core: storage, event bus, agents and dispatcher. */
export class MirtCore {
  readonly store: Store;
  readonly bus = new EventBus();
  readonly registry: AgentRegistry;
  readonly dispatcher: Dispatcher;
  readonly contextLimits: Partial<ContextLimits> | undefined;

  constructor(opts: MirtCoreOptions) {
    this.contextLimits = opts.contextLimits;
    this.store = new Store(opts.dbPath);
    this.registry = new AgentRegistry(opts.adapters);
    this.dispatcher = new Dispatcher(this.store, this.bus, this.registry, {
      maxConcurrency: opts.maxConcurrency,
      contextLimits: opts.contextLimits,
    });
    this.dispatcher.start();
  }

  /** Broadcast a live-only notification (not persisted). */
  notify(
    type: NotificationEventType,
    projectId: string,
    data: Record<string, unknown>,
    sessionId: string | null = null,
  ): void {
    this.bus.publish({
      seq: null,
      id: newId("evt"),
      type,
      projectId,
      sessionId,
      taskId: null,
      data,
      createdAt: nowIso(),
    });
  }

  async close(): Promise<void> {
    await this.dispatcher.stop();
    this.store.close();
  }
}

export function defaultAdapters(
  config: Pick<MirtConfig, "enableMockAgent" | "claude">,
): AgentAdapter[] {
  const adapters: AgentAdapter[] = [
    new ClaudeCodeAdapter({
      binary: config.claude.binary,
      permissionMode: config.claude.permissionMode,
    }),
    ...stubAdapters(),
  ];
  if (config.enableMockAgent) adapters.push(new MockAdapter());
  return adapters;
}
