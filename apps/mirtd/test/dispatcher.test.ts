import { describe, expect, it } from "vite-plus/test";
import { MockAdapter } from "../src/agents/mock.ts";
import { AgentRegistry } from "../src/agents/registry.ts";
import { stubAdapters } from "../src/agents/stubs.ts";
import type { AgentEvent } from "../src/agents/types.ts";
import type { ContextBundle } from "../src/context/bundle.ts";
import { Dispatcher, DispatchError } from "../src/dispatch/dispatcher.ts";
import { EventBus } from "../src/events/bus.ts";
import type { MirtEvent } from "../src/events/types.ts";
import { Store } from "../src/storage/store.ts";
import { waitFor } from "./helpers.ts";

function setup(maxConcurrency = 2) {
  const store = new Store(":memory:");
  const bus = new EventBus();
  const alpha = new MockAdapter("mock-a", "Mock A");
  const beta = new MockAdapter("mock-b", "Mock B");
  const registry = new AgentRegistry([alpha, beta, ...stubAdapters()]);
  const dispatcher = new Dispatcher(store, bus, registry, { maxConcurrency });
  const events: MirtEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const project = store.createProject({ name: "P", rootPath: "/tmp" });
  const session = store.createSession(project.id, "S");
  return { store, bus, alpha, beta, dispatcher, events, project, session };
}

