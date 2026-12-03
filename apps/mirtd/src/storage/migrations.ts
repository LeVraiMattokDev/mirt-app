/**
 * Ordered schema migrations. Index `i` migrates from `user_version = i` to `i + 1`.
 * Never edit a released migration; append a new one.
 */
export const MIGRATIONS: readonly string[] = [
  /* v1: initial schema */ `
  CREATE TABLE projects (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    root_path   TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );

  CREATE TABLE sessions (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX sessions_project ON sessions(project_id);

  CREATE TABLE tasks (
    id                TEXT PRIMARY KEY,
    session_id        TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    project_id        TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    prompt            TEXT NOT NULL,
    agent_id          TEXT NOT NULL,
    model             TEXT,
    status            TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
    result            TEXT,
    error             TEXT,
    agent_session_id  TEXT,
    context_json      TEXT,
    created_at        TEXT NOT NULL,
    started_at        TEXT,
    finished_at       TEXT
  );
  CREATE INDEX tasks_session ON tasks(session_id);
  CREATE INDEX tasks_status ON tasks(status);

  CREATE TABLE events (
    seq         INTEGER PRIMARY KEY AUTOINCREMENT,
    id          TEXT NOT NULL UNIQUE,
    task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    type        TEXT NOT NULL,
    data_json   TEXT NOT NULL,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX events_session ON events(session_id, seq);
  CREATE INDEX events_task ON events(task_id, seq);

  CREATE TABLE memory (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    session_id  TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('fact','decision','note','summary')),
    content     TEXT NOT NULL,
    tags_json   TEXT NOT NULL DEFAULT '[]',
    source      TEXT NOT NULL CHECK (source IN ('user','agent','system')),
    pinned      INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX memory_project ON memory(project_id);

  CREATE TABLE file_refs (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    path        TEXT NOT NULL,
    action      TEXT NOT NULL,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX file_refs_session ON file_refs(session_id, path);
  CREATE INDEX file_refs_project ON file_refs(project_id, path);
  `,
];
