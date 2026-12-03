import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { ClaudeCodeAdapter } from "../src/agents/claude-code.ts";
import type { AgentEvent, AgentRunInput } from "../src/agents/types.ts";
import type { ContextBundle } from "../src/context/bundle.ts";
import { FAKE_CLAUDE, FIXTURES, tmpDir } from "./helpers.ts";

const context = { version: 1 } as unknown as ContextBundle;

function input(cwd: string, model: string | null = "sonnet"): AgentRunInput {
  return {
    taskId: "tsk_1",
    prompt: "Do it",
    model,
    cwd,
    context,
    renderedPrompt: "<mirt-context>…</mirt-context>\n\nDo it",
  };
}

async function collect(it: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

describe("ClaudeCodeAdapter (with a fake claude binary)", () => {
  it("detects availability and version, or explains why it is missing", async () => {
    expect(await new ClaudeCodeAdapter({ binary: FAKE_CLAUDE }).detect()).toEqual({
      available: true,
      path: FAKE_CLAUDE,
      version: "9.9.9 (Fake Claude)",
    });
    const missing = await new ClaudeCodeAdapter({
      binary: "definitely-not-a-real-claude-binary",
    }).detect();
    expect(missing).toMatchObject({
      available: false,
      reason: expect.stringContaining("not found on PATH"),
    });
  });

  it("spawns claude -p stream-json in the project root, sends the rendered prompt on stdin and streams events", async () => {
    const cwd = tmpDir();
    const record = join(cwd, "record.json");
    const adapter = new ClaudeCodeAdapter({
      binary: FAKE_CLAUDE,
      permissionMode: "acceptEdits",
      extraArgs: ["--max-turns", "5"],
      env: { ...process.env, FAKE_CLAUDE_RECORD: record },
    });
    const events = await collect(adapter.run(input(cwd), new AbortController().signal));
    const rec = JSON.parse(readFileSync(record, "utf8")) as {
      args: string[];
      cwd: string;
      stdin: string;
    };
    expect(rec.args).toEqual([
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--model=sonnet",
      "--permission-mode",
      "acceptEdits",
      "--max-turns",
      "5",
    ]);
    expect(rec.stdin).toBe("<mirt-context>…</mirt-context>\n\nDo it");
    expect(rec.cwd).toBe(cwd);
    expect(events[0]).toMatchObject({ type: "status", status: "started" });
    expect(events.filter((e) => e.type === "file_change")).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ type: "done", result: "Port bumped to 2." });
  });

  it("omits --model when no model is requested", () => {
    expect(new ClaudeCodeAdapter().buildArgs({ model: null })).toEqual([
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
    ]);
  });

  it("reports a fatal error with stderr when the CLI exits without a result", async () => {
    const adapter = new ClaudeCodeAdapter({
      binary: FAKE_CLAUDE,
      env: { ...process.env, FAKE_CLAUDE_MODE: "crash" },
    });
    const events = await collect(adapter.run(input(tmpDir()), new AbortController().signal));
    expect(events).toEqual([
      {
        type: "error",
        fatal: true,
        message: "claude exited with code 3 without a result: fatal: simulated crash",
      },
    ]);
  });

  it("surfaces error results from the stream", async () => {
    const adapter = new ClaudeCodeAdapter({
      binary: FAKE_CLAUDE,
      env: { ...process.env, FAKE_CLAUDE_FIXTURE: join(FIXTURES, "claude-error.jsonl") },
    });
    const events = await collect(adapter.run(input(tmpDir()), new AbortController().signal));
    expect(events.at(-1)).toEqual({
      type: "error",
      fatal: true,
      message: "claude reported an error: error_max_turns",
    });
  });

  it("kills the process on abort", async () => {
    const adapter = new ClaudeCodeAdapter({
      binary: FAKE_CLAUDE,
      killGraceMs: 200,
      env: { ...process.env, FAKE_CLAUDE_MODE: "hang" },
    });
    const ac = new AbortController();
    const events: AgentEvent[] = [];
    const started = Date.now();
    for await (const e of adapter.run(input(tmpDir()), ac.signal)) {
      events.push(e);
      if (e.type === "status") ac.abort();
    }
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(events.map((e) => e.type)).toEqual(["status"]);
  });

  it("throws a clear error when the binary is missing", async () => {
    const adapter = new ClaudeCodeAdapter({ binary: "definitely-not-a-real-claude-binary" });
    await expect(
      collect(adapter.run(input(tmpDir()), new AbortController().signal)),
    ).rejects.toThrow("not found on PATH");
  });
});
