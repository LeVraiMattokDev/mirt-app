import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  MessageId,
  NodeId,
  ProjectId,
  ProviderInstanceId,
  ProviderSessionId,
  RunAttemptId,
  RunId,
  ThreadId,
  type OrchestrationV2AppThread,
  type OrchestrationV2ProviderThread,
} from "@t3tools/contracts";
import type * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as TestProviderHost from "@t3tools/provider-testing/TestProviderHost";

import { makeMirtAdapterV2, parseMirtModel } from "./adapter.ts";
import { MirtApiError, type MirtApi, type MirtEventFilter, type MirtTaskInput } from "./api.ts";
import type { MirtEvent, MirtProject, MirtSession, MirtTask } from "./protocol.ts";

const CWD = "/work/mirt-project";
const INSTANCE_ID = ProviderInstanceId.make("mirt");
const THREAD_ID = ThreadId.make("thread-mirt-test");
const testLayer = Layer.mergeAll(
  NodeServices.layer,
  IdAllocator.layer,
  TestProviderHost.layer({ cwd: CWD }).pipe(Layer.provide(NodeServices.layer)),
);
const runtimePolicy = ProviderAdapter.ProviderAdapterV2RuntimePolicy.make({
  runtimeMode: "full-access",
  interactionMode: "default",
  cwd: CWD,
});
const modelSelection = (model: string) => ({ instanceId: INSTANCE_ID, model });

/** An in-memory mirtd: events replay from the log after `after`, then arrive live. */
const makeFakeMirt = () => {
  const projects: MirtProject[] = [];
  const sessions = new Map<string, MirtSession>();
  const tasks = new Map<string, MirtTask>();
  const createdTasks: Array<{ sessionId: string; input: MirtTaskInput }> = [];
  const cancelled: string[] = [];
  const subscriptions: MirtEventFilter[] = [];
  const log: MirtEvent[] = [];
  const subscribers = new Set<Queue.Queue<MirtEvent, Cause.Done>>();
  let seq = 0;
  /** When set, every event subscription fails with this error. */
  const streams: { failWith: MirtApiError | undefined } = { failWith: undefined };

  const push = (taskId: string, type: string, data: Record<string, unknown>) =>
    Effect.gen(function* () {
      const task = tasks.get(taskId)!;
      const event: MirtEvent = {
        seq: ++seq,
        id: `evt_${seq}`,
        type,
        sessionId: task.sessionId,
        taskId,
        data,
        createdAt: "2026-12-03T00:00:00.000Z",
      };
      log.push(event);
      for (const subscriber of subscribers) yield* Queue.offer(subscriber, event);
    });
  const dropStreams = Effect.gen(function* () {
    const dropped = [...subscribers];
    subscribers.clear();
    for (const subscriber of dropped) yield* Queue.end(subscriber);
  });

  const api: MirtApi = {
    listAgents: Effect.succeed([]),
    listProjects: Effect.sync(() => [...projects]),
    createProject: (input) =>
      Effect.sync(() => {
        const project = { id: `prj_${projects.length + 1}`, ...input };
        projects.push(project);
        return project;
      }),
    getSession: (sessionId) => Effect.succeed(Option.fromNullishOr(sessions.get(sessionId))),
    createSession: (projectId, title) =>
      Effect.sync(() => {
        const session = { id: `ses_${sessions.size + 1}`, projectId, title: title ?? "Session" };
        sessions.set(session.id, session);
        return session;
      }),
    listTasks: (sessionId) =>
      Effect.sync(() => [...tasks.values()].filter((task) => task.sessionId === sessionId)),
    createTask: (sessionId, input) =>
      Effect.sync(() => {
        createdTasks.push({ sessionId, input });
        const task: MirtTask = {
          id: `tsk_${tasks.size + 1}`,
          sessionId,
          prompt: input.prompt,
          agentId: input.agentId,
          model: input.model,
          status: "queued",
          result: null,
          error: null,
          startedAt: null,
        };
        tasks.set(task.id, task);
        return task;
      }),
    cancelTask: (taskId) =>
      Effect.gen(function* () {
        cancelled.push(taskId);
        yield* push(taskId, "task.status", { status: "cancelled" });
        return tasks.get(taskId)!;
      }),
    events: (filter) =>
      Stream.unwrap(
        Effect.gen(function* () {
          if (streams.failWith) {
            subscriptions.push(filter);
            return Stream.fail(streams.failWith);
          }
          const queue = yield* Queue.unbounded<MirtEvent, Cause.Done>();
          subscriptions.push(filter);
          const replay = log.filter(
            (event) => event.taskId === filter.taskId && (event.seq ?? 0) > filter.after,
          );
          subscribers.add(queue);
          return Stream.concat(Stream.fromIterable(replay), Stream.fromQueue(queue));
        }),
      ),
  };
  return {
    api,
    projects,
    sessions,
    createdTasks,
    cancelled,
    subscriptions,
    streams,
    push,
    dropStreams,
  };
};

