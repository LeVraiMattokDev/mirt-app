import type { ContextBundle } from '../context/bundle.js';
import type { FileAction } from '../core/types.js';

/** Normalized events every adapter emits, whatever the underlying agent's wire format. */
export type AgentEvent =
  | { type: 'message'; role: 'assistant' | 'system'; text: string }
  | { type: 'tool_call'; callId: string; name: string; input: unknown }
  | { type: 'tool_result'; callId: string; output: string; isError: boolean }
  | { type: 'file_change'; path: string; action: FileAction }
  | {
      type: 'status';
      status: string;
      detail?: string | undefined;
      /** The agent's own session id, if it exposes one (e.g. Claude Code `session_id`). */
      agentSessionId?: string | undefined;
      model?: string | undefined;
    }
  | { type: 'error'; message: string; fatal: boolean }
  | {
      type: 'done';
      /** Final answer / summary text; becomes `task.result` and feeds the next context bundle. */
      result: string | null;
      isError?: boolean | undefined;
      costUsd?: number | undefined;
      usage?: Record<string, unknown> | undefined;
    };

export type AgentEventType = AgentEvent['type'];

export interface AgentCapabilities {
  transport: 'mock' | 'cli' | 'acp';
  /** False for stubs: listed so frontends can show them, but they cannot run tasks yet. */
  implemented: boolean;
  streaming: boolean;
  cancel: boolean;
  toolCalls: boolean;
  fileEvents: boolean;
  /** Whether the adapter can natively resume its own previous session (not wired yet). */
  resume: boolean;
  /** Suggested model identifiers (free-form strings are still accepted). */
  models: string[];
}

export interface AgentAvailability {
  available: boolean;
  path?: string | undefined;
  version?: string | undefined;
  reason?: string | undefined;
}

export interface AgentRunInput {
  taskId: string;
  /** The raw user prompt for this task. */
  prompt: string;
  model: string | null;
  /** Working directory = project root. */
  cwd: string;
  /** Structured handoff context. */
  context: ContextBundle;
  /** Rendered handoff (`renderContextBundle(context)`), i.e. the full prompt to send to text-based agents. */
  renderedPrompt: string;
}

export interface AgentAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: AgentCapabilities;
  /** Never throws; reports why the agent is unavailable instead. */
  detect(): Promise<AgentAvailability>;
  /**
   * Run one task. Must yield normalized events and finish with exactly one `done` event on
   * success. Throwing (or yielding a fatal `error`) fails the task. Aborting `signal` must stop
   * the underlying agent promptly; the iterator should then return.
   */
  run(input: AgentRunInput, signal: AbortSignal): AsyncIterable<AgentEvent>;
}
