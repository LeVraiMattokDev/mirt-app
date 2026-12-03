import { describe, expect, it, vi } from "vite-plus/test";
import {
  buildContextBundle,
  renderContextBundle,
  renderContextPreamble,
} from "../src/context/bundle.ts";
import { Store } from "../src/storage/store.ts";

function setup() {
  const store = new Store(":memory:");
  const project = store.createProject({ name: "Demo", rootPath: "/work/demo" });
  const session = store.createSession(project.id, "Refactor auth");
  const finished = (
    prompt: string,
    agentId: string,
    model: string | null,
    result: string,
    files: string[] = [],
  ) => {
    const t = store.createTask({ sessionId: session.id, prompt, agentId, model });
    for (const f of files) store.addFileRef({ taskId: t.id, path: f, action: "edit" });
    return store.updateTask(t.id, {
      status: "succeeded",
      result,
      finishedAt: "2026-01-01T00:00:00.000Z",
    });
  };
  return { store, project, session, finished };
}

describe("context bundle", () => {
  it("is minimal for the first task of a session", () => {
    const { store, project, session } = setup();
    const task = store.createTask({ sessionId: session.id, prompt: "Start", agentId: "mock" });
    const b = buildContextBundle(store, task);
    expect(b).toEqual({
      version: 1,
      project: { id: project.id, name: "Demo", rootPath: "/work/demo" },
      session: { id: session.id, title: "Refactor auth" },
      task: { id: task.id, prompt: "Start", agentId: "mock", model: null },
      previousAgent: null,
      memory: [],
      history: [],
      files: [],
      truncated: { memory: 0, history: 0, files: 0 },
    });
    expect(renderContextBundle(b)).toBe(
      [
        '<mirt-context version="1">',
        "# Shared context (provided by Mirt)",
        "",
        "Project: Demo (root: /work/demo)",
        "Session: Refactor auth",
        "</mirt-context>",
        "",
        "# Current task",
        "",
        "Start",
      ].join("\n"),
    );
  });

  it("hands off memory, prior results and files when the agent changes", () => {
    const { store, project, session, finished } = setup();
    store.addMemory({
      projectId: project.id,
      kind: "decision",
      content: "Use JWT\nwith rotation",
      pinned: true,
      tags: ["auth"],
    });
    store.addMemory({ projectId: project.id, kind: "fact", content: "Node 24" });
    const t1 = finished("Add login route", "claude-code", "sonnet", "Added POST /login", [
      "/work/demo/src/login.ts",
      "/elsewhere/x.ts",
    ]);
    const current = store.createTask({
      sessionId: session.id,
      prompt: "Write tests for login",
      agentId: "codex",
      model: "gpt-x",
    });
    const later = store.createTask({ sessionId: session.id, prompt: "later", agentId: "mock" }); // must not leak in

    const b = buildContextBundle(store, current);
    expect(b.previousAgent).toEqual({ agentId: "claude-code", model: "sonnet" });
    expect(b.memory.map((m) => m.content)).toEqual(["Use JWT\nwith rotation", "Node 24"]);
    expect(b.history).toEqual([
      {
        taskId: t1.id,
        agentId: "claude-code",
        model: "sonnet",
        status: "succeeded",
        prompt: "Add login route",
        result: "Added POST /login",
        files: ["/elsewhere/x.ts", "src/login.ts"],
        finishedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    expect(b.files.map((f) => f.path)).toEqual(["/elsewhere/x.ts", "src/login.ts"]);
    expect(JSON.stringify(b)).not.toContain(later.id);

    const text = renderContextBundle(b);
    expect(text).toContain(
      'Handoff: you are continuing work previously done by agent "claude-code" (model sonnet).',
    );
    expect(text).toContain("- (decision, pinned) [auth] Use JWT with rotation");
    expect(text).toContain("### 1. claude-code / sonnet: succeeded");
    expect(text).toContain("Outcome: Added POST /login");
    expect(text).toContain("- src/login.ts (edit, 1x)");
    expect(text.endsWith("# Current task\n\nWrite tests for login")).toBe(true);
    expect(renderContextBundle(b)).toBe(text); // deterministic
  });

  it("does not flag a handoff when the same agent and model continue", () => {
    const { store, session, finished } = setup();
    finished("a", "mock", null, "ok");
    const t = store.createTask({ sessionId: session.id, prompt: "b", agentId: "mock" });
    expect(buildContextBundle(store, t).previousAgent).toBeNull();
    const t2 = store.createTask({
      sessionId: session.id,
      prompt: "c",
      agentId: "mock",
      model: "mock-large",
    });
    expect(buildContextBundle(store, t2).previousAgent).toEqual({ agentId: "mock", model: null });
  });

  it("includes failed tasks with their error and skips queued/running ones", () => {
    const { store, session } = setup();
    const failed = store.createTask({ sessionId: session.id, prompt: "boom", agentId: "mock" });
    store.updateTask(failed.id, { status: "failed", error: "exit 1" });
    const running = store.createTask({
      sessionId: session.id,
      prompt: "in flight",
      agentId: "mock",
    });
    store.updateTask(running.id, { status: "running" });
    const t = store.createTask({ sessionId: session.id, prompt: "next", agentId: "mock" });
    const b = buildContextBundle(store, t);
    expect(b.history.map((h) => [h.status, h.result])).toEqual([["failed", "ERROR: exit 1"]]);
  });

  it("applies count limits and reports truncation", () => {
    const { store, project, session, finished } = setup();
    for (let i = 0; i < 5; i++)
      finished(`task ${i}`, "mock", null, `result ${i}`, [`/work/demo/f${i}.ts`]);
    for (let i = 0; i < 4; i++)
      store.addMemory({ projectId: project.id, kind: "note", content: `note ${i}` });
    const t = store.createTask({ sessionId: session.id, prompt: "go", agentId: "mock" });
    const b = buildContextBundle(store, t, {
      maxHistory: 2,
      maxMemory: 3,
      maxFiles: 1,
      maxResultChars: 5,
    });
    expect(b.history.map((h) => h.prompt)).toEqual(["task 3", "task 4"]);
    expect(b.history[0]!.result).toBe("resu…");
    expect(b.memory.map((m) => m.content)).toEqual(["note 3", "note 2", "note 1"]);
    expect(b.files.map((f) => f.path)).toEqual(["f4.ts"]);
    expect(b.truncated).toEqual({ memory: 1, history: 3, files: 4 });
    expect(renderContextBundle(b)).toContain("(3 earlier tasks omitted)");
  });

  it("looks up files only for the history it keeps, however long the session is", () => {
    const { store, session, finished } = setup();
    for (let i = 0; i < 30; i++) finished(`Task ${i}`, "mock", null, `Result ${i}`, [`f${i}.ts`]);
    const task = store.createTask({ sessionId: session.id, prompt: "Next", agentId: "mock" });
    const listFileSummaries = vi.spyOn(store, "listFileSummaries");
    const b = buildContextBundle(store, task, { maxHistory: 2 });
    expect(b.history.map((h) => h.files)).toEqual([["f28.ts"], ["f29.ts"]]);
    expect(b.truncated.history).toBe(28);
    // One lookup per kept task, plus the session's own file list.
    expect(listFileSummaries).toHaveBeenCalledTimes(3);
  });

  it("enforces the total character budget: history first, then unpinned memory, never pinned", () => {
    const { store, project, session, finished } = setup();
    const big = "x".repeat(400);
    store.addMemory({
      projectId: project.id,
      kind: "decision",
      content: `PINNED ${big}`,
      pinned: true,
    });
    store.addMemory({ projectId: project.id, kind: "note", content: `old ${big}` });
    store.addMemory({ projectId: project.id, kind: "note", content: `new ${big}` });
    for (let i = 0; i < 3; i++) finished(`t${i}`, "mock", null, big);
    const t = store.createTask({ sessionId: session.id, prompt: "go", agentId: "mock" });

    const roomy = buildContextBundle(store, t, { maxTotalChars: 100_000 });
    expect(roomy.history).toHaveLength(3);

    const tight = buildContextBundle(store, t, { maxTotalChars: 1_200 });
    expect(renderContextBundle(tight).length).toBeLessThanOrEqual(1_200);
    expect(tight.history).toHaveLength(0);
    expect(tight.memory.map((m) => m.content.slice(0, 6))).toEqual(["PINNED", "new xx"]);

    const tiny = buildContextBundle(store, t, { maxTotalChars: 10 });
    expect(tiny.memory.map((m) => m.pinned)).toEqual([true]); // pinned memory survives
  });

  it("measures the budget on the shared context only, so a huge prompt does not erase the handoff", () => {
    const { store, project, session, finished } = setup();
    store.addMemory({ projectId: project.id, kind: "note", content: "unpinned note" });
    finished("earlier", "claude-code", null, "did the thing");
    const huge = "p".repeat(30_000); // > default maxTotalChars (24k)
    const t = store.createTask({ sessionId: session.id, prompt: huge, agentId: "mock" });
    const b = buildContextBundle(store, t);
    expect(b.history.map((h) => h.result)).toEqual(["did the thing"]);
    expect(b.memory.map((m) => m.content)).toEqual(["unpinned note"]);
    expect(renderContextBundle(b)).toContain(huge);
    expect(renderContextPreamble(b)).not.toContain(huge);
    expect(renderContextBundle(b).startsWith(renderContextPreamble(b))).toBe(true);
  });

  it("maxHistory 0 means no history (not all of it)", () => {
    const { store, session, finished } = setup();
    finished("a", "mock", null, "ok");
    finished("b", "mock", null, "ok");
    const t = store.createTask({ sessionId: session.id, prompt: "c", agentId: "mock" });
    const b = buildContextBundle(store, t, { maxHistory: 0, maxMemory: 0, maxFiles: 0 });
    expect(b.history).toEqual([]);
    expect(b.truncated.history).toBe(2);
  });

  it("ignores tasks cancelled before they started for history and previousAgent", () => {
    const { store, session, finished } = setup();
    finished("real work", "claude-code", "opus", "done");
    const never = store.createTask({
      sessionId: session.id,
      prompt: "never ran",
      agentId: "codex",
    });
    store.updateTask(never.id, { status: "cancelled", error: "cancelled before start" });
    const started = store.createTask({ sessionId: session.id, prompt: "x", agentId: "mock" });
    const b = buildContextBundle(store, started);
    expect(b.previousAgent).toEqual({ agentId: "claude-code", model: "opus" });
    expect(b.history.map((h) => h.prompt)).toEqual(["real work"]);
  });
});