const makeHarness = Effect.fnUntraced(function* (fake: ReturnType<typeof makeFakeMirt>) {
  const adapter = yield* makeMirtAdapterV2({
    instanceId: INSTANCE_ID,
    api: fake.api,
    interruptTimeoutMs: 5_000,
    reconnectDelayMs: 0,
  });
  const runtime = yield* adapter.openSession({
    threadId: THREAD_ID,
    providerSessionId: ProviderSessionId.make("session-mirt"),
    modelSelection: modelSelection("claude-code/sonnet"),
    runtimePolicy,
  });
  const events = yield* Queue.unbounded<ProviderAdapter.ProviderAdapterV2Event>();
  yield* runtime.events.pipe(
    Stream.runForEach((event) => Queue.offer(events, event)),
    Effect.forkScoped,
  );
  const providerThread = yield* runtime.ensureThread({
    threadId: THREAD_ID,
    title: "Fix the login bug",
    modelSelection: modelSelection("claude-code/sonnet"),
    runtimePolicy,
  });
  /** Collects adapter events up to and including the first one that matches. */
  const takeUntil = Effect.fnUntraced(function* (
    done: (event: ProviderAdapter.ProviderAdapterV2Event) => boolean,
  ) {
    const collected: ProviderAdapter.ProviderAdapterV2Event[] = [];
    while (true) {
      const event = yield* Queue.take(events);
      collected.push(event);
      if (done(event)) return collected;
    }
  });
  const untilTerminal = takeUntil((event) => event.type === "turn.terminal");
  return { runtime, providerThread, takeUntil, untilTerminal };
});

const turnInput = Effect.fnUntraced(function* (
  providerThread: OrchestrationV2ProviderThread,
  model = "claude-code/sonnet",
  runOrdinal = 1,
): Effect.fn.Return<ProviderAdapter.ProviderAdapterV2TurnInput> {
  const now = yield* DateTime.now;
  const appThread: OrchestrationV2AppThread = {
    id: THREAD_ID,
    projectId: ProjectId.make("project-mirt-test"),
    title: "Mirt test",
    createdBy: "user",
    creationSource: "web",
    providerInstanceId: INSTANCE_ID,
    modelSelection: modelSelection(model),
    runtimeMode: runtimePolicy.runtimeMode,
    interactionMode: runtimePolicy.interactionMode,
    branch: null,
    worktreePath: null,
    activeProviderThreadId: providerThread.id,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: THREAD_ID },
    forkedFrom: null,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
  };
  return {
    appThread,
    threadId: THREAD_ID,
    runId: RunId.make(`run-${runOrdinal}`),
    runOrdinal,
    providerTurnOrdinal: runOrdinal,
    attemptId: RunAttemptId.make(`attempt-${runOrdinal}`),
    rootNodeId: NodeId.make(`root-${runOrdinal}`),
    providerThread,
    message: {
      messageId: MessageId.make(`message-${runOrdinal}`),
      text: "Fix the login bug",
      attachments: [],
      createdBy: "user",
      creationSource: "web",
    },
    modelSelection: modelSelection(model),
    runtimePolicy,
  };
});

const turnItems = (events: ReadonlyArray<ProviderAdapter.ProviderAdapterV2Event>) =>
  events.flatMap((event) => (event.type === "turn_item.updated" ? [event.turnItem] : []));

