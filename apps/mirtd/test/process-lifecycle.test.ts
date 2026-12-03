import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { ClaudeCodeAdapter } from "../src/agents/claude-code.ts";
import { streamProcessLines } from "../src/agents/process.ts";
import { AgentRegistry } from "../src/agents/registry.ts";
import type { AgentEvent, AgentRunInput } from "../src/agents/types.ts";
import type { ContextBundle } from "../src/context/bundle.ts";
import { Dispatcher } from "../src/dispatch/dispatcher.ts";
import { EventBus } from "../src/events/bus.ts";
import { Store } from "../src/storage/store.ts";
import { FAKE_CLAUDE, isAlive, tmpDir, waitFor } from "./helpers.ts";

// Regression tests for agent child-process lifecycle (PR #1 review, blocker 1).
const posix = process.platform !== "win32";

function setup(
  mode: string,
  extra: Record<string, string> = {},
  opts: { killGraceMs?: number; exitGraceMs?: number } = {},
) {
  const dir = tmpDir();
  const files = {
    record: join(dir, "record.json"),
    log: join(dir, "log.txt"),
    pidfile: join(dir, "gc.pid"),
  };
  const adapter = new ClaudeCodeAdapter({
    binary: FAKE_CLAUDE,
    killGraceMs: opts.killGraceMs ?? 300,
    exitGraceMs: opts.exitGraceMs,
    env: {
      ...process.env,
      FAKE_CLAUDE_MODE: mode,
      FAKE_CLAUDE_RECORD: files.record,
      FAKE_CLAUDE_LOG: files.log,
      FAKE_CLAUDE_PIDFILE: files.pidfile,
      ...extra,
    },
  });
  const input: AgentRunInput = {
    taskId: "tsk_1",
    prompt: "p",
    model: null,
    cwd: dir,
    context: { version: 1 } as unknown as ContextBundle,
    renderedPrompt: "p",
  };
  const pid = () => (JSON.parse(readFileSync(files.record, "utf8")) as { pid: number }).pid;
  const gcPid = () => Number(readFileSync(files.pidfile, "utf8"));
  const log = () => (existsSync(files.log) ? readFileSync(files.log, "utf8") : "");
  return { dir, files, adapter, input, pid, gcPid, log };
}

