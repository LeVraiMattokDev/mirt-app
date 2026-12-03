import { captureOutput, findExecutable, streamProcessLines } from "./process.ts";
import { ClaudeStreamParser } from "./claude-stream.ts";
import type {
  AgentAdapter,
  AgentAvailability,
  AgentCapabilities,
  AgentEvent,
  AgentRunInput,
} from "./types.ts";

export interface ClaudeCodeAdapterOptions {
  /** Executable name or path. Default: `claude` (looked up on PATH). */
  binary?: string | undefined;
  /** Passed as `--permission-mode` (e.g. `acceptEdits`, `plan`). Default: the CLI's own default. */
  permissionMode?: string | undefined;
  /** Extra CLI args appended verbatim (e.g. `--max-turns 20`). */
  extraArgs?: string[] | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  killGraceMs?: number | undefined;
  /** How long the CLI may take to exit by itself after its final result. */
  exitGraceMs?: number | undefined;
}

/**
 * Claude Code CLI adapter: `claude -p --output-format stream-json --verbose [--model M]`,
 * with the rendered Mirt context + task sent on stdin.
 *
 * TODO: native resume (`--resume <agentSessionId>`) when the previous task in the session ran
 * on claude-code too; today every task starts a fresh Claude session and relies on the bundle.
 */
export class ClaudeCodeAdapter implements AgentAdapter {
  readonly id = "claude-code";
  readonly displayName = "Claude Code";
  readonly capabilities: AgentCapabilities = {
    transport: "cli",
    implemented: true,
    streaming: true,
    cancel: true,
    toolCalls: true,
    fileEvents: true,
    resume: false,
    models: ["opus", "sonnet", "haiku"],
  };

  private readonly opts: ClaudeCodeAdapterOptions;

  constructor(opts: ClaudeCodeAdapterOptions = {}) {
    this.opts = opts;
  }

  private get binary(): string {
    return this.opts.binary ?? "claude";
  }

  async detect(): Promise<AgentAvailability> {
    const path = await findExecutable(this.binary);
    if (!path) return { available: false, reason: `\`${this.binary}\` not found on PATH` };
    const version = (await captureOutput(path, ["--version"])) ?? undefined;
    return { available: true, path, version };
  }

  buildArgs(input: Pick<AgentRunInput, "model">): string[] {
    const args = ["-p", "--output-format", "stream-json", "--verbose"];
    // `--model=<value>` so a value can never be parsed as a separate flag.
    if (input.model) args.push(`--model=${input.model}`);
    if (this.opts.permissionMode) args.push("--permission-mode", this.opts.permissionMode);
    if (this.opts.extraArgs) args.push(...this.opts.extraArgs);
    return args;
  }

  async *run(input: AgentRunInput, signal: AbortSignal): AsyncGenerator<AgentEvent> {
    const path = await findExecutable(this.binary);
    if (!path)
      throw new Error(`Claude Code CLI not available: \`${this.binary}\` not found on PATH`);
    if (signal.aborted) return; // cancelled while we were looking up the binary: never spawn

    const parser = new ClaudeStreamParser();
    let sawTerminal = false;

    for await (const ev of streamProcessLines({
      cmd: path,
      args: this.buildArgs(input),
      cwd: input.cwd,
      env: this.opts.env,
      stdin: input.renderedPrompt,
      signal,
      killGraceMs: this.opts.killGraceMs,
      exitGraceMs: this.opts.exitGraceMs,
    })) {
      if (ev.kind === "line") {
        for (const out of parser.push(ev.line)) {
          if (out.type === "done" || (out.type === "error" && out.fatal)) sawTerminal = true;
          yield out;
        }
        continue;
      }
      // process exited
      if (signal.aborted || sawTerminal) return;
      const stderr = ev.stderr.trim();
      const how = ev.signal ? `signal ${ev.signal}` : `code ${ev.code}`;
      yield {
        type: "error",
        fatal: true,
        message: `claude exited with ${how} without a result${stderr ? `: ${stderr.slice(0, 2_000)}` : ""}`,
      };
    }
  }
}