describe("Dispatcher", () => {
  it("runs a task end to end, persisting status, events and file refs", async () => {
    const { store, dispatcher, events, session, project } = setup();
    dispatcher.start();
    const task = dispatcher.enqueue({
      sessionId: session.id,
      prompt: "Fix [mock:file=/tmp/src/a.ts]",
      agentId: "mock-a",
      model: "mock-large",
    });
    await dispatcher.waitForIdle();

    const done = store.getTask(task.id);
    expect(done).toMatchObject({
      status: "succeeded",
      result: "mock-a done: Fix",
      agentId: "mock-a",
      model: "mock-large",
      error: null,
    });
    expect(done.agentSessionId).toBe(`mock-${task.id}`);
    expect(done.startedAt).not.toBeNull();
    expect(done.finishedAt).not.toBeNull();

    const persisted = store.listEvents({ taskId: task.id });
    expect(persisted.map((e) => e.type)).toEqual([
      "task.status",
      "task.status",
      "agent.status",
      "agent.message",
      "agent.tool_call",
      "agent.file_change",
      "agent.tool_result",
      "agent.done",
      "task.status",
    ]);
    expect(persisted.filter((e) => e.type === "task.status").map((e) => e.data.status)).toEqual([
      "queued",
      "running",
      "succeeded",
    ]);
    expect(events.map((e) => e.seq)).toEqual(persisted.map((e) => e.seq)); // bus mirrors the store
    expect(store.listFileSummaries({ projectId: project.id }).map((f) => f.path)).toEqual([
      "/tmp/src/a.ts",
    ]);
    expect((store.getTaskContext(task.id) as ContextBundle).task.id).toBe(task.id);
  });

  it("gives the next task in the session the handoff context from a different agent", async () => {
    const { store, dispatcher, session, project, beta } = setup();
    dispatcher.start();
    store.addMemory({ projectId: project.id, kind: "decision", content: "Use tabs" });
    dispatcher.enqueue({
      sessionId: session.id,
      prompt: "Step 1 [mock:file=/tmp/x.ts]",
      agentId: "mock-a",
    });
    const t2 = dispatcher.enqueue({ sessionId: session.id, prompt: "Step 2", agentId: "mock-b" });
    await dispatcher.waitForIdle();

    const ctx = beta.runs[0]!.context;
    expect(ctx.task.id).toBe(t2.id);
    expect(ctx.previousAgent).toEqual({ agentId: "mock-a", model: null });
    expect(ctx.history.map((h) => [h.agentId, h.result, h.files])).toEqual([
      ["mock-a", "mock-a done: Step 1", ["x.ts"]],
    ]);
    expect(ctx.memory.map((m) => m.content)).toEqual(["Use tabs"]);
    expect(beta.runs[0]!.renderedPrompt).toContain('previously done by agent "mock-a"');
    expect(store.getTask(t2.id).result).toBe("mock-b done: Step 2");
  });

  it("runs one task at a time per session, in FIFO order", async () => {
    const { store, dispatcher, session } = setup(4);
    dispatcher.start();
    const t1 = dispatcher.enqueue({
      sessionId: session.id,
      prompt: "a [mock:delay=50]",
      agentId: "mock-a",
    });
    const t2 = dispatcher.enqueue({ sessionId: session.id, prompt: "b", agentId: "mock-b" });
    expect(store.getTask(t1.id).status).toBe("running");
    expect(store.getTask(t2.id).status).toBe("queued");
    expect(dispatcher.runningCount).toBe(1);
    await dispatcher.waitForIdle();
    const [a, b] = [store.getTask(t1.id), store.getTask(t2.id)];
    expect(a.status).toBe("succeeded");
    expect(b.status).toBe("succeeded");
    expect(b.startedAt! >= a.finishedAt!).toBe(true);
  });

  it("caps concurrency across sessions", async () => {
    const { store, dispatcher, project } = setup(2);
    dispatcher.start();
    const sessions = [0, 1, 2].map((i) => store.createSession(project.id, `s${i}`));
    const tasks = sessions.map((s) =>
      dispatcher.enqueue({ sessionId: s.id, prompt: "[mock:delay=40]", agentId: "mock-a" }),
    );
    expect(tasks.map((t) => store.getTask(t.id).status)).toEqual(["running", "running", "queued"]);
    await dispatcher.waitForIdle();
    expect(tasks.map((t) => store.getTask(t.id).status)).toEqual([
      "succeeded",
      "succeeded",
      "succeeded",
    ]);
  });

  it("cancels queued and running tasks", async () => {
    const { store, dispatcher, session } = setup();
    dispatcher.start();
    const running = dispatcher.enqueue({
      sessionId: session.id,
      prompt: "[mock:delay=10000]",
      agentId: "mock-a",
    });
    const queued = dispatcher.enqueue({
      sessionId: session.id,
      prompt: "later",
      agentId: "mock-a",
    });

    expect((await dispatcher.cancel(queued.id)).status).toBe("cancelled");
    const started = Date.now();
    expect((await dispatcher.cancel(running.id)).status).toBe("cancelled");
    expect(Date.now() - started).toBeLessThan(2_000);
    await dispatcher.waitForIdle();
    expect(store.getTask(queued.id).startedAt).toBeNull();
    // cancelling a finished task is a no-op
    expect((await dispatcher.cancel(running.id)).status).toBe("cancelled");
  });

  it("marks tasks failed on agent errors, crashes and missing results, and keeps going", async () => {
    const { store, dispatcher, session } = setup();
    dispatcher.start();
    const failed = dispatcher.enqueue({
      sessionId: session.id,
      prompt: "[mock:fail]",
      agentId: "mock-a",
    });
    const crashed = dispatcher.enqueue({
      sessionId: session.id,
      prompt: "[mock:throw]",
      agentId: "mock-a",
    });
    const ok = dispatcher.enqueue({ sessionId: session.id, prompt: "fine", agentId: "mock-a" });
    await dispatcher.waitForIdle();
    expect(store.getTask(failed.id)).toMatchObject({
      status: "failed",
      error: "mock failure requested",
    });
    expect(store.getTask(crashed.id)).toMatchObject({
      status: "failed",
      error: "mock adapter crashed",
    });
    expect(store.listEvents({ taskId: crashed.id }).some((e) => e.type === "agent.error")).toBe(
      true,
    );
    expect(store.getTask(ok.id).status).toBe("succeeded");
  });

  it("rejects unknown and unimplemented agents up front", () => {
    const { dispatcher, session } = setup();
    expect(() =>
      dispatcher.enqueue({ sessionId: session.id, prompt: "x", agentId: "nope" }),
    ).toThrow(DispatchError);
    expect(() =>
      dispatcher.enqueue({ sessionId: session.id, prompt: "x", agentId: "codex" }),
    ).toThrow(/not implemented/);
  });

  it("recovers after a restart: interrupted tasks fail, queued tasks run", async () => {
    const { store, bus, session, alpha } = setup();
    const interrupted = store.createTask({
      sessionId: session.id,
      prompt: "was running",
      agentId: "mock-a",
    });
    store.updateTask(interrupted.id, { status: "running" });
    const pending = store.createTask({
      sessionId: session.id,
      prompt: "was queued",
      agentId: "mock-a",
    });

    const restarted = new Dispatcher(store, bus, new AgentRegistry([alpha]));
    restarted.start();
    await waitFor(
      () => store.getTask(pending.id).status === "succeeded",
      2_000,
      "queued task to run",
    );
    expect(store.getTask(interrupted.id)).toMatchObject({
      status: "failed",
      error: expect.stringContaining("interrupted"),
    });
  });

  it("stop() aborts running work and refuses new tasks", async () => {
    const { store, dispatcher, session } = setup();
    dispatcher.start();
    const t = dispatcher.enqueue({
      sessionId: session.id,
      prompt: "[mock:delay=10000]",
      agentId: "mock-a",
    });
    await dispatcher.stop();
    expect(store.getTask(t.id).status).toBe("cancelled");
    expect(() =>
      dispatcher.enqueue({ sessionId: session.id, prompt: "x", agentId: "mock-a" }),
    ).toThrow(/stopped/);
  });

  it("fails a task whose agent reports done with isError", async () => {
    const store = new Store(":memory:");
    const errorDone = {
      id: "err-done",
      displayName: "x",
      capabilities: new MockAdapter().capabilities,
      detect: async () => ({ available: true }),
      async *run(): AsyncGenerator<AgentEvent> {
        yield { type: "done", result: "model refused", isError: true };
      },
    };
    const dispatcher = new Dispatcher(store, new EventBus(), new AgentRegistry([errorDone]));
    const project = store.createProject({ name: "P", rootPath: "/tmp" });
    const session = store.createSession(project.id, "S");
    dispatcher.start();
    const t = dispatcher.enqueue({ sessionId: session.id, prompt: "x", agentId: "err-done" });
    await dispatcher.waitForIdle();
    expect(store.getTask(t.id)).toMatchObject({ status: "failed", error: "model refused" });
  });

  it("registers a task as running before announcing it, so listeners can cancel it immediately", async () => {
    const { store, bus, dispatcher, session } = setup();
    dispatcher.start();
    const cancels: Promise<unknown>[] = [];
    bus.subscribe((e) => {
      if (e.type === "task.status" && e.data.status === "running")
        cancels.push(dispatcher.cancel(e.taskId!));
    });
    const t = dispatcher.enqueue({
      sessionId: session.id,
      prompt: "[mock:delay=10000]",
      agentId: "mock-a",
    });
    await Promise.all(cancels);
    await dispatcher.waitForIdle();
    expect(store.getTask(t.id).status).toBe("cancelled");
  });
});