describe("MirtAdapterV2", () => {
  it.effect("maps a T3 thread to a Mirt session in the thread's project folder", () =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      const { providerThread } = yield* makeHarness(fake);

      assert.deepStrictEqual(fake.projects, [{ id: "prj_1", name: "mirt-project", rootPath: CWD }]);
      assert.deepStrictEqual(
        [...fake.sessions.values()],
        [{ id: "ses_1", projectId: "prj_1", title: "Fix the login bug" }],
      );
      assert.equal(providerThread.nativeThreadRef?.nativeId, "ses_1");
      assert.equal(providerThread.appThreadId, THREAD_ID);
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );

  it.effect("runs a T3 turn as a Mirt task and maps its events to turn items", () =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      const harness = yield* makeHarness(fake);
      yield* harness.runtime.startTurn(yield* turnInput(harness.providerThread));

      assert.deepStrictEqual(fake.createdTasks, [
        {
          sessionId: "ses_1",
          input: { prompt: "Fix the login bug", agentId: "claude-code", model: "sonnet" },
        },
      ]);
      yield* fake.push("tsk_1", "task.status", { status: "running" });
      yield* fake.push("tsk_1", "agent.status", { status: "started", model: "claude-sonnet" });
      yield* fake.push("tsk_1", "agent.tool_call", {
        callId: "call_1",
        name: "Bash",
        input: { command: "npm test" },
      });
      yield* fake.push("tsk_1", "agent.tool_result", {
        callId: "call_1",
        output: "1 passed",
        isError: false,
      });
      yield* fake.push("tsk_1", "agent.message", { role: "assistant", text: "Fixed." });
      yield* fake.push("tsk_1", "agent.done", { result: "Fixed." });
      yield* fake.push("tsk_1", "task.status", { status: "succeeded" });
      const events = yield* harness.untilTerminal;

      const terminal = events.at(-1);
      assert.equal(terminal?.type === "turn.terminal" && terminal.status, "completed");
      const items = turnItems(events);
      const command = items.findLast((item) => item.type === "command_execution");
      assert.equal(command?.type === "command_execution" && command.input, "npm test");
      assert.equal(command?.type === "command_execution" && command.output, "1 passed");
      assert.equal(command?.status, "completed");
      const reply = items.find((item) => item.type === "assistant_message");
      assert.equal(reply?.type === "assistant_message" && reply.text, "Fixed.");
      const turns = events.flatMap((event) =>
        event.type === "provider_turn.updated" ? [event.providerTurn] : [],
      );
      assert.equal(turns.at(-1)?.status, "completed");
      assert.equal(turns.at(-1)?.nativeTurnRef?.nativeId, "tsk_1");
      assert.ok(turns.some((turn) => turn.model === "claude-sonnet"));
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );

  it.effect("fails the turn when the Mirt task fails", () =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      const harness = yield* makeHarness(fake);
      yield* harness.runtime.startTurn(yield* turnInput(harness.providerThread, "codex"));

      assert.deepStrictEqual(fake.createdTasks[0]?.input, {
        prompt: "Fix the login bug",
        agentId: "codex",
        model: null,
      });
      yield* fake.push("tsk_1", "task.status", { status: "running" });
      yield* fake.push("tsk_1", "agent.tool_call", { callId: "call_1", name: "Read", input: {} });
      yield* fake.push("tsk_1", "agent.error", { message: "agent crashed", fatal: true });
      yield* fake.push("tsk_1", "task.status", { status: "failed", error: "agent exited 1" });
      const events = yield* harness.untilTerminal;

      const terminal = events.at(-1);
      assert.ok(terminal?.type === "turn.terminal" && terminal.status === "failed");
      if (terminal?.type !== "turn.terminal" || terminal.status !== "failed") return;
      assert.equal(terminal.failure.message, "agent exited 1");
      assert.equal(terminal.failure.class, "provider_error");
      const items = turnItems(events);
      const error = items.find((item) => item.type === "error");
      assert.equal(error?.ordinal, terminal.failureItemOrdinal);
      // The tool call that never got a result settles with the turn.
      assert.equal(items.findLast((item) => item.type === "dynamic_tool")?.status, "failed");
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );

  it.effect.each([
    { started: true, status: "interrupted" },
    { started: false, status: "cancelled" },
  ] as const)("cancels the Mirt task on Stop ($status)", ({ started, status }) =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      const harness = yield* makeHarness(fake);
      yield* harness.runtime.startTurn(yield* turnInput(harness.providerThread));
      if (started) yield* fake.push("tsk_1", "task.status", { status: "running" });
      const opened = yield* harness.takeUntil((event) => event.type === "provider_turn.updated");
      const providerTurn = opened.at(-1);
      assert.ok(providerTurn?.type === "provider_turn.updated");
      if (providerTurn?.type !== "provider_turn.updated") return;

      yield* harness.runtime.interruptTurn({
        providerThread: harness.providerThread,
        providerTurnId: providerTurn.providerTurn.id,
      });
      const events = yield* harness.untilTerminal;

      assert.deepStrictEqual(fake.cancelled, ["tsk_1"]);
      const terminal = events.at(-1);
      assert.equal(terminal?.type === "turn.terminal" && terminal.status, status);
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );

  it.effect("resumes a dropped event stream after the last event it delivered", () =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      const harness = yield* makeHarness(fake);
      yield* harness.runtime.startTurn(yield* turnInput(harness.providerThread));
      yield* fake.push("tsk_1", "task.status", { status: "running" });
      yield* fake.push("tsk_1", "agent.message", { role: "assistant", text: "Working." });
      const before = yield* harness.takeUntil((event) => event.type === "turn_item.updated");
      yield* fake.dropStreams;
      yield* fake.push("tsk_1", "agent.message", { role: "assistant", text: "Done." });
      yield* fake.push("tsk_1", "task.status", { status: "succeeded" });
      const events = [...before, ...(yield* harness.untilTerminal)];

      const replies = turnItems(events).flatMap((item) =>
        item.type === "assistant_message" ? [item.text] : [],
      );
      assert.deepStrictEqual(replies, ["Working.", "Done."]);
      assert.deepStrictEqual(
        fake.subscriptions.map((filter) => filter.after),
        [0, 2],
      );
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );

  it.effect("fails the turn as a transport error once reconnects run out", () =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      fake.streams.failWith = new MirtApiError({ detail: "mirtd is not reachable" });
      const harness = yield* makeHarness(fake);
      yield* harness.runtime.startTurn(yield* turnInput(harness.providerThread));
      const terminal = (yield* harness.untilTerminal).at(-1);

      assert.ok(terminal?.type === "turn.terminal" && terminal.status === "failed");
      if (terminal?.type !== "turn.terminal" || terminal.status !== "failed") return;
      assert.equal(terminal.failure.class, "transport_error");
      // The first subscription plus five reconnects.
      assert.equal(fake.subscriptions.length, 6);
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );

  it.effect("fails the turn at once when mirtd refuses the event stream", () =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      fake.streams.failWith = new MirtApiError({ detail: "unauthorized", status: 401 });
      const harness = yield* makeHarness(fake);
      yield* harness.runtime.startTurn(yield* turnInput(harness.providerThread));
      const terminal = (yield* harness.untilTerminal).at(-1);

      assert.ok(terminal?.type === "turn.terminal" && terminal.status === "failed");
      if (terminal?.type !== "turn.terminal" || terminal.status !== "failed") return;
      assert.equal(terminal.failure.class, "provider_error");
      assert.equal(fake.subscriptions.length, 1);
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );

  it.effect("refuses to open a session below Full access", () =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      const adapter = yield* makeMirtAdapterV2({ instanceId: INSTANCE_ID, api: fake.api });
      for (const policy of [
        { ...runtimePolicy, runtimeMode: "approval-required" as const },
        { ...runtimePolicy, maxRuntimeMode: "auto-accept-edits" as const },
      ]) {
        const error = yield* adapter
          .openSession({
            threadId: THREAD_ID,
            providerSessionId: ProviderSessionId.make("session-mirt"),
            modelSelection: modelSelection("claude-code/sonnet"),
            runtimePolicy: policy,
          })
          .pipe(Effect.flip);
        assert.match(error.message, /Full access/);
      }
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );

  it.effect("refuses to start a task below Full access", () =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      const harness = yield* makeHarness(fake);
      const input = yield* turnInput(harness.providerThread);
      for (const policy of [
        { ...runtimePolicy, runtimeMode: "auto" as const },
        { ...runtimePolicy, maxRuntimeMode: "approval-required" as const },
      ]) {
        const error = yield* harness.runtime
          .startTurn({ ...input, runtimePolicy: policy })
          .pipe(Effect.flip);
        assert.instanceOf(error.cause, ProviderAdapter.ProviderAdapterProtocolError);
        assert.match(error.cause instanceof Error ? error.cause.message : "", /Full access/);
      }
      assert.deepStrictEqual(fake.createdTasks, []);
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );

  it.effect("refuses steering and declares the features mirtd lacks as off", () =>
    Effect.gen(function* () {
      const fake = makeFakeMirt();
      const adapter = yield* makeMirtAdapterV2({ instanceId: INSTANCE_ID, api: fake.api });
      const capabilities = yield* adapter.getCapabilities();
      assert.isFalse(capabilities.turns.supportsActiveSteering);
      assert.isFalse(capabilities.threads.canRollbackThread);
      assert.isFalse(capabilities.threads.canForkThread);
      assert.isFalse(capabilities.approvals.supportsCommandApproval);
      assert.isFalse(capabilities.planning.emitsProposedPlan);
      assert.isFalse(capabilities.subagents.supportsSubagents);
    }).pipe(Effect.scoped, Effect.provide(testLayer)),
  );
});

describe("parseMirtModel", () => {
  it("splits an agent id from its model", () => {
    assert.deepStrictEqual(
      parseMirtModel("claude-code/sonnet"),
      Option.some({
        agentId: "claude-code",
        model: "sonnet",
      }),
    );
    assert.deepStrictEqual(parseMirtModel("codex"), Option.some({ agentId: "codex", model: null }));
    assert.deepStrictEqual(
      parseMirtModel("opencode/openai/gpt-5"),
      Option.some({
        agentId: "opencode",
        model: "openai/gpt-5",
      }),
    );
    assert.isTrue(Option.isNone(parseMirtModel("/sonnet")));
  });
});
