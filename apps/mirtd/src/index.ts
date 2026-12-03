/** Public library surface of the Mirt backend (for embedding, e.g. in a desktop shell). */
export { MirtCore, defaultAdapters, type MirtCoreOptions } from "./app.ts";
export { startMirt, type StartedMirt } from "./server.ts";
export { loadConfig, ensureToken, type MirtConfig } from "./config.ts";
export { createApiServer, listen, type ApiServerOptions, type RunningServer } from "./api/http.ts";
export { Store } from "./storage/store.ts";
export { EventBus, type EventFilter } from "./events/bus.ts";
export * from "./events/types.ts";
export * from "./core/types.ts";
export {
  buildContextBundle,
  renderContextBundle,
  renderContextPreamble,
  DEFAULT_CONTEXT_LIMITS,
  type ContextBundle,
  type ContextLimits,
} from "./context/bundle.ts";
export {
  Dispatcher,
  DispatchError,
  type DispatcherOptions,
  type EnqueueInput,
} from "./dispatch/dispatcher.ts";
export * from "./agents/types.ts";
export { AgentRegistry, type AgentInfo } from "./agents/registry.ts";
export { MockAdapter } from "./agents/mock.ts";
export { ClaudeCodeAdapter, type ClaudeCodeAdapterOptions } from "./agents/claude-code.ts";
export { ClaudeStreamParser } from "./agents/claude-stream.ts";
export { stubAdapters } from "./agents/stubs.ts";
