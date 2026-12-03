import { request } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { ClaudeCodeAdapter } from "../src/agents/claude-code.ts";
import { MockAdapter } from "../src/agents/mock.ts";
import { stubAdapters } from "../src/agents/stubs.ts";
import { createApiServer, listen, parseHostHeader, type RunningServer } from "../src/api/http.ts";
import { MirtCore } from "../src/app.ts";
import type { ContextBundle, ContextLimits } from "../src/context/bundle.ts";
import type { Project, Session, Task } from "../src/core/types.ts";
import type { MirtEvent } from "../src/events/types.ts";
import { buildOpenApi } from "../src/api/openapi.ts";
import {
  AgentInfoSchema,
  ContextResponseSchema,
  EventPageSchema,
  FileSummarySchema,
  MemoryEntrySchema,
  MirtEventSchema,
  ProjectSchema,
  SessionSchema,
  TaskSchema,
} from "../src/api/resources.ts";
import { FAKE_CLAUDE, tmpDir, waitFor } from "./helpers.ts";

const TOKEN = "test-token-0123456789abcdef0123456789abcdef";

interface Harness {
  base: string;
  core: MirtCore;
  http: RunningServer;
  workspace: string;
  record: string;
  api<T = any>(
    method: string,
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<{ status: number; body: T }>;
}

let current: Harness | undefined;
afterEach(async () => {
  if (!current) return;
  await current.http.close();
  await current.core.close();
  current = undefined;
});

async function start(opts: { contextLimits?: Partial<ContextLimits> } = {}): Promise<Harness> {
  const dir = tmpDir();
  const workspace = tmpDir("mirt-ws-");
  const record = join(dir, "claude-record.json");
  const core = new MirtCore({
    dbPath: join(dir, "mirt.db"),
    adapters: [
      new MockAdapter(),
      new ClaudeCodeAdapter({
        binary: FAKE_CLAUDE,
        env: { ...process.env, FAKE_CLAUDE_RECORD: record },
      }),
      ...stubAdapters(),
    ],
    contextLimits: opts.contextLimits,
  });
  const http = await listen(createApiServer(core, { token: TOKEN }), "127.0.0.1", 0);
  const api: Harness["api"] = async (method, path, body, headers = {}) => {
    const res = await fetch(http.url + path, {
      method,
      headers: {
        authorization: `Bearer ${TOKEN}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };
  current = { base: http.url, core, http, workspace, record, api };
  return current;
}

/** Minimal SSE client over fetch: collects parsed events until aborted. */
function subscribe(h: Harness, query: string, headers: Record<string, string> = {}) {
  const events: MirtEvent[] = [];
  const ac = new AbortController();
  const ready = (async () => {
    const res = await fetch(`${h.base}/v1/events?${query}`, {
      headers: { authorization: `Bearer ${TOKEN}`, ...headers },
      signal: ac.signal,
    });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    return res;
  })();
  const done = ready.then(async (res) => {
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n\n")) !== -1) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = frame.split("\n").find((l) => l.startsWith("data: "));
          if (data) events.push(JSON.parse(data.slice(6)) as MirtEvent);
        }
      }
    } catch {
      // aborted
    }
  });
  return { events, ready, close: () => (ac.abort(), done) };
}

function rawRequest(
  h: Harness,
  headers: Record<string, string>,
  path = "/v1/projects",
): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(`${h.base}${path}`, { headers }, (res) => {
      res.resume();
      resolve(res.statusCode!);
    });
    req.on("error", reject);
    req.end();
  });
}

describe("HTTP API (integration)", () => {
  it("enforces token, host and origin checks", async () => {
    const h = await start();
    expect((await fetch(`${h.base}/health`)).status).toBe(200);
    expect((await fetch(`${h.base}/v1/projects`)).status).toBe(401);
    expect(
      (await h.api("GET", "/v1/projects", undefined, { authorization: "Bearer wrong" })).status,
    ).toBe(401);
    expect((await fetch(`${h.base}/v1/events?token=wrong`)).status).toBe(401);
    expect((await fetch(`${h.base}/v1/projects?token=${TOKEN}`)).status).toBe(401); // query token only for SSE
    expect(await rawRequest(h, { host: "evil.example:80", authorization: `Bearer ${TOKEN}` })).toBe(
      403,
    );
    expect(
      await rawRequest(h, { origin: "https://evil.example", authorization: `Bearer ${TOKEN}` }),
    ).toBe(403);
    expect((await h.api("GET", "/v1/nope")).status).toBe(404);
    expect((await h.api("PUT", "/v1/projects")).status).toBe(405);
  });

  it("validates input", async () => {
    const h = await start();
    const bad = await h.api("POST", "/v1/projects", { name: "", rootPath: "relative/path" });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("invalid_request");
    expect(
      (await h.api("POST", "/v1/projects", { name: "x", rootPath: join(h.workspace, "missing") }))
        .body.error.code,
    ).toBe("invalid_root_path");
    const res = await fetch(`${h.base}/v1/projects`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: "{nope",
    });
    expect(res.status).toBe(400);
    expect((await h.api("GET", "/v1/projects/prj_missing")).status).toBe(404);
  });

  it("runs tasks end to end, switching agents mid-session with full context handoff", async () => {
    const h = await start();

    const agents = await h.api("GET", "/v1/agents");
    expect(agents.body.agents.map((a: { id: string }) => a.id)).toEqual([
      "mock",
      "claude-code",
      "codex",
      "gemini-cli",
      "cursor-agent",
      "opencode",
    ]);
    expect(
      agents.body.agents.find((a: { id: string }) => a.id === "claude-code").availability,
    ).toMatchObject({
      available: true,
      version: "9.9.9 (Fake Claude)",
    });

    const project = (
      await h.api<Project>("POST", "/v1/projects", { name: "Demo", rootPath: h.workspace })
    ).body;
    const session = (
      await h.api<Session>("POST", `/v1/projects/${project.id}/sessions`, {
        title: "Login feature",
      })
    ).body;
    const mem = await h.api("POST", `/v1/projects/${project.id}/memory`, {
      kind: "decision",
      content: "Auth uses JWT with refresh tokens",
      pinned: true,
      tags: ["auth"],
    });
    expect(mem.status).toBe(201);

    const stream = subscribe(h, `sessionId=${session.id}`);
    await stream.ready;

    // Task 1 on the mock agent, touching a file.
    const t1 = await h.api<Task>("POST", `/v1/sessions/${session.id}/tasks`, {
      prompt: `Add login route [mock:file=${join(h.workspace, "src/login.ts")}]`,
      agentId: "mock",
      model: "mock-small",
    });
    expect(t1.status).toBe(202);
    await waitFor(
      async () => (await h.api<Task>("GET", `/v1/tasks/${t1.body.id}`)).body.status === "succeeded",
      5_000,
      "task 1",
    );

    // Preview what the next agent would receive.
    const preview = await h.api(
      "GET",
      `/v1/sessions/${session.id}/context?agentId=claude-code&model=sonnet&prompt=${encodeURIComponent("Write tests")}`,
    );
    expect(preview.status).toBe(200);
    expect(preview.body.bundle.previousAgent).toEqual({ agentId: "mock", model: "mock-small" });
    expect(preview.body.rendered).toContain("Auth uses JWT with refresh tokens");

    // Task 2 on a different agent (Claude Code adapter driving the fake CLI).
    const t2 = await h.api<Task>("POST", `/v1/sessions/${session.id}/tasks`, {
      prompt: "Write tests for the login route",
      agentId: "claude-code",
      model: "sonnet",
    });
    await waitFor(
      async () => {
        const s = (await h.api<Task>("GET", `/v1/tasks/${t2.body.id}`)).body.status;
        return s === "succeeded" || s === "failed" ? s : null;
      },
      5_000,
      "task 2",
    );

    const task2 = (await h.api<Task>("GET", `/v1/tasks/${t2.body.id}`)).body;
    expect(task2).toMatchObject({
      status: "succeeded",
      agentId: "claude-code",
      model: "sonnet",
      result: "Port bumped to 2.",
    });
    expect(task2.agentSessionId).toBe("0b7f3c2e-1111-4a2b-9c3d-abcdefabcdef");

    // The handoff bundle recorded for task 2 carries everything from task 1.
    const ctx = (
      await h.api<{ bundle: ContextBundle; rendered: string }>(
        "GET",
        `/v1/tasks/${t2.body.id}/context`,
      )
    ).body;
    expect(ctx.bundle.previousAgent).toEqual({ agentId: "mock", model: "mock-small" });
    expect(ctx.bundle.memory.map((m) => m.content)).toEqual(["Auth uses JWT with refresh tokens"]);
    expect(ctx.bundle.history).toHaveLength(1);
    expect(ctx.bundle.history[0]).toMatchObject({
      taskId: t1.body.id,
      agentId: "mock",
      result: "mock done: Add login route",
      files: ["src/login.ts"],
    });
    expect(ctx.bundle.files.map((f) => f.path)).toEqual(["src/login.ts"]);

    // …and that is exactly what the Claude CLI received on stdin, in the project root.
    const rec = JSON.parse(readFileSync(h.record, "utf8")) as {
      args: string[];
      stdin: string;
      cwd: string;
    };
    expect(rec.stdin).toBe(ctx.rendered);
    expect(rec.stdin).toContain('previously done by agent "mock" (model mock-small)');
    expect(rec.stdin).toContain("Outcome: mock done: Add login route");
    expect(rec.stdin).toContain("# Current task\n\nWrite tests for the login route");
    expect(rec.args).toContain("--model=sonnet");
    expect(rec.cwd).toBe(h.workspace);

    // Files from both agents are indexed for the project.
    const files = (await h.api("GET", `/v1/projects/${project.id}/files?sessionId=${session.id}`))
      .body.files;
    expect(files.map((f: { path: string }) => f.path).sort()).toEqual(
      ["/work/demo/src/config.ts", join(h.workspace, "src/login.ts")].sort(), // denied Write not indexed
    );

    // Live stream delivered both tasks' lifecycle in order.
    await waitFor(
      () =>
        stream.events.filter((e) => e.type === "task.status" && e.data.status === "succeeded")
          .length === 2,
      2_000,
      "sse",
    );
    await stream.close();
    const statuses = stream.events
      .filter((e) => e.type === "task.status")
      .map((e) => `${e.taskId === t1.body.id ? 1 : 2}:${e.data.status}`);
    expect(statuses).toEqual([
      "1:queued",
      "1:running",
      "1:succeeded",
      "2:queued",
      "2:running",
      "2:succeeded",
    ]);
    expect(stream.events.some((e) => e.type === "agent.file_change")).toBe(true);
    const seqs = stream.events.map((e) => e.seq!);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);

    // Transcript endpoints agree with the stream; replay from a cursor works.
    const all = (await h.api("GET", `/v1/sessions/${session.id}/events`)).body
      .events as MirtEvent[];
    expect(all.map((e) => e.seq)).toEqual(seqs);
    const replay = subscribe(h, `sessionId=${session.id}&after=${seqs[2]}`);
    await waitFor(() => replay.events.length === seqs.length - 3, 2_000, "replay");
    await replay.close();
    expect(replay.events[0]!.seq).toBe(seqs[3]);

    const taskEvents = (await h.api("GET", `/v1/tasks/${t1.body.id}/events?after=0&limit=2`)).body
      .events;
    expect(taskEvents).toHaveLength(2);
  });

  it("cancels a running task over the API and rejects deleting busy sessions", async () => {
    const h = await start();
    const project = (
      await h.api<Project>("POST", "/v1/projects", { name: "Demo", rootPath: h.workspace })
    ).body;
    const session = (await h.api<Session>("POST", `/v1/projects/${project.id}/sessions`, {})).body;
    expect(session.title).toBe("Untitled session");
    const t = (
      await h.api<Task>("POST", `/v1/sessions/${session.id}/tasks`, {
        prompt: "[mock:delay=10000]",
        agentId: "mock",
      })
    ).body;
    expect((await h.api("DELETE", `/v1/sessions/${session.id}`)).status).toBe(409);
    expect((await h.api("DELETE", `/v1/projects/${project.id}`)).status).toBe(409);
    const cancelled = await h.api<Task>("POST", `/v1/tasks/${t.id}/cancel`);
    expect(cancelled.body.status).toBe("cancelled");
    expect(
      (await h.api("POST", `/v1/sessions/${session.id}/tasks`, { prompt: "x", agentId: "codex" }))
        .body.error.code,
    ).toBe("dispatch_error");
    expect((await h.api("DELETE", `/v1/sessions/${session.id}`)).status).toBe(204);
  });

  it("manages memory entries", async () => {
    const h = await start();
    const project = (
      await h.api<Project>("POST", "/v1/projects", { name: "Demo", rootPath: h.workspace })
    ).body;
    const a = (
      await h.api("POST", `/v1/projects/${project.id}/memory`, {
        kind: "fact",
        content: "Node 24 runtime",
      })
    ).body;
    await h.api("POST", `/v1/projects/${project.id}/memory`, {
      kind: "note",
      content: "Prefer small PRs",
    });
    expect(
      (await h.api("GET", `/v1/projects/${project.id}/memory?q=runtime`)).body.memory.map(
        (m: { id: string }) => m.id,
      ),
    ).toEqual([a.id]);
    expect(
      (await h.api("GET", `/v1/projects/${project.id}/memory?kind=note`)).body.memory,
    ).toHaveLength(1);
    const patched = await h.api("PATCH", `/v1/memory/${a.id}`, { pinned: true });
    expect(patched.body).toMatchObject({ pinned: true, content: "Node 24 runtime" });
    expect((await h.api("PATCH", `/v1/memory/${a.id}`, { bogus: 1 })).status).toBe(400);
    expect((await h.api("DELETE", `/v1/memory/${a.id}`)).status).toBe(204);
    expect((await h.api("GET", `/v1/memory/${a.id}`)).status).toBe(404);
    const renamed = await h.api("PATCH", `/v1/projects/${project.id}`, { name: "Renamed" });
    expect(renamed.body.name).toBe("Renamed");
    expect((await h.api("DELETE", `/v1/projects/${project.id}`)).status).toBe(204);
    expect((await h.api("GET", "/v1/projects")).body.projects).toEqual([]);
  });

  // ---------------------------------------------------------------- PR #1 review regressions

  it("resumes SSE from Last-Event-ID even when the URL carries ?after=0 (EventSource reconnect)", async () => {
    const h = await start();
    const project = (
      await h.api<Project>("POST", "/v1/projects", { name: "Demo", rootPath: h.workspace })
    ).body;
    const session = (await h.api<Session>("POST", `/v1/projects/${project.id}/sessions`, {})).body;
    await h.api("POST", `/v1/sessions/${session.id}/tasks`, { prompt: "hi", agentId: "mock" });
    await h.core.dispatcher.waitForIdle();
    const all = (await h.api("GET", `/v1/sessions/${session.id}/events`)).body
      .events as MirtEvent[];
    expect(all.length).toBeGreaterThan(4);
    const lastSeen = all[3]!.seq!;

    const resumed = subscribe(h, `sessionId=${session.id}&after=0`, {
      "last-event-id": String(lastSeen),
    });
    await waitFor(() => resumed.events.length === all.length - 4, 2_000, "resumed replay");
    await new Promise((r) => setTimeout(r, 50));
    await resumed.close();
    expect(resumed.events.map((e) => e.seq)).toEqual(all.slice(4).map((e) => e.seq)); // no duplicates

    // An empty `after` is "absent" (live only), not 0 (full replay).
    const live = subscribe(h, `sessionId=${session.id}&after=`);
    await live.ready;
    await new Promise((r) => setTimeout(r, 50));
    await live.close();
    expect(live.events).toEqual([]);

    expect(
      (await h.api("GET", `/v1/sessions/${session.id}/events?after=`)).body.events,
    ).toHaveLength(all.length);
    expect((await h.api("GET", `/v1/sessions/${session.id}/events?after=abc`)).status).toBe(400);
    expect((await h.api("GET", `/v1/sessions/${session.id}/events?after=-1`)).status).toBe(400);
    expect((await h.api("GET", `/v1/sessions/${session.id}/events?limit=0`)).status).toBe(400);
    expect((await fetch(`${h.base}/v1/events?after=1e3&token=${TOKEN}`)).status).toBe(400);
  });

  it("authenticates before decoding the path, and answers malformed paths with 400, not 500", async () => {
    const h = await start();
    expect(await rawRequest(h, {}, "/v1/projects/%ZZ")).toBe(401);
    expect(await rawRequest(h, {}, "/v1/no-such-route")).toBe(401);
    expect(await rawRequest(h, { authorization: `Bearer ${TOKEN}` }, "/v1/projects/%ZZ")).toBe(400);
    expect(await rawRequest(h, { authorization: `Bearer ${TOKEN}` }, "/v1/projects/%E0%A4%A")).toBe(
      400,
    );
  });

  it("validates the whole Host header", async () => {
    const h = await start();
    const auth = { authorization: `Bearer ${TOKEN}` };
    for (const host of [
      "[::1]evil.com",
      "localhost:evil",
      "localhost:99999",
      "localhost.evil.com",
      "evil.com",
      "127.0.0.1:80:80",
    ]) {
      expect(await rawRequest(h, { ...auth, host }), host).toBe(403);
    }
    for (const host of ["localhost", "LOCALHOST:4317", `127.0.0.1:${h.http.port}`, "[::1]:8080"]) {
      expect(await rawRequest(h, { ...auth, host }), host).toBe(200);
    }
    expect(parseHostHeader("[::1]evil.com")).toBeNull();
    expect(parseHostHeader("localhost:65536")).toBeNull();
    expect(parseHostHeader("[::1]:65535")).toBe("[::1]");
  });

  it("rejects model ids that could be read as CLI flags", async () => {
    const h = await start();
    const project = (
      await h.api<Project>("POST", "/v1/projects", { name: "Demo", rootPath: h.workspace })
    ).body;
    const session = (await h.api<Session>("POST", `/v1/projects/${project.id}/sessions`, {})).body;
    for (const model of ["--dangerously-skip-permissions", "-x", "a b", "sonnet\n--x"]) {
      const res = await h.api("POST", `/v1/sessions/${session.id}/tasks`, {
        prompt: "x",
        agentId: "mock",
        model,
      });
      expect(res.status, model).toBe(400);
    }
    expect(
      (
        await h.api("POST", `/v1/sessions/${session.id}/tasks`, {
          prompt: "x",
          agentId: "mock",
          model: "claude-sonnet-4-5[1m]",
        })
      ).status,
    ).toBe(202);
  });

  it("notifies session deletion and applies the configured context limits to previews", async () => {
    const h = await start({ contextLimits: { maxHistory: 0 } });
    const project = (
      await h.api<Project>("POST", "/v1/projects", { name: "Demo", rootPath: h.workspace })
    ).body;
    const session = (await h.api<Session>("POST", `/v1/projects/${project.id}/sessions`, {})).body;
    await h.api("POST", `/v1/sessions/${session.id}/tasks`, { prompt: "hi", agentId: "mock" });
    await h.core.dispatcher.waitForIdle();
    const preview = await h.api("GET", `/v1/sessions/${session.id}/context?agentId=mock`);
    expect(preview.body.bundle.history).toEqual([]);
    expect(preview.body.bundle.truncated.history).toBe(1);

    const seen: MirtEvent[] = [];
    h.core.bus.subscribe((e) => seen.push(e));
    expect((await h.api("DELETE", `/v1/sessions/${session.id}`)).status).toBe(204);
    expect(seen.map((e) => [e.type, e.sessionId])).toEqual([["session.deleted", session.id]]);
  });

  // ---------------------------------------------------------------- contract (OpenAPI / JSON Schema)

  it("serves its OpenAPI description behind auth", async () => {
    const h = await start();
    expect((await fetch(`${h.base}/v1/openapi.json`)).status).toBe(401);
    const res = await h.api("GET", "/v1/openapi.json");
    expect(res.status).toBe(200);
    expect(res.body).toEqual(buildOpenApi());
  });

  it("returns responses and events that match the documented schemas", async () => {
    const h = await start();
    const project = ProjectSchema.parse(
      (await h.api("POST", "/v1/projects", { name: "Demo", rootPath: h.workspace })).body,
    );
    const session = SessionSchema.parse(
      (await h.api("POST", `/v1/projects/${project.id}/sessions`, { title: "S" })).body,
    );
    const stream = subscribe(h, `projectId=${project.id}`);
    await stream.ready;

    MemoryEntrySchema.parse(
      (
        await h.api("POST", `/v1/projects/${project.id}/memory`, {
          kind: "fact",
          content: "x",
          tags: ["t"],
        })
      ).body,
    );
    const t1 = TaskSchema.parse(
      (
        await h.api("POST", `/v1/sessions/${session.id}/tasks`, {
          prompt: `a [mock:file=${join(h.workspace, "a.ts")}]`,
          agentId: "mock",
        })
      ).body,
    );
    await h.core.dispatcher.waitForIdle();
    const t2 = TaskSchema.parse(
      (
        await h.api("POST", `/v1/sessions/${session.id}/tasks`, {
          prompt: "b",
          agentId: "claude-code",
          model: "sonnet",
        })
      ).body,
    );
    const t3 = TaskSchema.parse(
      (
        await h.api("POST", `/v1/sessions/${session.id}/tasks`, {
          prompt: "[mock:fail]",
          agentId: "mock",
        })
      ).body,
    );
    await h.core.dispatcher.waitForIdle();
    await h.api("PATCH", `/v1/sessions/${session.id}`, { title: "Renamed" });

    for (const a of (await h.api("GET", "/v1/agents")).body.agents) AgentInfoSchema.parse(a);
    for (const t of (await h.api("GET", `/v1/sessions/${session.id}/tasks`)).body.tasks)
      TaskSchema.parse(t);
    for (const f of (await h.api("GET", `/v1/projects/${project.id}/files`)).body.files)
      FileSummarySchema.parse(f);
    for (const id of [t1.id, t2.id, t3.id]) {
      ContextResponseSchema.parse((await h.api("GET", `/v1/tasks/${id}/context`)).body);
      EventPageSchema.parse((await h.api("GET", `/v1/tasks/${id}/events`)).body);
    }
    ContextResponseSchema.parse(
      (await h.api("GET", `/v1/sessions/${session.id}/context?agentId=mock`)).body,
    );
    const page = EventPageSchema.parse(
      (await h.api("GET", `/v1/sessions/${session.id}/events`)).body,
    );
    const types = new Set(page.events.map((e) => e.type));
    for (const t of [
      "task.status",
      "agent.status",
      "agent.message",
      "agent.tool_call",
      "agent.tool_result",
      "agent.file_change",
      "agent.error",
      "agent.done",
    ]) {
      expect(types, t).toContain(t);
    }

    await waitFor(
      () => stream.events.some((e) => e.type === "session.updated"),
      2_000,
      "notification",
    );
    await stream.close();
    for (const e of stream.events) MirtEventSchema.parse(e);
    expect(stream.events.some((e) => e.type === "memory.changed")).toBe(true);
  });

  it("paginates event lists with nextAfter / hasMore", async () => {
    const h = await start();
    const project = (
      await h.api<Project>("POST", "/v1/projects", { name: "Demo", rootPath: h.workspace })
    ).body;
    const session = (await h.api<Session>("POST", `/v1/projects/${project.id}/sessions`, {})).body;
    await h.api("POST", `/v1/sessions/${session.id}/tasks`, { prompt: "one", agentId: "mock" });
    await h.api("POST", `/v1/sessions/${session.id}/tasks`, { prompt: "two", agentId: "mock" });
    await h.core.dispatcher.waitForIdle();
    const all = (await h.api("GET", `/v1/sessions/${session.id}/events`)).body;
    expect(all.hasMore).toBe(false);
    expect(all.nextAfter).toBe(all.events.at(-1).seq);

    const walked: number[] = [];
    let after: number | null = 0;
    for (let i = 0; i < 50 && after !== null; i++) {
      const page: { events: MirtEvent[]; nextAfter: number | null; hasMore: boolean } = (
        await h.api("GET", `/v1/sessions/${session.id}/events?after=${after}&limit=3`)
      ).body;
      expect(page.events.length).toBeLessThanOrEqual(3);
      walked.push(...page.events.map((e: MirtEvent) => e.seq!));
      after = page.hasMore ? page.nextAfter : null;
    }
    expect(walked).toEqual(all.events.map((e: MirtEvent) => e.seq));
    const empty = (await h.api("GET", `/v1/sessions/${session.id}/events?after=${all.nextAfter}`))
      .body;
    expect(empty).toEqual({ events: [], nextAfter: null, hasMore: false });
    expect((await h.api("GET", `/v1/sessions/${session.id}/events?limit=10001`)).status).toBe(400);
  });
});
