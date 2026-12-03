import type { FileAction } from "../core/types.ts";
import type { AgentEvent } from "./types.ts";

/**
 * Parser for Claude Code's `--output-format stream-json` (JSON Lines) output.
 *
 * Message shapes handled (Claude Code CLI ≥ 1.x / 2.x):
 *   {"type":"system","subtype":"init","session_id":…,"model":…,"cwd":…,"tools":[…]}
 *   {"type":"assistant","message":{"content":[{"type":"text","text":…},{"type":"tool_use","id":…,"name":…,"input":{…}}]}}
 *   {"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":…,"content":…,"is_error":bool}]}}
 *   {"type":"result","subtype":"success"|"error_*","is_error":bool,"result":…,"total_cost_usd":…,"usage":{…}}
 * Unknown types are ignored (forward compatible); malformed lines become non-fatal errors.
 * `file_change` is emitted after the tool's successful `tool_result`, never for failed or denied edits.
 */

const FILE_TOOLS: Record<string, FileAction> = {
  Write: "write",
  Edit: "edit",
  MultiEdit: "edit",
  NotebookEdit: "edit",
};

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function toolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((c) =>
        isObj(c) && c.type === "text" && typeof c.text === "string"
          ? c.text
          : isObj(c)
            ? `[${String(c.type)}]`
            : "",
      )
      .join("\n");
  }
  return content == null ? "" : JSON.stringify(content);
}

export class ClaudeStreamParser {
  /** Set once the stream has produced its terminal `result` message. */
  finished = false;
  sessionId: string | null = null;
  /** File changes announced by a tool call, recorded only once its tool_result succeeds. */
  private readonly pendingFileChanges = new Map<
    string,
    Extract<AgentEvent, { type: "file_change" }>
  >();

  push(line: string): AgentEvent[] {
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      return [
        { type: "error", fatal: false, message: `unparsable output line: ${line.slice(0, 200)}` },
      ];
    }
    if (!isObj(msg)) return [];
    if (typeof msg.session_id === "string") this.sessionId = msg.session_id;

    switch (msg.type) {
      case "system":
        return this.onSystem(msg);
      case "assistant":
        return this.onAssistant(msg);
      case "user":
        return this.onUser(msg);
      case "result":
        return this.onResult(msg);
      default:
        return []; // stream_event (partial chunks), rate-limit notices, future types…
    }
  }

  private onSystem(msg: Json): AgentEvent[] {
    if (msg.subtype === "init") {
      return [
        {
          type: "status",
          status: "started",
          agentSessionId: typeof msg.session_id === "string" ? msg.session_id : undefined,
          model: typeof msg.model === "string" ? msg.model : undefined,
        },
      ];
    }
    return typeof msg.subtype === "string"
      ? [{ type: "status", status: `system:${msg.subtype}` }]
      : [];
  }

  private onAssistant(msg: Json): AgentEvent[] {
    const message = isObj(msg.message) ? msg.message : undefined;
    const content = Array.isArray(message?.content) ? message.content : [];
    const out: AgentEvent[] = [];
    for (const block of content) {
      if (!isObj(block)) continue;
      if (block.type === "text" && typeof block.text === "string" && block.text.length > 0) {
        out.push({ type: "message", role: "assistant", text: block.text });
      } else if (block.type === "tool_use") {
        const name = String(block.name ?? "unknown");
        const callId = String(block.id ?? "");
        out.push({ type: "tool_call", callId, name, input: block.input ?? {} });
        const action = FILE_TOOLS[name];
        const input = isObj(block.input) ? block.input : {};
        const path = input.file_path ?? input.notebook_path;
        if (action && typeof path === "string")
          this.pendingFileChanges.set(callId, { type: "file_change", path, action });
      }
      // `thinking` / `redacted_thinking` blocks are intentionally not surfaced.
    }
    return out;
  }

  private onUser(msg: Json): AgentEvent[] {
    const message = isObj(msg.message) ? msg.message : undefined;
    const content = Array.isArray(message?.content) ? message.content : [];
    const out: AgentEvent[] = [];
    for (const block of content) {
      if (isObj(block) && block.type === "tool_result") {
        const callId = String(block.tool_use_id ?? "");
        const isError = block.is_error === true;
        out.push({ type: "tool_result", callId, output: toolResultText(block.content), isError });
        const change = this.pendingFileChanges.get(callId);
        this.pendingFileChanges.delete(callId);
        if (change && !isError) out.push(change);
      }
    }
    return out;
  }

  private onResult(msg: Json): AgentEvent[] {
    this.finished = true;
    const result = typeof msg.result === "string" ? msg.result : null;
    const isError =
      msg.is_error === true || (typeof msg.subtype === "string" && msg.subtype !== "success");
    if (isError) {
      const reason = result ?? (typeof msg.subtype === "string" ? msg.subtype : "unknown error");
      return [{ type: "error", fatal: true, message: `claude reported an error: ${reason}` }];
    }
    return [
      {
        type: "done",
        result,
        costUsd: typeof msg.total_cost_usd === "number" ? msg.total_cost_usd : undefined,
        usage: isObj(msg.usage) ? msg.usage : undefined,
      },
    ];
  }
}
