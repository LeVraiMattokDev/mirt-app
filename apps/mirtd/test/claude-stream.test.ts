import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { ClaudeStreamParser } from "../src/agents/claude-stream.ts";
import type { AgentEvent } from "../src/agents/types.ts";
import { FIXTURES } from "./helpers.ts";

function parseFixture(name: string): { events: AgentEvent[]; parser: ClaudeStreamParser } {
  const parser = new ClaudeStreamParser();
  const events = readFileSync(join(FIXTURES, name), "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => parser.push(l));
  return { events, parser };
}

describe("ClaudeStreamParser", () => {
  it("normalizes a successful stream-json run", () => {
    const { events, parser } = parseFixture("claude-stream.jsonl");
    expect(events).toEqual([
      {
        type: "status",
        status: "started",
        agentSessionId: "0b7f3c2e-1111-4a2b-9c3d-abcdefabcdef",
        model: "claude-sonnet-test",
      },
      { type: "message", role: "assistant", text: "I'll read the config first." },
      {
        type: "tool_call",
        callId: "toolu_01",
        name: "Read",
        input: { file_path: "/work/demo/src/config.ts" },
      },
      { type: "tool_result", callId: "toolu_01", output: "export const port = 1;", isError: false },
      {
        type: "tool_call",
        callId: "toolu_02",
        name: "Edit",
        input: { file_path: "/work/demo/src/config.ts", old_string: "1", new_string: "2" },
      },
      {
        type: "tool_result",
        callId: "toolu_02",
        output: "The file has been updated.",
        isError: false,
      },
      { type: "file_change", path: "/work/demo/src/config.ts", action: "edit" },
      {
        type: "tool_call",
        callId: "toolu_03",
        name: "Write",
        input: { file_path: "/work/demo/NOTES.md", content: "hi" },
      },
      // the Write was denied: no file_change is recorded for NOTES.md
      { type: "tool_result", callId: "toolu_03", output: "permission denied", isError: true },
      { type: "message", role: "assistant", text: "Port bumped to 2." },
      {
        type: "done",
        result: "Port bumped to 2.",
        costUsd: 0.0123,
        usage: { input_tokens: 26, output_tokens: 17 },
      },
    ]);
    expect(parser.finished).toBe(true);
    expect(parser.sessionId).toBe("0b7f3c2e-1111-4a2b-9c3d-abcdefabcdef");
  });

  it("turns an error result into a fatal error", () => {
    const { events } = parseFixture("claude-error.jsonl");
    expect(events.at(-1)).toEqual({
      type: "error",
      fatal: true,
      message: "claude reported an error: error_max_turns",
    });
  });

  it("tolerates garbage and unknown message types", () => {
    const p = new ClaudeStreamParser();
    expect(p.push("not json")).toEqual([
      { type: "error", fatal: false, message: "unparsable output line: not json" },
    ]);
    expect(p.push("[1,2]")).toEqual([]);
    expect(p.push('{"type":"rate_limit_event"}')).toEqual([]);
    expect(p.push('{"type":"system","subtype":"compact_boundary"}')).toEqual([
      { type: "status", status: "system:compact_boundary" },
    ]);
    expect(
      p.push('{"type":"assistant","message":{"content":[{"type":"text","text":""}]}}'),
    ).toEqual([]);
    expect(p.push('{"type":"result","subtype":"success","is_error":false}')).toEqual([
      { type: "done", result: null, costUsd: undefined, usage: undefined },
    ]);
  });
});
