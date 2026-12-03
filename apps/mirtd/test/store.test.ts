import { describe, expect, it } from "vite-plus/test";
import { join } from "node:path";
import { Store } from "../src/storage/store.ts";
import { NotFoundError } from "../src/core/util.ts";
import { MIGRATIONS } from "../src/storage/migrations.ts";
import { tmpDir } from "./helpers.ts";

function seed(store = new Store(":memory:")) {
  const project = store.createProject({ name: "Demo", rootPath: "/work/demo" });
  const session = store.createSession(project.id, "First session");
  return { store, project, session };
}

describe("Store", () => {
  it("migrates a fresh database and reopens an existing one idempotently", () => {
    const path = join(tmpDir(), "nested", "mirt.db");
    const a = new Store(path);
    expect(a.schemaVersion).toBe(MIGRATIONS.length);
    const p = a.createProject({ name: "Persisted", rootPath: "/x" });
    a.close();
    const b = new Store(path);
    expect(b.schemaVersion).toBe(MIGRATIONS.length);
    expect(b.getProject(p.id).name).toBe("Persisted");
    b.close();
  });

  it("creates, updates, lists and deletes projects and sessions", () => {
    const { store, project, session } = seed();
    expect(project.id).toMatch(/^prj_[0-9a-f]{32}$/);
    expect(store.listProjects()).toHaveLength(1);
    expect(store.updateProject(project.id, { name: "Renamed" }).name).toBe("Renamed");
    expect(store.listSessions(project.id).map((s) => s.id)).toEqual([session.id]);
    expect(store.updateSession(session.id, { title: "T2" }).title).toBe("T2");
    expect(() => store.getProject("prj_nope")).toThrow(NotFoundError);
    expect(() => store.createSession("prj_nope", "x")).toThrow(NotFoundError);
    store.deleteProject(project.id);
    expect(store.findSession(session.id)).toBeUndefined(); // cascade
  });

  it("records tasks with agent + model and keeps FIFO order", () => {
    const { store, session } = seed();
    const t1 = store.createTask({
      sessionId: session.id,
      prompt: "one",
      agentId: "mock",
      model: "mock-small",
    });
    const t2 = store.createTask({ sessionId: session.id, prompt: "two", agentId: "claude-code" });
    expect(t1).toMatchObject({
      status: "queued",
      agentId: "mock",
      model: "mock-small",
      projectId: session.projectId,
    });
    expect(t2.model).toBeNull();
    expect(store.listTasksByStatus("queued").map((t) => t.id)).toEqual([t1.id, t2.id]);
    const updated = store.updateTask(t1.id, {
      status: "succeeded",
      result: "ok",
      agentSessionId: "abc",
    });
    expect(updated).toMatchObject({
      status: "succeeded",
      result: "ok",
      agentSessionId: "abc",
      error: null,
    });
    expect(store.listTasks(session.id).map((t) => t.prompt)).toEqual(["one", "two"]);
    store.setTaskContext(t1.id, { version: 1, hello: "world" });
    expect(store.getTaskContext(t1.id)).toEqual({ version: 1, hello: "world" });
    expect(store.getTaskContext(t2.id)).toBeNull();
    // undefined fields are left untouched; null clears
    expect(store.updateTask(t1.id, { result: undefined, error: "e" })).toMatchObject({
      result: "ok",
      error: "e",
    });
    expect(store.updateTask(t1.id, { error: null }).error).toBeNull();
  });

  it("appends events with increasing seq and filters by scope and cursor", () => {
    const { store, project, session } = seed();
    const s2 = store.createSession(project.id, "other");
    const t1 = store.createTask({ sessionId: session.id, prompt: "a", agentId: "mock" });
    const t2 = store.createTask({ sessionId: s2.id, prompt: "b", agentId: "mock" });
    const base = { projectId: project.id };
    const e1 = store.appendEvent({
      ...base,
      taskId: t1.id,
      sessionId: session.id,
      type: "task.status",
      data: { status: "queued" },
    });
    const e2 = store.appendEvent({
      ...base,
      taskId: t2.id,
      sessionId: s2.id,
      type: "agent.message",
      data: { text: "x" },
    });
    const e3 = store.appendEvent({
      ...base,
      taskId: t1.id,
      sessionId: session.id,
      type: "agent.done",
      data: { result: "r" },
    });
    expect(e1.seq).toBeLessThan(e2.seq);
    expect(e2.seq).toBeLessThan(e3.seq);
    expect(store.listEvents({ sessionId: session.id }).map((e) => e.id)).toEqual([e1.id, e3.id]);
    expect(store.listEvents({ projectId: project.id, afterSeq: e1.seq }).map((e) => e.id)).toEqual([
      e2.id,
      e3.id,
    ]);
    expect(store.listEvents({ taskId: t1.id, limit: 1 })).toHaveLength(1);
    expect(e3.data).toEqual({ result: "r" });
  });

  it("returns an appended event exactly as a later read returns it", () => {
    const { store, project, session } = seed();
    const task = store.createTask({ sessionId: session.id, prompt: "a", agentId: "mock" });
    const data = { text: "x", model: undefined, usage: { tokens: 3 } };
    const appended = store.appendEvent({
      projectId: project.id,
      sessionId: session.id,
      taskId: task.id,
      type: "agent.message",
      data,
    });
    data.usage.tokens = 99;
    expect(appended).toStrictEqual(store.listEvents({ taskId: task.id })[0]);
    expect(appended.data).toStrictEqual({ text: "x", usage: { tokens: 3 } });
  });

  it("commits to a database file without an fsync per event", () => {
    const store = new Store(join(tmpDir(), "mirt.db"));
    expect(store.db.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    // 1 is NORMAL: fsync at WAL checkpoints, not on every commit.
    expect(store.db.prepare("PRAGMA synchronous").get()).toEqual({ synchronous: 1 });
    store.close();
  });

  it("stores project memory, pinned first then newest, with search and updates", () => {
    const { store, project, session } = seed();
    const a = store.addMemory({ projectId: project.id, kind: "fact", content: "Uses pnpm 100%" });
    const b = store.addMemory({
      projectId: project.id,
      kind: "decision",
      content: "Use SQLite",
      pinned: true,
      tags: ["db"],
    });
    const c = store.addMemory({
      projectId: project.id,
      sessionId: session.id,
      kind: "note",
      content: "Remember tests",
      source: "agent",
    });
    expect(store.listMemory(project.id).map((m) => m.id)).toEqual([b.id, c.id, a.id]);
    expect(store.listMemory(project.id, { kind: "decision" }).map((m) => m.id)).toEqual([b.id]);
    expect(store.listMemory(project.id, { query: "100%" }).map((m) => m.id)).toEqual([a.id]);
    expect(store.listMemory(project.id, { query: "_" })).toHaveLength(0); // LIKE wildcards are escaped
    expect(b).toMatchObject({ tags: ["db"], pinned: true, source: "user" });
    expect(c).toMatchObject({ sessionId: session.id, source: "agent" });
    const updated = store.updateMemory(a.id, { pinned: true, content: "Uses npm" });
    expect(updated).toMatchObject({ pinned: true, content: "Uses npm", kind: "fact" });
    store.deleteMemory(c.id);
    expect(() => store.getMemory(c.id)).toThrow(NotFoundError);
  });

  it("aggregates file references per path, most recent first", () => {
    const { store, project, session } = seed();
    const t1 = store.createTask({ sessionId: session.id, prompt: "a", agentId: "mock" });
    const t2 = store.createTask({ sessionId: session.id, prompt: "b", agentId: "mock" });
    store.addFileRef({ taskId: t1.id, path: "/work/demo/a.ts", action: "create" });
    store.addFileRef({ taskId: t1.id, path: "/work/demo/b.ts", action: "edit" });
    store.addFileRef({ taskId: t2.id, path: "/work/demo/a.ts", action: "edit" });
    const all = store.listFileSummaries({ projectId: project.id, sessionId: session.id });
    expect(all.map((f) => [f.path, f.lastAction, f.touchCount])).toEqual([
      ["/work/demo/a.ts", "edit", 2],
      ["/work/demo/b.ts", "edit", 1],
    ]);
    expect(
      store.listFileSummaries({ projectId: project.id, taskId: t1.id }).map((f) => f.path),
    ).toEqual(["/work/demo/b.ts", "/work/demo/a.ts"]);
  });
});
