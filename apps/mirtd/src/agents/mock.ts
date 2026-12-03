import { setTimeout as sleep } from "node:timers/promises";
import type {
  AgentAdapter,
  AgentAvailability,
  AgentCapabilities,
  AgentEvent,
  AgentRunInput,
} from "./types.ts";

/**
 * Deterministic mock agent, used by tests and for trying the API without any real agent.
 *
 * Behaviour can be scripted with directives in the prompt:
 *   [mock:file=<path>]   emit a tool_call + file_change (action "edit") for <path>
 *   [mock:delay=<ms>]    wait <ms> before finishing (cancellable)
 *   [mock:fail]          emit a fatal error instead of finishing
 *   [mock:throw]         throw from the iterator (adapter crash)
 *
 * The final result summarizes what the agent received, so handoff can be asserted on.
 */
export class MockAdapter implements AgentAdapter {
  readonly capabilities: AgentCapabilities = {
    transport: "mock",
    implemented: true,
    streaming: true,
    cancel: true,
    toolCalls: true,
    fileEvents: true,
    resume: false,
    models: ["mock-small", "mock-large"],
  };

  /** Every input this adapter was run with (test introspection). */
  readonly runs: AgentRunInput[] = [];

  readonly id: string;
  readonly displayName: string;

  constructor(id = "mock", displayName = "Mock agent (deterministic, for testing)") {
    this.id = id;
    this.displayName = displayName;
  }

  async detect(): Promise<AgentAvailability> {
    return { available: true, version: "mock" };
  }

  async *run(input: AgentRunInput, signal: AbortSignal): AsyncGenerator<AgentEvent> {
    this.runs.push(input);
    const p = input.prompt;
    const ctx = input.context;

    yield {
      type: "status",
      status: "started",
      agentSessionId: `mock-${input.taskId}`,
      model: input.model ?? "mock-small",
    };

    if (p.includes("[mock:throw]")) throw new Error("mock adapter crashed");

    const handoff = ctx.previousAgent ? `handoff from ${ctx.previousAgent.agentId}` : "no handoff";
    yield {
      type: "message",
      role: "assistant",
      text: `[${this.id}] received task with ${ctx.memory.length} memory entries, ${ctx.history.length} prior tasks, ${ctx.files.length} files (${handoff}).`,
    };

    let n = 0;
    for (const m of p.matchAll(/\[mock:file=([^\]]+)\]/g)) {
      const path = m[1]!.trim();
      const callId = `call_${++n}`;
      yield { type: "tool_call", callId, name: "Edit", input: { file_path: path } };
      yield { type: "file_change", path, action: "edit" };
      yield { type: "tool_result", callId, output: "ok", isError: false };
    }

    const delay = /\[mock:delay=(\d+)\]/.exec(p);
    if (delay) {
      try {
        await sleep(Number(delay[1]), undefined, { signal });
      } catch {
        return; // aborted
      }
    }
    if (signal.aborted) return;

    if (p.includes("[mock:fail]")) {
      yield { type: "error", message: "mock failure requested", fatal: true };
      return;
    }

    yield {
      type: "done",
      result: `${this.id} done: ${p.replace(/\[mock:[^\]]*\]/g, "").trim()}`,
      usage: { inputChars: input.renderedPrompt.length },
    };
  }
}
