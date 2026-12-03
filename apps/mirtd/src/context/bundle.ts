import { isAbsolute, relative, sep } from "node:path";
import type {
  FileAction,
  MemoryKind,
  MemorySource,
  Project,
  Session,
  Task,
  TaskStatus,
} from "../core/types.ts";
import { TERMINAL_TASK_STATUSES } from "../core/types.ts";
import { truncate } from "../core/util.ts";
import type { Store } from "../storage/store.ts";

/**
 * Context handoff bundle (format version 1).
 *
 * Built right before a task starts and handed to whichever agent runs it, so that switching
 * agent/model mid-session keeps project memory, recent history and touched files.
 * The format is plain JSON and stable; bump `version` on breaking changes.
 */
export interface ContextBundle {
  version: 1;
  project: { id: string; name: string; rootPath: string };
  session: { id: string; title: string };
  task: { id: string; prompt: string; agentId: string; model: string | null };
  /** The agent/model of the previous finished task, when it differs from the current one. */
  previousAgent: { agentId: string; model: string | null } | null;
  memory: BundleMemoryItem[];
  /** Prior finished tasks of this session, oldest → newest. */
  history: BundleHistoryItem[];
  /** Files touched in this session, most recent first; paths relative to the project root when possible. */
  files: BundleFileItem[];
  /** Number of items dropped by limits. */
  truncated: { memory: number; history: number; files: number };
}

export interface BundleMemoryItem {
  id: string;
  kind: MemoryKind;
  content: string;
  tags: string[];
  pinned: boolean;
  source: MemorySource;
}

export interface BundleHistoryItem {
  taskId: string;
  agentId: string;
  model: string | null;
  status: TaskStatus;
  prompt: string;
  result: string | null;
  files: string[];
  finishedAt: string | null;
}

export interface BundleFileItem {
  path: string;
  lastAction: FileAction;
  touchCount: number;
  lastTouchedAt: string;
}

export interface ContextLimits {
  maxMemory: number;
  maxHistory: number;
  maxFiles: number;
  maxPromptChars: number;
  maxResultChars: number;
  maxMemoryChars: number;
  /**
   * Upper bound on the rendered shared-context preamble (`renderContextPreamble`), excluding the
   * current task prompt. Oldest history, then oldest unpinned memory are dropped to fit.
   */
  maxTotalChars: number;
}

export const DEFAULT_CONTEXT_LIMITS: ContextLimits = {
  maxMemory: 50,
  maxHistory: 8,
  maxFiles: 30,
  maxPromptChars: 1_000,
  maxResultChars: 2_000,
  maxMemoryChars: 1_000,
  maxTotalChars: 24_000,
};

function displayPath(path: string, rootPath: string): string {
  if (!isAbsolute(path)) return path;
  const rel = relative(rootPath, path);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel.split(sep).join("/") : path;
}

/**
 * Assemble the bundle for `task` from the store. Pure with respect to the store contents
 * (no writes), so it can also serve the "context preview" API.
 */