describe("agent process lifecycle", () => {
  it("streamProcessLines does not spawn anything when the signal is already aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const events: unknown[] = [];
    // A missing binary would make spawn fail; a pre-aborted run must not even try.
    for await (const e of streamProcessLines({
      cmd: join(tmpDir(), "missing-binary"),
      args: [],
      cwd: tmpDir(),
      signal: ac.signal,
    })) {
      events.push(e);
    }
    expect(events).toEqual([]);
  });

  it("never spawns the CLI for an already-aborted task", async () => {
    const { adapter, input, files } = setup("replay");
    const ac = new AbortController();
    ac.abort();
    const events: AgentEvent[] = [];
    for await (const e of adapter.run(input, ac.signal)) events.push(e);
    expect(events).toEqual([]);
    expect(existsSync(files.log)).toBe(false);
  });

  it("SIGKILLs a CLI that ignores SIGTERM on cancel, and only returns once it is dead", async () => {
    const { adapter, input, pid, log } = setup("ignore-term", {}, { killGraceMs: 300 });
    const ac = new AbortController();
    const started = Date.now();
    for await (const e of adapter.run(input, ac.signal)) {
      if (e.type === "status") {
        ac.abort();
        break; // like the dispatcher: stop consuming right after aborting
      }
    }
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(log()).toContain("sigterm-ignored");
    expect(isAlive(pid())).toBe(false); // leader is reaped before the run returns
  });

  it.runIf(posix)(
    "kills tool subprocesses (grandchildren holding stdout) on cancel without hanging",
    async () => {
      const { adapter, input, pid, gcPid } = setup("grandchild");
      const ac = new AbortController();
      const started = Date.now();
      for await (const e of adapter.run(input, ac.signal)) if (e.type === "status") ac.abort();
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(isAlive(pid())).toBe(false); // leader is reaped before the run returns
      await waitFor(() => !isAlive(gcPid()), 2_000, "process to die");
    },
  );

  it.runIf(posix)(
    "does not hang when a leftover grandchild keeps stdout open after a normal exit",
    async () => {
      const { adapter, input, gcPid } = setup("orphan");
      const events: AgentEvent[] = [];
      const started = Date.now();
      for await (const e of adapter.run(input, new AbortController().signal)) events.push(e);
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(events.at(-1)).toMatchObject({ type: "done", result: "Port bumped to 2." });
      await waitFor(() => !isAlive(gcPid()), 2_000, "process to die");
    },
  );

  it("lets the CLI exit on its own after its result instead of SIGTERMing it, and waits for that exit", async () => {
    const { adapter, input, pid, log } = setup(
      "linger",
      { FAKE_CLAUDE_LINGER_MS: "300" },
      { exitGraceMs: 3_000 },
    );
    const started = Date.now();
    for await (const e of adapter.run(input, new AbortController().signal)) {
      if (e.type === "done") break; // what the dispatcher does
    }
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    expect(log()).not.toContain("sigterm");
    expect(log()).toMatch(/^exit /m);
    expect(isAlive(pid())).toBe(false); // leader is reaped before the run returns
  });

  it("stops a CLI that does not exit after its result once the exit grace period is over", async () => {
    const { adapter, input, pid, log } = setup(
      "linger",
      { FAKE_CLAUDE_LINGER_MS: "60000" },
      { exitGraceMs: 200 },
    );
    const started = Date.now();
    for await (const e of adapter.run(input, new AbortController().signal))
      if (e.type === "done") break;
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(log()).toContain("sigterm");
    expect(isAlive(pid())).toBe(false); // leader is reaped before the run returns
  });

  describe("through the dispatcher", () => {
    function dispatcherWith(adapter: ClaudeCodeAdapter) {
      const store = new Store(":memory:");
      const dispatcher = new Dispatcher(store, new EventBus(), new AgentRegistry([adapter]), {
        maxConcurrency: 4,
      });
      const project = store.createProject({ name: "P", rootPath: tmpDir() });
      const session = store.createSession(project.id, "S");
      dispatcher.start();
      return { store, dispatcher, session };
    }

    it("does not start the next task of a session until the previous agent process has exited", async () => {
      const { adapter, log } = setup(
        "linger",
        { FAKE_CLAUDE_LINGER_MS: "200" },
        { exitGraceMs: 3_000 },
      );
      const { store, dispatcher, session } = dispatcherWith(adapter);
      const t1 = dispatcher.enqueue({
        sessionId: session.id,
        prompt: "one",
        agentId: "claude-code",
      });
      const t2 = dispatcher.enqueue({
        sessionId: session.id,
        prompt: "two",
        agentId: "claude-code",
      });
      await dispatcher.waitForIdle();
      expect([store.getTask(t1.id).status, store.getTask(t2.id).status]).toEqual([
        "succeeded",
        "succeeded",
      ]);
      const lines = log()
        .trim()
        .split("\n")
        .map((l) => l.split(" ")[0]);
      expect(lines).toEqual(["start", "exit", "start", "exit"]); // never two agent processes at once
    });

    it("cancel() resolves only after the agent process is dead, then the session moves on", async () => {
      const { adapter, pid, log } = setup("ignore-term", {}, { killGraceMs: 300 });
      const { store, dispatcher, session } = dispatcherWith(adapter);
      const t1 = dispatcher.enqueue({
        sessionId: session.id,
        prompt: "one",
        agentId: "claude-code",
      });
      await waitFor(
        () => store.listEvents({ taskId: t1.id }).some((e) => e.type === "agent.status"),
        5_000,
        "agent start",
      );
      const cancelled = await dispatcher.cancel(t1.id);
      expect(cancelled.status).toBe("cancelled");
      expect(isAlive(pid())).toBe(false); // leader is reaped before the run returns
      expect(dispatcher.runningCount).toBe(0);
      expect(log()).toContain("sigterm-ignored");
    });
  });
});
