import { describe, expect, it } from "vite-plus/test";
import { MockAdapter } from "../src/agents/mock.ts";
import type { AgentEvent, AgentRunInput } from "../src/agents/types.ts";
import type { ContextBundle } from "../src/context/bundle.ts";

const context: ContextBundle = {
  version: 1,
  project: { id: "prj_1", name: "P", rootPath: "/tmp" },
  session: { id: "ses_1", title: "S" },
  task: { id: "tsk_1", prompt: "", agentId: "mock", model: null },
  previousAgent: { agentId: "claude-code", model: null },
  memory: [],
  history: [],
  files: [],
  truncated: { memory: 0, history: 0, files: 0 },
};

function input(prompt: string): AgentRunInput {
  return { taskId: "tsk_1", prompt, model: null, cwd: "/tmp", context, renderedPrompt: prompt };
}

async function collect(it: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

describe("MockAdapter", () => {
  it("is always available and deterministic", async () => {
    const mock = new MockAdapter();
    expect(await mock.detect()).toEqual({ available: true, version: "mock" });
    const a = await collect(mock.run(input("hello"), new AbortController().signal));
    const b = await collect(mock.run(input("hello"), new AbortController().signal));
    expect(a).toEqual(b);
    expect(a.map((e) => e.type)).toEqual(["status", "message", "done"]);
    expect(a[1]).toMatchObject({ text: expect.stringContaining("handoff from claude-code") });
    expect(a.at(-1)).toMatchObject({ type: "done", result: "mock done: hello" });
    expect(mock.runs).toHaveLength(2);
  });

  it("emits tool calls and file changes for [mock:file=…]", async () => {
    const events = await collect(
      new MockAdapter().run(
        input("edit [mock:file=src/a.ts] [mock:file=b.md]"),
        new AbortController().signal,
      ),
    );
    expect(events.filter((e) => e.type === "file_change")).toEqual([
      { type: "file_change", path: "src/a.ts", action: "edit" },
      { type: "file_change", path: "b.md", action: "edit" },
    ]);
    expect(events.filter((e) => e.type === "tool_call")).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ type: "done", result: "mock done: edit" });
  });

  it("fails, throws, and honours abort on request", async () => {
    const failed = await collect(
      new MockAdapter().run(input("[mock:fail]"), new AbortController().signal),
    );
    expect(failed.at(-1)).toEqual({
      type: "error",
      message: "mock failure requested",
      fatal: true,
    });

    await expect(
      collect(new MockAdapter().run(input("[mock:throw]"), new AbortController().signal)),
    ).rejects.toThrow("crashed");

    const ac = new AbortController();
    const started = Date.now();
    setTimeout(() => ac.abort(), 20);
    const aborted = await collect(new MockAdapter().run(input("[mock:delay=5000]"), ac.signal));
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(aborted.some((e) => e.type === "done")).toBe(false);
  });
});