export function buildContextBundle(
  store: Store,
  task: Pick<Task, "id" | "sessionId" | "prompt" | "agentId" | "model">,
  limits: Partial<ContextLimits> = {},
): ContextBundle {
  const L = { ...DEFAULT_CONTEXT_LIMITS, ...limits };
  const session: Session = store.getSession(task.sessionId);
  const project: Project = store.getProject(session.projectId);

  // History: finished tasks of this session created before this one (the current task excluded).
  const all = store.listTasks(session.id);
  const idx = all.findIndex((t) => t.id === task.id);
  // Tasks cancelled before they ever started have no outcome: they are not part of the history.
  const prior = (idx === -1 ? all : all.slice(0, idx)).filter(
    (t) =>
      TERMINAL_TASK_STATUSES.includes(t.status) &&
      !(t.status === "cancelled" && t.startedAt === null),
  );
  const last = prior.at(-1);
  const previousAgent =
    last && (last.agentId !== task.agentId || last.model !== task.model)
      ? { agentId: last.agentId, model: last.model }
      : null;

  // Only the kept tasks are projected: listing a task's files is a query each, and a long session
  // has hundreds of prior tasks.
  const kept = L.maxHistory > 0 ? prior.slice(-L.maxHistory) : [];
  let history: BundleHistoryItem[] = kept.map((t) => ({
    taskId: t.id,
    agentId: t.agentId,
    model: t.model,
    status: t.status,
    prompt: truncate(t.prompt, L.maxPromptChars),
    result:
      t.result === null
        ? t.error
          ? truncate(`ERROR: ${t.error}`, L.maxResultChars)
          : null
        : truncate(t.result, L.maxResultChars),
    files: store
      .listFileSummaries({ projectId: project.id, taskId: t.id })
      .map((f) => displayPath(f.path, project.rootPath)),
    finishedAt: t.finishedAt,
  }));

  const memoryAll: BundleMemoryItem[] = store.listMemory(project.id).map((m) => ({
    id: m.id,
    kind: m.kind,
    content: truncate(m.content, L.maxMemoryChars),
    tags: m.tags,
    pinned: m.pinned,
    source: m.source,
  }));
  let memory = memoryAll.slice(0, Math.max(0, L.maxMemory));

  const filesAll: BundleFileItem[] = store
    .listFileSummaries({ projectId: project.id, sessionId: session.id })
    .map((f) => ({ ...f, path: displayPath(f.path, project.rootPath) }));
  const files = filesAll.slice(0, Math.max(0, L.maxFiles));

  const make = (): ContextBundle => ({
    version: 1,
    project: { id: project.id, name: project.name, rootPath: project.rootPath },
    session: { id: session.id, title: session.title },
    task: { id: task.id, prompt: task.prompt, agentId: task.agentId, model: task.model },
    previousAgent,
    memory,
    history,
    files,
    truncated: {
      memory: memoryAll.length - memory.length,
      history: prior.length - history.length,
      files: filesAll.length - files.length,
    },
  });

  let bundle = make();
  // Enforce the budget on the shared-context preamble only (the task prompt is never trimmed and
  // must not crowd out the handoff): drop oldest history first, then the oldest unpinned memory.
  while (renderContextPreamble(bundle).length > L.maxTotalChars) {
    if (history.length > 0) {
      history = history.slice(1);
    } else {
      let dropAt = -1;
      for (let i = memory.length - 1; i >= 0; i--) {
        if (!memory[i]!.pinned) {
          dropAt = i;
          break;
        }
      }
      if (dropAt === -1) break; // only pinned memory left: keep it, exceed budget rather than lose it
      memory = memory.filter((_, i) => i !== dropAt);
    }
    bundle = make();
  }
  return bundle;
}

function oneLine(text: string): string {
  return text.replace(/\s*\n\s*/g, " ").trim();
}

/**
 * Render the bundle as a deterministic, agent-agnostic Markdown preamble followed by the
 * current task. This is the exact text CLI adapters send as the prompt.
 */
export function renderContextBundle(b: ContextBundle): string {
  return `${renderContextPreamble(b)}\n\n# Current task\n\n${b.task.prompt}`;
}

/** The `<mirt-context>…</mirt-context>` block alone (everything except the current task). */
export function renderContextPreamble(b: ContextBundle): string {
  const out: string[] = [];
  out.push(`<mirt-context version="${b.version}">`);
  out.push("# Shared context (provided by Mirt)");
  out.push("");
  out.push(`Project: ${b.project.name} (root: ${b.project.rootPath})`);
  out.push(`Session: ${b.session.title}`);
  if (b.previousAgent) {
    out.push(
      `Handoff: you are continuing work previously done by agent "${b.previousAgent.agentId}"` +
        `${b.previousAgent.model ? ` (model ${b.previousAgent.model})` : ""}. Build on it; do not redo it.`,
    );
  }

  if (b.memory.length > 0) {
    out.push("", "## Project memory");
    for (const m of b.memory) {
      const tags = m.tags.length ? ` [${m.tags.join(", ")}]` : "";
      out.push(`- (${m.kind}${m.pinned ? ", pinned" : ""})${tags} ${oneLine(m.content)}`);
    }
  }
  if (b.truncated.memory > 0) out.push(`- … ${b.truncated.memory} older memory entries omitted`);

  if (b.history.length > 0 || b.truncated.history > 0) {
    out.push("", "## Session history (oldest first)");
    if (b.truncated.history > 0) out.push(`(${b.truncated.history} earlier tasks omitted)`);
    b.history.forEach((h, i) => {
      out.push("", `### ${i + 1}. ${h.agentId}${h.model ? ` / ${h.model}` : ""}: ${h.status}`);
      out.push(`Request: ${oneLine(h.prompt)}`);
      if (h.result) out.push(`Outcome: ${h.result.trim()}`);
      if (h.files.length) out.push(`Files: ${h.files.join(", ")}`);
    });
  }

  if (b.files.length > 0) {
    out.push("", "## Files touched in this session (most recent first)");
    for (const f of b.files) out.push(`- ${f.path} (${f.lastAction}, ${f.touchCount}x)`);
    if (b.truncated.files > 0) out.push(`- … ${b.truncated.files} more`);
  }

  out.push("</mirt-context>");
  return out.join("\n");
}
