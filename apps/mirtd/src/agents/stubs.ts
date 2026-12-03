import { captureOutput, findExecutable } from "./process.ts";
import type { AgentAdapter, AgentAvailability, AgentCapabilities, AgentEvent } from "./types.ts";

/**
 * Placeholder adapters: they detect their binary so a UI can show what is installed, but
 * report `implemented: false` and refuse to run.
 */
class StubCliAdapter implements AgentAdapter {
  readonly capabilities: AgentCapabilities = {
    transport: "cli",
    implemented: false,
    streaming: false,
    cancel: false,
    toolCalls: false,
    fileEvents: false,
    resume: false,
    models: [],
  };

  readonly id: string;
  readonly displayName: string;
  private readonly binary: string;
  private readonly todo: string;

  constructor(id: string, displayName: string, binary: string, todo: string) {
    this.id = id;
    this.displayName = displayName;
    this.binary = binary;
    this.todo = todo;
  }

  async detect(): Promise<AgentAvailability> {
    const path = await findExecutable(this.binary);
    if (!path)
      return {
        available: false,
        reason: `\`${this.binary}\` not found on PATH; adapter not implemented yet`,
      };
    const version = (await captureOutput(path, ["--version"])) ?? undefined;
    return { available: false, path, version, reason: "adapter not implemented yet" };
  }

  // oxlint-disable-next-line eslint/require-yield -- run() must stay an async generator to match AgentAdapter.
  async *run(): AsyncGenerator<AgentEvent> {
    throw new Error(`${this.displayName} adapter is not implemented yet (${this.todo})`);
  }
}

// TODO: Codex: `codex exec --json` (JSONL events) or `codex mcp`/app-server; map item.* events.
export const codexStub = () =>
  new StubCliAdapter("codex", "OpenAI Codex CLI", "codex", "TODO: codex exec --json");

// TODO: Gemini CLI: `gemini --experimental-acp` speaks ACP → implement the generic ACP client adapter.
export const geminiStub = () =>
  new StubCliAdapter("gemini-cli", "Gemini CLI", "gemini", "TODO: ACP client");

// TODO: Cursor Agent: `cursor-agent -p --output-format stream-json`.
export const cursorStub = () =>
  new StubCliAdapter(
    "cursor-agent",
    "Cursor Agent",
    "cursor-agent",
    "TODO: cursor-agent stream-json",
  );

// TODO: OpenCode: `opencode run --format json` or its HTTP server (`opencode serve`).
export const opencodeStub = () =>
  new StubCliAdapter("opencode", "OpenCode", "opencode", "TODO: opencode run/serve");

export function stubAdapters(): AgentAdapter[] {
  return [codexStub(), geminiStub(), cursorStub(), opencodeStub()];
}
