import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import type {
  FileAction,
  FileRef,
  FileSummary,
  MemoryEntry,
  MemoryKind,
  MemorySource,
  Project,
  Session,
  Task,
  TaskStatus,
} from "../core/types.ts";
import { newId, NotFoundError, nowIso } from "../core/util.ts";
import type { PersistedEvent, PersistedEventType } from "../events/types.ts";
import { MIGRATIONS } from "./migrations.ts";

type Row = Record<string, unknown>;

const str = (v: unknown): string => String(v);
const strOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

function toProject(r: Row): Project {
  return {
    id: str(r.id),
    name: str(r.name),
    rootPath: str(r.root_path),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

function toSession(r: Row): Session {
  return {
    id: str(r.id),
    projectId: str(r.project_id),
    title: str(r.title),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

function toTask(r: Row): Task {
  return {
    id: str(r.id),
    sessionId: str(r.session_id),
    projectId: str(r.project_id),
    prompt: str(r.prompt),
    agentId: str(r.agent_id),
    model: strOrNull(r.model),
    status: str(r.status) as TaskStatus,
    result: strOrNull(r.result),
    error: strOrNull(r.error),
    agentSessionId: strOrNull(r.agent_session_id),
    createdAt: str(r.created_at),
    startedAt: strOrNull(r.started_at),
    finishedAt: strOrNull(r.finished_at),
  };
}

function toMemory(r: Row): MemoryEntry {
  return {
    id: str(r.id),
    projectId: str(r.project_id),
    sessionId: strOrNull(r.session_id),
    kind: str(r.kind) as MemoryKind,
    content: str(r.content),
    tags: JSON.parse(str(r.tags_json)) as string[],
    source: str(r.source) as MemorySource,
    pinned: Number(r.pinned) === 1,
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

function toEvent(r: Row): PersistedEvent {
  return {
    seq: Number(r.seq),
    id: str(r.id),
    type: str(r.type) as PersistedEventType,
    projectId: str(r.project_id),
    sessionId: str(r.session_id),
    taskId: str(r.task_id),
    data: JSON.parse(str(r.data_json)) as Record<string, unknown>,
    createdAt: str(r.created_at),
  };
}

export interface CreateTaskInput {
  sessionId: string;
  prompt: string;
  agentId: string;
  model?: string | null | undefined;
}

/** Fields left `undefined` are not changed; pass `null` to clear a nullable field. */
export type TaskPatch = Partial<
  Pick<Task, "status" | "result" | "error" | "agentSessionId" | "startedAt" | "finishedAt">
>;

export interface CreateMemoryInput {
  projectId: string;
  sessionId?: string | null | undefined;
  kind: MemoryKind;
  content: string;
  tags?: string[] | undefined;
  source?: MemorySource | undefined;
  pinned?: boolean | undefined;
}

export type MemoryPatch = Partial<Pick<MemoryEntry, "kind" | "content" | "tags" | "pinned">>;

export interface ListEventsQuery {
  projectId?: string | undefined;
  sessionId?: string | undefined;
  taskId?: string | undefined;
  /** Only events with seq strictly greater than this. */
  afterSeq?: number | undefined;
  limit?: number | undefined;
}

/**
 * All persistence for Mirt. Synchronous on purpose (node:sqlite is synchronous and fast for a
 * local, single-process workload); callers never hold transactions across awaits.
 */
export class Store {
  readonly db: DatabaseSync;
  // Every query text is one of a small fixed set of shapes, so each is compiled once.
  private readonly statements = new Map<string, StatementSync>();

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON;");
    if (path !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
      // Every agent event is its own commit, and FULL fsyncs each one (milliseconds, with the event
      // loop blocked). NORMAL fsyncs at WAL checkpoints instead: a crash of mirtd loses nothing and
      // the file stays consistent; only an OS crash or power loss can drop the last commits.
      this.db.exec("PRAGMA synchronous = NORMAL;");
    }
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.migrate();
  }

  close(): void {
    this.statements.clear();
    if (this.db.isOpen) this.db.close();
  }

  private migrate(): void {
    const current = Number((this.db.prepare("PRAGMA user_version").get() as Row).user_version);
    for (let v = current; v < MIGRATIONS.length; v++) {
      this.transaction(() => {
        this.db.exec(MIGRATIONS[v]!);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  get schemaVersion(): number {
    return Number((this.db.prepare("PRAGMA user_version").get() as Row).user_version);
  }

  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  private statement(sql: string): StatementSync {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }

  private get(sql: string, ...params: SQLInputValue[]): Row | undefined {
    return this.statement(sql).get(...params) as Row | undefined;
  }

  private all(sql: string, ...params: SQLInputValue[]): Row[] {
    return this.statement(sql).all(...params) as Row[];
  }

  private run(sql: string, ...params: SQLInputValue[]): number {
    return Number(this.statement(sql).run(...params).changes);
  }

  // ---------------------------------------------------------------- projects

  createProject(input: { name: string; rootPath: string }): Project {
    const now = nowIso();
    const id = newId("prj");
    this.run(
      "INSERT INTO projects (id, name, root_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      id,
      input.name,
      input.rootPath,
      now,
      now,
    );
    return this.getProject(id);
  }

  findProject(id: string): Project | undefined {
    const r = this.get("SELECT * FROM projects WHERE id = ?", id);
    return r ? toProject(r) : undefined;
  }

  getProject(id: string): Project {
    const p = this.findProject(id);
    if (!p) throw new NotFoundError("project", id);
    return p;
  }

  listProjects(): Project[] {
    return this.all("SELECT * FROM projects ORDER BY rowid").map(toProject);
  }

  updateProject(
    id: string,
    patch: { name?: string | undefined; rootPath?: string | undefined },
  ): Project {
    const p = this.getProject(id);
    this.run(
      "UPDATE projects SET name = ?, root_path = ?, updated_at = ? WHERE id = ?",
      patch.name ?? p.name,
      patch.rootPath ?? p.rootPath,
      nowIso(),
      id,
    );
    return this.getProject(id);
  }

  deleteProject(id: string): void {
    if (this.run("DELETE FROM projects WHERE id = ?", id) === 0)
      throw new NotFoundError("project", id);
  }

  // ---------------------------------------------------------------- sessions

  createSession(projectId: string, title: string): Session {
    this.getProject(projectId);
    const now = nowIso();
    const id = newId("ses");
    this.run(
      "INSERT INTO sessions (id, project_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      id,
      projectId,
      title,
      now,
      now,
    );
    return this.getSession(id);
  }

  findSession(id: string): Session | undefined {
    const r = this.get("SELECT * FROM sessions WHERE id = ?", id);
    return r ? toSession(r) : undefined;
  }

  getSession(id: string): Session {
    const s = this.findSession(id);
    if (!s) throw new NotFoundError("session", id);
    return s;
  }

  listSessions(projectId: string): Session[] {
    return this.all("SELECT * FROM sessions WHERE project_id = ? ORDER BY rowid", projectId).map(
      toSession,
    );
  }

  updateSession(id: string, patch: { title?: string | undefined }): Session {
    const s = this.getSession(id);
    this.run(
      "UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?",
      patch.title ?? s.title,
      nowIso(),
      id,
    );
    return this.getSession(id);
  }

  deleteSession(id: string): void {
    if (this.run("DELETE FROM sessions WHERE id = ?", id) === 0)
      throw new NotFoundError("session", id);
  }

  private touchSession(id: string): void {
    this.run("UPDATE sessions SET updated_at = ? WHERE id = ?", nowIso(), id);
  }

  // ---------------------------------------------------------------- tasks

  createTask(input: CreateTaskInput): Task {
    const session = this.getSession(input.sessionId);
    const id = newId("tsk");
    this.run(
      `INSERT INTO tasks (id, session_id, project_id, prompt, agent_id, model, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)`,
      id,
      session.id,
      session.projectId,
      input.prompt,
      input.agentId,
      input.model ?? null,
      nowIso(),
    );
    this.touchSession(session.id);
    return this.getTask(id);
  }

  findTask(id: string): Task | undefined {
    const r = this.get("SELECT * FROM tasks WHERE id = ?", id);
    return r ? toTask(r) : undefined;
  }

  getTask(id: string): Task {
    const t = this.findTask(id);
    if (!t) throw new NotFoundError("task", id);
    return t;
  }

  /** Tasks of a session in creation order. */
  listTasks(sessionId: string): Task[] {
    return this.all("SELECT * FROM tasks WHERE session_id = ? ORDER BY rowid", sessionId).map(
      toTask,
    );
  }

  /** Tasks with a given status across all sessions, in creation order (FIFO). */
  listTasksByStatus(status: TaskStatus): Task[] {
    return this.all("SELECT * FROM tasks WHERE status = ? ORDER BY rowid", status).map(toTask);
  }

  updateTask(id: string, patch: TaskPatch): Task {
    const cols: string[] = [];
    const vals: SQLInputValue[] = [];
    const map: Record<keyof TaskPatch, string> = {
      status: "status",
      result: "result",
      error: "error",
      agentSessionId: "agent_session_id",
      startedAt: "started_at",
      finishedAt: "finished_at",
    };
    for (const [key, col] of Object.entries(map) as [keyof TaskPatch, string][]) {
      if (patch[key] !== undefined) {
        cols.push(`${col} = ?`);
        vals.push((patch[key] ?? null) as SQLInputValue);
      }
    }
    if (cols.length > 0) {
      if (this.run(`UPDATE tasks SET ${cols.join(", ")} WHERE id = ?`, ...vals, id) === 0) {
        throw new NotFoundError("task", id);
      }
    }
    return this.getTask(id);
  }

  setTaskContext(id: string, context: unknown): void {
    this.run("UPDATE tasks SET context_json = ? WHERE id = ?", JSON.stringify(context), id);
  }

  getTaskContext(id: string): unknown {
    const r = this.get("SELECT context_json FROM tasks WHERE id = ?", id);
    if (!r) throw new NotFoundError("task", id);
    return r.context_json == null ? null : JSON.parse(str(r.context_json));
  }

  // ---------------------------------------------------------------- events

  appendEvent(input: {
    taskId: string;
    sessionId: string;
    projectId: string;
    type: PersistedEventType;
    data: Record<string, unknown>;
  }): PersistedEvent {
    const id = newId("evt");
    const dataJson = JSON.stringify(input.data);
    const createdAt = nowIso();
    const res = this.statement(
      `INSERT INTO events (id, task_id, session_id, project_id, type, data_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, input.taskId, input.sessionId, input.projectId, input.type, dataJson, createdAt);
    return {
      seq: Number(res.lastInsertRowid),
      id,
      type: input.type,
      projectId: input.projectId,
      sessionId: input.sessionId,
      taskId: input.taskId,
      // The stored form, as a later read returns it, and never the caller's own object.
      data: JSON.parse(dataJson) as Record<string, unknown>,
      createdAt,
    };
  }

  listEvents(q: ListEventsQuery): PersistedEvent[] {
    const where: string[] = ["seq > ?"];
    const params: SQLInputValue[] = [q.afterSeq ?? 0];
    if (q.projectId) {
      where.push("project_id = ?");
      params.push(q.projectId);
    }
    if (q.sessionId) {
      where.push("session_id = ?");
      params.push(q.sessionId);
    }
    if (q.taskId) {
      where.push("task_id = ?");
      params.push(q.taskId);
    }
    // Internal safety cap; the API validates its own page size (≤ 10000) and asks for one extra row.
    const limit = Math.min(Math.max(Math.floor(q.limit ?? 1000), 1), 100_000);
    return this.all(
      `SELECT * FROM events WHERE ${where.join(" AND ")} ORDER BY seq LIMIT ?`,
      ...params,
      limit,
    ).map(toEvent);
  }

  // ---------------------------------------------------------------- memory

  addMemory(input: CreateMemoryInput): MemoryEntry {
    this.getProject(input.projectId);
    const now = nowIso();
    const id = newId("mem");
    this.run(
      `INSERT INTO memory (id, project_id, session_id, kind, content, tags_json, source, pinned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.projectId,
      input.sessionId ?? null,
      input.kind,
      input.content,
      JSON.stringify(input.tags ?? []),
      input.source ?? "user",
      input.pinned ? 1 : 0,
      now,
      now,
    );
    return this.getMemory(id);
  }

  getMemory(id: string): MemoryEntry {
    const r = this.get("SELECT * FROM memory WHERE id = ?", id);
    if (!r) throw new NotFoundError("memory entry", id);
    return toMemory(r);
  }

  /** Project memory, pinned first, then newest first. */
  listMemory(
    projectId: string,
    opts: { kind?: MemoryKind | undefined; query?: string | undefined } = {},
  ): MemoryEntry[] {
    const where = ["project_id = ?"];
    const params: SQLInputValue[] = [projectId];
    if (opts.kind) {
      where.push("kind = ?");
      params.push(opts.kind);
    }
    if (opts.query) {
      // TODO: replace with FTS5 / embeddings for semantic retrieval.
      where.push("content LIKE ? ESCAPE '\\'");
      params.push(`%${opts.query.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    }
    return this.all(
      `SELECT * FROM memory WHERE ${where.join(" AND ")} ORDER BY pinned DESC, rowid DESC`,
      ...params,
    ).map(toMemory);
  }

  updateMemory(id: string, patch: MemoryPatch): MemoryEntry {
    const m = this.getMemory(id);
    this.run(
      "UPDATE memory SET kind = ?, content = ?, tags_json = ?, pinned = ?, updated_at = ? WHERE id = ?",
      patch.kind ?? m.kind,
      patch.content ?? m.content,
      JSON.stringify(patch.tags ?? m.tags),
      (patch.pinned ?? m.pinned) ? 1 : 0,
      nowIso(),
      id,
    );
    return this.getMemory(id);
  }

  deleteMemory(id: string): MemoryEntry {
    const m = this.getMemory(id);
    this.run("DELETE FROM memory WHERE id = ?", id);
    return m;
  }

  // ---------------------------------------------------------------- file refs

  addFileRef(input: { taskId: string; path: string; action: FileAction }): FileRef {
    const task = this.getTask(input.taskId);
    const id = newId("fil");
    const now = nowIso();
    this.run(
      "INSERT INTO file_refs (id, project_id, session_id, task_id, path, action, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id,
      task.projectId,
      task.sessionId,
      task.id,
      input.path,
      input.action,
      now,
    );
    return {
      id,
      projectId: task.projectId,
      sessionId: task.sessionId,
      taskId: task.id,
      path: input.path,
      action: input.action,
      createdAt: now,
    };
  }

  /** One row per path, most recently touched first. */
  listFileSummaries(q: {
    projectId: string;
    sessionId?: string | undefined;
    taskId?: string | undefined;
  }): FileSummary[] {
    const where = ["project_id = ?"];
    const params: SQLInputValue[] = [q.projectId];
    if (q.sessionId) {
      where.push("session_id = ?");
      params.push(q.sessionId);
    }
    if (q.taskId) {
      where.push("task_id = ?");
      params.push(q.taskId);
    }
    const rows = this.all(
      `SELECT path,
              COUNT(*) AS touch_count,
              MAX(rowid) AS last_rowid
         FROM file_refs
        WHERE ${where.join(" AND ")}
        GROUP BY path
        ORDER BY last_rowid DESC`,
      ...params,
    );
    return rows.map((r) => {
      const last = this.get(
        "SELECT action, created_at FROM file_refs WHERE rowid = ?",
        Number(r.last_rowid),
      )!;
      return {
        path: str(r.path),
        lastAction: str(last.action) as FileAction,
        touchCount: Number(r.touch_count),
        lastTouchedAt: str(last.created_at),
      };
    });
  }
}
