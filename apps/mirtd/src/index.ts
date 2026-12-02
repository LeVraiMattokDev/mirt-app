/** Public library surface of the Mirt backend (for embedding, e.g. in a desktop shell). */
export { MirtCore, defaultAdapters, type MirtCoreOptions } from './app.js';
export { startMirt, type StartedMirt } from './server.js';
export { loadConfig, ensureToken, type MirtConfig } from './config.js';
export { createApiServer, listen, type ApiServerOptions, type RunningServer } from './api/http.js';
export { Store } from './storage/store.js';
export { EventBus, type EventFilter } from './events/bus.js';
export * from './events/types.js';
export * from './core/types.js';
export {
  buildContextBundle,
  renderContextBundle,
  renderContextPreamble,
  DEFAULT_CONTEXT_LIMITS,
  type ContextBundle,
  type ContextLimits,
} from './context/bundle.js';
export { Dispatcher, DispatchError, type DispatcherOptions, type EnqueueInput } from './dispatch/dispatcher.js';
export * from './agents/types.js';
export { AgentRegistry, type AgentInfo } from './agents/registry.js';
export { MockAdapter } from './agents/mock.js';
export { ClaudeCodeAdapter, type ClaudeCodeAdapterOptions } from './agents/claude-code.js';
export { ClaudeStreamParser } from './agents/claude-stream.js';
export { stubAdapters } from './agents/stubs.js';
