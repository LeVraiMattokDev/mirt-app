import {
  ProviderDriverKind,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2ProviderCapabilities,
  type OrchestrationV2ProviderSession,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2TurnItem,
  type OrchestrationV2TurnItemStatus,
  type ProviderInstanceId,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import { providerMessageTextWithAttachmentPaths } from "@t3tools/provider-core/server/attachmentPrompt";
import { makeProviderFailure } from "@t3tools/provider-core/server/failure";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import { turnScopedSelectionTransition } from "@t3tools/provider-core/server/selectionTransition";

import type { MirtApi } from "./api.ts";
import {
  MirtAgentStatusData,
  MirtDoneData,
  MirtErrorData,
  MirtFileChangeData,
  MirtMessageData,
  MirtTaskStatusData,
  MirtToolCallData,
  MirtToolResultData,
  type MirtEvent,
  type MirtTask,
} from "./protocol.ts";

const MIRT_PROVIDER = ProviderDriverKind.make("mirt");

// mirtd v1 has no steering, rollback, forks, approvals, plan mode, subagents or streaming deltas.
const MirtProviderCapabilitiesV2 = {
  // mirtd applies one permission mode for every task, set on its own host.
  runtimePolicy: { enforcement: "client-boundary" },
  sessions: {
    supportsMultipleProviderThreadsPerSession: false,
    supportsModelSwitchInSession: true,
    supportsProviderSwitchingViaHandoff: true,
    supportsRuntimeModeSwitchInSession: false,
    pendingRequestsSurviveRestart: false,
  },
  threads: {
    canCreateEmptyThread: true,
    canReadThreadSnapshot: true,
    canRollbackThread: false,
    canForkThread: false,
    canForkFromTurn: false,
    canForkFromSubagentThread: false,
    exposesNativeThreadId: true,
  },
  turns: {
    exposesNativeTurnId: true,
    emitsTurnStarted: true,
    emitsTurnCompleted: true,
    supportsInterrupt: true,
    supportsNativeResume: false,
    supportsActiveSteering: false,
    supportsSteeringByInterruptRestart: false,
    supportsQueuedMessages: false,
    terminalStatusQuality: "strong",
  },
  streaming: {
    streamsAssistantText: false,
    streamsReasoning: false,
    streamsToolOutput: false,
    streamsPlanText: false,
    emitsMessageCompleted: true,
  },
  tools: {
    exposesToolItemIds: true,
    emitsToolStarted: true,
    emitsToolCompleted: true,
    emitsToolOutput: true,
    supportsMcpTools: false,
    supportsDynamicToolCallbacks: false,
  },
  approvals: {
    supportsCommandApproval: false,
    supportsFileReadApproval: false,
    supportsFileChangeApproval: false,
    supportsApplyPatchApproval: false,
    approvalsHaveNativeRequestIds: false,
    approvalCallbacksAreLiveOnly: false,
    approvalsCanOriginateFromSubagents: false,
  },
  planning: {
    emitsPlanUpdated: false,
    emitsTodoList: false,
    emitsProposedPlan: false,
    supportsStructuredQuestions: false,
    planDeltasHaveItemIds: false,
  },
  subagents: {
    supportsSubagents: false,
    exposesSubagentThreadIds: false,
    emitsSubagentLifecycle: false,
    canWaitForSubagents: false,
    canCloseSubagents: false,
    canForkSubagentThread: false,
  },
  context: {
    acceptsSystemContext: false,
    acceptsDeveloperContext: false,
    acceptsSyntheticUserContext: true,
    canGenerateSummaries: false,
    canConsumeHandoffSummaries: true,
    supportsDeltaHandoff: true,
    supportsFullThreadHandoff: true,
    maxRecommendedHandoffChars: null,
  },
  checkpointing: {
    appCanCheckpointFilesystem: true,
    supportsNestedCheckpointScopes: false,
    providerCanRollbackConversation: false,
    providerRollbackReturnsSnapshot: false,
    providerCanReadConversationSnapshot: true,
  },
  identity: {
    nativeThreadIds: "strong",
    nativeTurnIds: "strong",
    nativeItemIds: "strong",
    nativeRequestIds: "none",
  },
} satisfies OrchestrationV2ProviderCapabilities;

/** Model ids are `<agentId>/<model>`; a bare `<agentId>` runs the agent's own default model. */
export const parseMirtModel = (
  model: string,
): Option.Option<{ readonly agentId: string; readonly model: string | null }> => {
  const slash = model.indexOf("/");
  const agentId = (slash === -1 ? model : model.slice(0, slash)).trim();
  const native = slash === -1 ? "" : model.slice(slash + 1).trim();
  return agentId ? Option.some({ agentId, model: native || null }) : Option.none();
};

const TOOL_KINDS: Record<
  string,
  "command_execution" | "file_search" | "web_search" | "file_change"
> = {
  Bash: "command_execution",
  Grep: "file_search",
  Glob: "file_search",
  WebSearch: "web_search",
  WebFetch: "web_search",
  Edit: "file_change",
  Write: "file_change",
  MultiEdit: "file_change",
  NotebookEdit: "file_change",
};

const inputField = (input: unknown, key: string): string | undefined => {
  if (typeof input !== "object" || input === null) return undefined;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value : undefined;
};

const outputText = (output: unknown): string | undefined => {
  if (output === undefined || output === null) return undefined;
  if (typeof output === "string") return output;
  return JSON.stringify(output);
};

const nativeRef = (nativeId: string) => ({
  driver: MIRT_PROVIDER,
  nativeId,
  strength: "strong" as const,
});

const MAX_STREAM_RECONNECTS = 5;

export interface MirtAdapterV2Options {
  readonly instanceId: ProviderInstanceId;
  readonly api: MirtApi;
  readonly interruptTimeoutMs?: number;
  /** Base delay before reopening a dropped event stream; it grows with each failed attempt. */
  readonly reconnectDelayMs?: number;
}

interface ToolCall {
  readonly name: string;
  readonly input: unknown;
  readonly kind:
    | "command_execution"
    | "file_search"
    | "web_search"
    | "file_change"
    | "dynamic_tool";
  status: OrchestrationV2TurnItemStatus;
  output?: unknown;
}

interface ActiveTurn {
  readonly input: ProviderAdapter.ProviderAdapterV2TurnInput;
  readonly task: MirtTask;
  providerTurn: OrchestrationV2ProviderTurn;
  readonly ordinals: Map<string, number>;
  readonly started: Map<string, DateTime.Utc>;
  readonly tools: Map<string, ToolCall>;
  readonly done: Deferred.Deferred<void>;
  nextOrdinal: number;
  /** mirtd reports a cancelled task that never started as `cancelled`, one that ran as `interrupted`. */
  taskStarted: boolean;
  lastSeq: number;
  fatalError?: string;
  doneError?: string;
}

export const makeMirtAdapterV2 = Effect.fn("makeMirtAdapterV2")(function* (
  options: MirtAdapterV2Options,
) {
  const idAllocator = yield* IdAllocator.IdAllocatorV2;
  const providerHost = yield* ProviderHost.ProviderHost;
  const { api } = options;
  // Two threads in one folder must not both create its Mirt project.
  const projectPermit = yield* Semaphore.make(1);

  const protocolError = (detail: string, reason?: ProviderAdapter.ProviderAdapterFailureReason) =>
    new ProviderAdapter.ProviderAdapterProtocolError({
      driver: MIRT_PROVIDER,
      detail,
      ...(reason ? { reason } : {}),
    });
  // mirtd applies its own host-wide permissions, so anything below full access must be refused.
  const refusePolicy = (policy: ProviderAdapter.ProviderAdapterV2RuntimePolicy) => {
    if (policy.interactionMode === "plan")
      return Effect.fail(protocolError("Mirt does not support Plan mode"));
    if (policy.runtimeMode !== "full-access")
      return Effect.fail(
        protocolError("Mirt only runs in Full access; switch this thread to Full access"),
      );
    if (policy.maxRuntimeMode !== undefined && policy.maxRuntimeMode !== "full-access")
      return Effect.fail(
        protocolError("Your organization's policy does not allow Full access, which Mirt requires"),
      );
    return Effect.void;
  };
  const fromApi = Effect.mapError((error: { readonly detail: string }) =>
    protocolError(error.detail),
  );

  const ensureProject = Effect.fn("MirtAdapter.ensureProject")(function* (cwd: string) {
    const projects = yield* api.listProjects;
    const existing = projects.find((project) => project.rootPath === cwd);
    if (existing) return existing;
    const name = cwd.split(/[\\/]/).findLast((part) => part.length > 0) ?? cwd;
    return yield* api.createProject({ name: name.slice(0, 200), rootPath: cwd });
  }, projectPermit.withPermits(1));

  return ProviderAdapter.ProviderAdapterV2.of({
    instanceId: options.instanceId,
    driver: MIRT_PROVIDER,
    getCapabilities: Effect.fn("MirtAdapter.getCapabilities")(function () {
      return Effect.succeed(MirtProviderCapabilitiesV2);
    }),
    planSelectionTransition: Effect.fn("MirtAdapter.planSelectionTransition")(function () {
      return Effect.succeed(turnScopedSelectionTransition());
    }),
    openSession: Effect.fn("MirtAdapterV2.openSession")(function* (
      input: ProviderAdapter.ProviderAdapterV2OpenSessionInput,
    ) {
      yield* refusePolicy(input.runtimePolicy);
      const scope = yield* Effect.scope;
      const cwd = input.runtimePolicy.cwd ?? providerHost.paths.cwd;
      const now = yield* DateTime.now;
      let session: OrchestrationV2ProviderSession = {
        id: input.providerSessionId,
        driver: MIRT_PROVIDER,
        providerInstanceId: options.instanceId,
        status: "ready",
        cwd,
        model: input.modelSelection.model,
        capabilities: MirtProviderCapabilitiesV2,
        createdAt: now,
        updatedAt: now,
        lastError: null,
      };
      const events = yield* Queue.unbounded<
        ProviderAdapter.ProviderAdapterV2Event,
        ProviderAdapter.ProviderAdapterV2Error | Cause.Done
      >();
      const commands = yield* Semaphore.make(1);
      // Serializes event handling with turn start and finish, which both write the same state.
      const eventPermit = yield* Semaphore.make(1);
      let thread: OrchestrationV2ProviderThread | undefined;
      let active: ActiveTurn | undefined;

      const emit = (event: ProviderAdapter.ProviderAdapterV2Event) =>
        Queue.offer(events, event).pipe(Effect.asVoid);
      const nativeSessionId = () => thread?.nativeThreadRef?.nativeId;
      const validateThread = (providerThread: OrchestrationV2ProviderThread) =>
        thread !== undefined && providerThread.id === thread.id;

      const updateSession = Effect.fnUntraced(function* (
        status: OrchestrationV2ProviderSession["status"],
        lastError: string | null = null,
      ) {
        session = {
          ...session,
          status,
          lastError:
            lastError === null ? null : makeProviderFailure({ message: lastError }).message,
          updatedAt: yield* DateTime.now,
        };
        yield* emit({
          type: "provider_session.updated",
          driver: MIRT_PROVIDER,
          providerSession: session,
        });
      });
      const updateThread = Effect.fnUntraced(function* (
        patch: Partial<OrchestrationV2ProviderThread>,
      ) {
        if (!thread) return;
        thread = { ...thread, ...patch, updatedAt: yield* DateTime.now };
        yield* emit({
          type: "provider_thread.updated",
          driver: MIRT_PROVIDER,
          providerThread: thread,
        });
      });

      const baseItem = (turn: ActiveTurn, nativeId: string, time: DateTime.Utc) => {
        if (!turn.ordinals.has(nativeId)) turn.ordinals.set(nativeId, turn.nextOrdinal++);
        if (!turn.started.has(nativeId)) turn.started.set(nativeId, time);
        const identity = `${options.instanceId}:${turn.task.id}:${nativeId}`;
        return {
          id: idAllocator.derive.turnItemFromProviderItem({
            driver: MIRT_PROVIDER,
            nativeItemId: identity,
          }),
          nodeId: idAllocator.derive.nodeFromProviderItem({
            driver: MIRT_PROVIDER,
            nativeItemId: identity,
          }),
          threadId: turn.input.threadId,
          runId: turn.input.runId,
          providerThreadId: turn.input.providerThread.id,
          providerTurnId: turn.providerTurn.id,
          nativeItemRef: nativeRef(nativeId),
          parentItemId: null,
          ordinal: turn.ordinals.get(nativeId)!,
          startedAt: turn.started.get(nativeId)!,
          updatedAt: time,
        };
      };

      const publishItem = Effect.fnUntraced(function* (
        turn: ActiveTurn,
        item: OrchestrationV2TurnItem,
        kind: "assistant_message" | "tool_call" | "system",
      ) {
        yield* emit({
          type: "node.updated",
          driver: MIRT_PROVIDER,
          node: {
            id: item.nodeId ?? turn.input.rootNodeId,
            threadId: item.threadId,
            runId: item.runId,
            parentNodeId: turn.input.rootNodeId,
            rootNodeId: turn.input.rootNodeId,
            kind,
            status: item.status,
            countsForRun: false,
            providerThreadId: turn.input.providerThread.id,
            providerTurnId: turn.providerTurn.id,
            nativeItemRef: item.nativeItemRef,
            runtimeRequestId: null,
            checkpointScopeId: null,
            startedAt: item.startedAt,
            completedAt: item.completedAt,
          },
        });
        yield* emit({ type: "turn_item.updated", driver: MIRT_PROVIDER, turnItem: item });
      });

      const publishTool = Effect.fnUntraced(function* (turn: ActiveTurn, callId: string) {
        const tool = turn.tools.get(callId);
        if (!tool) return;
        const time = yield* DateTime.now;
        const running = tool.status === "running";
        const base = {
          ...baseItem(turn, callId, time),
          status: tool.status,
          completedAt: running ? null : time,
          title: tool.name,
        };
        const output = outputText(tool.output);
        let item: OrchestrationV2TurnItem;
        if (tool.kind === "command_execution") {
          item = {
            ...base,
            type: "command_execution",
            input: inputField(tool.input, "command") ?? outputText(tool.input) ?? "",
            ...(output === undefined ? {} : { output }),
            ...(tool.status === "failed" ? { outputIndicatesFailure: true } : {}),
          };
        } else if (tool.kind === "file_search") {
          const pattern = inputField(tool.input, "pattern");
          item = { ...base, type: "file_search", ...(pattern ? { pattern } : {}) };
        } else if (tool.kind === "web_search") {
          const query = inputField(tool.input, "query") ?? inputField(tool.input, "url");
          item = { ...base, type: "web_search", ...(query ? { patterns: [query] } : {}) };
        } else if (tool.kind === "file_change") {
          item = {
            ...base,
            type: "file_change",
            fileName:
              inputField(tool.input, "file_path") ??
              inputField(tool.input, "notebook_path") ??
              tool.name,
          };
        } else {
          item = {
            ...base,
            type: "dynamic_tool",
            toolName: tool.name.trim() || null,
            input: tool.input ?? null,
            ...(tool.output === undefined ? {} : { output: tool.output }),
          };
        }
        yield* publishItem(turn, item, "tool_call");
      });

      const publishNotice = Effect.fnUntraced(function* (
        turn: ActiveTurn,
        nativeId: string,
        message: string,
        level: "info" | "warning",
      ) {
        const time = yield* DateTime.now;
        yield* publishItem(
          turn,
          {
            ...baseItem(turn, nativeId, time),
            type: "system_notice",
            status: "completed",
            completedAt: time,
            title: null,
            message,
            level,
          },
          "system",
        );
      });

      const publishAssistantMessage = Effect.fnUntraced(function* (
        turn: ActiveTurn,
        nativeId: string,
        text: string,
      ) {
        const time = yield* DateTime.now;
        const base = baseItem(turn, nativeId, time);
        const messageId = idAllocator.derive.messageFromProviderItem({
          driver: MIRT_PROVIDER,
          nativeItemId: `${options.instanceId}:${turn.task.id}:${nativeId}`,
        });
        const message: OrchestrationV2ConversationMessage = {
          id: messageId,
          threadId: turn.input.threadId,
          runId: turn.input.runId,
          nodeId: base.nodeId,
          role: "assistant",
          text,
          attachments: [],
          streaming: false,
          createdBy: "agent",
          creationSource: "provider",
          createdAt: base.startedAt,
          updatedAt: time,
        };
        yield* emit({ type: "message.updated", driver: MIRT_PROVIDER, message });
        yield* publishItem(
          turn,
          {
            ...base,
            type: "assistant_message",
            status: "completed",
            completedAt: time,
            title: null,
            messageId,
            text,
            streaming: false,
          },
          "assistant_message",
        );
      });

      const finish = Effect.fnUntraced(function* (
        turn: ActiveTurn,
        status: "completed" | "interrupted" | "cancelled" | "failed",
        detail?: string,
        failureClass: "provider_error" | "transport_error" = "provider_error",
      ) {
        if (active !== turn) return;
        active = undefined;
        // Tool calls still open when the task ends will never get a result.
        for (const [callId, tool] of turn.tools) {
          if (tool.status !== "running") continue;
          tool.status = status === "completed" ? "completed" : status;
          yield* publishTool(turn, callId);
        }
        const completedAt = yield* DateTime.now;
        turn.providerTurn = { ...turn.providerTurn, status, completedAt };
        yield* emit({
          type: "provider_turn.updated",
          driver: MIRT_PROVIDER,
          threadId: turn.input.threadId,
          providerTurn: turn.providerTurn,
        });
        yield* updateThread({
          status: "idle",
          ...(status === "completed" ? { nativeConversationHeadRef: nativeRef(turn.task.id) } : {}),
        });
        yield* updateSession("ready", status === "failed" ? (detail ?? null) : null);
        if (status === "failed") {
          const failure = makeProviderFailure({
            class: failureClass,
            message: detail ?? "The Mirt task failed.",
            retryable: failureClass === "transport_error" ? true : null,
          });
          const base = baseItem(turn, `failure:${turn.task.id}`, completedAt);
          yield* emit({
            type: "turn_item.updated",
            driver: MIRT_PROVIDER,
            turnItem: {
              ...base,
              type: "error",
              status: "failed",
              title: null,
              completedAt,
              failure,
            },
          });
          yield* emit({
            type: "turn.terminal",
            driver: MIRT_PROVIDER,
            providerThreadId: turn.providerTurn.providerThreadId,
            providerTurnId: turn.providerTurn.id,
            runOrdinal: turn.input.runOrdinal,
            status: "failed",
            failure,
            failureItemOrdinal: base.ordinal,
            threadDisposition: "reusable",
          });
        } else {
          yield* emit({
            type: "turn.terminal",
            driver: MIRT_PROVIDER,
            providerThreadId: turn.providerTurn.providerThreadId,
            providerTurnId: turn.providerTurn.id,
            runOrdinal: turn.input.runOrdinal,
            status,
            failure: null,
            threadDisposition: "reusable",
          });
        }
        yield* Deferred.succeed(turn.done, undefined);
      });

      const decodeData = <A, I>(schema: Schema.Codec<A, I>, event: MirtEvent) =>
        Schema.decodeUnknownEffect(schema)(event.data).pipe(
          Effect.mapError(() => protocolError(`mirtd sent an unreadable ${event.type} event`)),
        );

      const handleEvent = Effect.fnUntraced(function* (turn: ActiveTurn, event: MirtEvent) {
        if (active !== turn || event.taskId !== turn.task.id) return;
        if (event.seq !== null) {
          if (event.seq <= turn.lastSeq) return;
          turn.lastSeq = event.seq;
        }
        switch (event.type) {
          case "task.status": {
            const data = yield* decodeData(MirtTaskStatusData, event);
            if (data.status === "running") turn.taskStarted = true;
            if (data.status === "succeeded") yield* finish(turn, "completed");
            else if (data.status === "failed")
              yield* finish(
                turn,
                "failed",
                data.error ?? turn.fatalError ?? turn.doneError ?? undefined,
              );
            else if (data.status === "cancelled")
              yield* finish(turn, turn.taskStarted ? "interrupted" : "cancelled");
            return;
          }
          case "agent.status": {
            const data = yield* decodeData(MirtAgentStatusData, event);
            if (data.status !== "started") return;
            turn.taskStarted = true;
            if (data.model) {
              turn.providerTurn = { ...turn.providerTurn, model: data.model };
              yield* emit({
                type: "provider_turn.updated",
                driver: MIRT_PROVIDER,
                threadId: turn.input.threadId,
                providerTurn: turn.providerTurn,
              });
            }
            return;
          }
          case "agent.message": {
            const data = yield* decodeData(MirtMessageData, event);
            if (!data.text.trim()) return;
            if (data.role === "assistant")
              yield* publishAssistantMessage(turn, event.id, data.text);
            else yield* publishNotice(turn, event.id, data.text, "info");
            return;
          }
          case "agent.tool_call": {
            const data = yield* decodeData(MirtToolCallData, event);
            turn.tools.set(data.callId, {
              name: data.name,
              input: data.input,
              kind: TOOL_KINDS[data.name] ?? "dynamic_tool",
              status: "running",
            });
            yield* publishTool(turn, data.callId);
            return;
          }
          case "agent.tool_result": {
            const data = yield* decodeData(MirtToolResultData, event);
            const tool = turn.tools.get(data.callId);
            if (!tool) return;
            tool.status = data.isError ? "failed" : "completed";
            tool.output = data.output;
            yield* publishTool(turn, data.callId);
            return;
          }
          case "agent.file_change": {
            const data = yield* decodeData(MirtFileChangeData, event);
            const covered = [...turn.tools.values()].some(
              (tool) =>
                tool.kind === "file_change" &&
                (inputField(tool.input, "file_path") ?? inputField(tool.input, "notebook_path")) ===
                  data.path,
            );
            if (covered) return;
            const time = yield* DateTime.now;
            yield* publishItem(
              turn,
              {
                ...baseItem(turn, event.id, time),
                type: "file_change",
                status: "completed",
                completedAt: time,
                title: null,
                fileName: data.path,
                changes: [{ operation: data.action, path: data.path }],
              },
              "tool_call",
            );
            return;
          }
          case "agent.error": {
            const data = yield* decodeData(MirtErrorData, event);
            if (data.fatal) turn.fatalError = data.message;
            else yield* publishNotice(turn, event.id, data.message, "warning");
            return;
          }
          case "agent.done": {
            const data = yield* decodeData(MirtDoneData, event);
            if (data.isError && data.result) turn.doneError = data.result;
            return;
          }
          default:
            return;
        }
      });

      // A 4xx other than 408/429 (bad token, unknown task) will not heal on its own.
      const isRetryableStatus = (status: number | undefined) =>
        status === undefined || status >= 500 || status === 408 || status === 429;

      // A dropped stream resumes after the last seq it delivered; mirtd replays the gap.
      const followTask = (turn: ActiveTurn) => {
        const giveUp = (detail: string) =>
          eventPermit.withPermits(1)(finish(turn, "failed", detail, "transport_error"));
        const follow = (failures: number): Effect.Effect<void> => {
          const from = turn.lastSeq;
          const retry = (detail: string) => {
            // A stream that delivered events was healthy; only back-to-back failures count.
            const next = turn.lastSeq > from ? 1 : failures + 1;
            if (active !== turn) return Effect.void;
            if (next > MAX_STREAM_RECONNECTS) return giveUp(detail);
            const delay = (options.reconnectDelayMs ?? 1_000) * next;
            return (delay > 0 ? Effect.sleep(delay) : Effect.void).pipe(
              Effect.andThen(Effect.suspend(() => follow(next))),
            );
          };
          return api
            .events({ sessionId: turn.task.sessionId, taskId: turn.task.id, after: from })
            .pipe(
              Stream.mapEffect((event) =>
                eventPermit.withPermits(1)(
                  handleEvent(turn, event).pipe(
                    Effect.catch((error) =>
                      finish(turn, "failed", error.detail, "transport_error"),
                    ),
                  ),
                ),
              ),
              // The stream stays open for live events, so stop reading once the task settled.
              Stream.takeUntil(() => active !== turn),
              Stream.runDrain,
              Effect.matchEffect({
                onFailure: (error) =>
                  isRetryableStatus(error.status)
                    ? retry(error.detail)
                    : eventPermit.withPermits(1)(finish(turn, "failed", error.detail)),
                onSuccess: () => retry("The mirtd event stream ended before the task finished."),
              }),
            );
        };
        return follow(0);
      };

      const register = Effect.fnUntraced(function* (
        args: ProviderAdapter.ProviderAdapterV2EnsureThreadInput,
        requireExisting: boolean,
      ) {
        const existing = args.existingProviderThread;
        const existingId = args.forceNewNativeThread
          ? undefined
          : existing?.nativeThreadRef?.nativeId;
        let mirtSession = existingId
          ? Option.getOrUndefined(yield* api.getSession(existingId).pipe(fromApi))
          : undefined;
        if (!mirtSession && requireExisting)
          return yield* protocolError("The Mirt session behind this thread no longer exists");
        if (!mirtSession) {
          const project = yield* ensureProject(cwd).pipe(fromApi);
          const title = args.title?.trim().slice(0, 200);
          mirtSession = yield* api.createSession(project.id, title || undefined).pipe(fromApi);
        }
        const createdAt = yield* DateTime.now;
        thread =
          existing && existing.nativeThreadRef?.nativeId === mirtSession.id
            ? {
                ...existing,
                providerSessionId: input.providerSessionId,
                status: "idle",
                updatedAt: createdAt,
              }
            : {
                id: idAllocator.derive.providerThread({
                  driver: MIRT_PROVIDER,
                  providerInstanceId: options.instanceId,
                  nativeThreadId: mirtSession.id,
                }),
                driver: MIRT_PROVIDER,
                providerInstanceId: options.instanceId,
                providerSessionId: input.providerSessionId,
                appThreadId: args.threadId,
                ownerNodeId: null,
                nativeThreadRef: nativeRef(mirtSession.id),
                nativeConversationHeadRef: null,
                status: "idle",
                firstRunOrdinal: null,
                lastRunOrdinal: null,
                handoffIds: [],
                forkedFrom: null,
                createdAt,
                updatedAt: createdAt,
              };
        yield* emit({
          type: "provider_thread.updated",
          driver: MIRT_PROVIDER,
          providerThread: thread,
        });
        return thread;
      });

      const start = Effect.fnUntraced(function* (
        turnInput: ProviderAdapter.ProviderAdapterV2TurnInput,
      ) {
        const sessionId = nativeSessionId();
        if (!validateThread(turnInput.providerThread) || !sessionId)
          return yield* protocolError("This thread is not attached to its Mirt session");
        if (active)
          return yield* protocolError(
            "Mirt already runs a task for this thread; queue through the orchestrator",
            "previous_turn_active",
          );
        yield* refusePolicy(turnInput.runtimePolicy);
        const target = parseMirtModel(turnInput.modelSelection.model);
        if (Option.isNone(target))
          return yield* protocolError("Pick a Mirt agent and model for this thread");
        const prompt = yield* providerMessageTextWithAttachmentPaths({
          text: turnInput.message.text,
          attachments: turnInput.message.attachments,
          resolveAttachmentPath: providerHost.resolveAttachmentPath,
        });
        if (!prompt.trim()) return yield* protocolError("Mirt tasks need a text prompt");
        const task = yield* api
          .createTask(sessionId, {
            prompt,
            agentId: target.value.agentId,
            model: target.value.model,
          })
          .pipe(fromApi);
        const startedAt = yield* DateTime.now;
        const turn: ActiveTurn = {
          input: turnInput,
          task,
          providerTurn: {
            id: idAllocator.derive.providerTurn({
              driver: MIRT_PROVIDER,
              nativeTurnId: `${options.instanceId}:${task.id}`,
            }),
            providerThreadId: turnInput.providerThread.id,
            nodeId: turnInput.rootNodeId,
            runAttemptId: turnInput.attemptId,
            nativeTurnRef: nativeRef(task.id),
            ordinal: turnInput.providerTurnOrdinal,
            status: "running",
            startedAt,
            completedAt: null,
          },
          ordinals: new Map(),
          started: new Map(),
          tools: new Map(),
          done: yield* Deferred.make<void>(),
          nextOrdinal: turnInput.providerTurnOrdinal * 100 + 1,
          taskStarted: task.startedAt !== null,
          lastSeq: 0,
        };
        yield* Effect.gen(function* () {
          active = turn;
          thread = turnInput.providerThread;
          session = { ...session, model: turnInput.modelSelection.model };
          yield* emit({
            type: "provider_turn.updated",
            driver: MIRT_PROVIDER,
            threadId: turnInput.threadId,
            providerTurn: turn.providerTurn,
          });
          yield* updateThread({
            status: "active",
            firstRunOrdinal: thread.firstRunOrdinal ?? turnInput.runOrdinal,
            lastRunOrdinal: turnInput.runOrdinal,
          });
          yield* updateSession("running");
        }).pipe(eventPermit.withPermits(1));
        yield* followTask(turn).pipe(Effect.forkIn(scope));
      });

      const snapshot = Effect.fnUntraced(function* (current: OrchestrationV2ProviderThread) {
        const sessionId = nativeSessionId();
        if (!sessionId) return yield* protocolError("This thread has no Mirt session");
        const tasks = yield* api.listTasks(sessionId).pipe(fromApi);
        const now = yield* DateTime.now;
        const threadId = current.appThreadId ?? input.threadId;
        const message = (
          task: MirtTask,
          role: "user" | "assistant",
          text: string,
        ): OrchestrationV2ConversationMessage => ({
          id: idAllocator.derive.messageFromProviderItem({
            driver: MIRT_PROVIDER,
            nativeItemId: `${options.instanceId}:${task.id}:${role}`,
          }),
          threadId,
          runId: null,
          nodeId: null,
          role,
          text,
          attachments: [],
          streaming: false,
          createdBy: role === "user" ? "user" : "agent",
          creationSource: "provider",
          createdAt: now,
          updatedAt: now,
        });
        return {
          providerThread: current,
          messages: tasks.flatMap((task) => [
            message(task, "user", task.prompt),
            ...(task.result ? [message(task, "assistant", task.result)] : []),
          ]),
          runtimeRequests: [],
        } satisfies ProviderAdapter.ProviderAdapterV2ThreadSnapshot;
      });

      const runtime: ProviderAdapter.ProviderAdapterV2SessionRuntime = {
        instanceId: options.instanceId,
        driver: MIRT_PROVIDER,
        providerSessionId: input.providerSessionId,
        providerSession: session,
        events: Stream.fromQueue(events),
        ensureThread: (args) =>
          register(args, false).pipe(
            commands.withPermits(1),
            Effect.mapError(
              (cause) =>
                new ProviderAdapter.ProviderAdapterEnsureThreadError({
                  driver: MIRT_PROVIDER,
                  threadId: args.threadId,
                  cause,
                }),
            ),
          ),
        resumeThread: (args) =>
          register(
            {
              threadId: args.threadId ?? args.providerThread.appThreadId ?? input.threadId,
              modelSelection: args.modelSelection ?? input.modelSelection,
              runtimePolicy: args.runtimePolicy ?? input.runtimePolicy,
              existingProviderThread: args.providerThread,
            },
            true,
          ).pipe(
            commands.withPermits(1),
            Effect.mapError(
              (cause) =>
                new ProviderAdapter.ProviderAdapterResumeThreadError({
                  driver: MIRT_PROVIDER,
                  providerSessionId: input.providerSessionId,
                  providerThreadId: args.providerThread.id,
                  cause,
                }),
            ),
          ),
        startTurn: (args) =>
          start(args).pipe(
            commands.withPermits(1),
            Effect.mapError(
              (cause) =>
                new ProviderAdapter.ProviderAdapterTurnStartError({
                  driver: MIRT_PROVIDER,
                  threadId: args.threadId,
                  providerThreadId: args.providerThread.id,
                  runId: args.runId,
                  cause,
                }),
            ),
          ),
        steerTurn: (args) =>
          Effect.fail(
            new ProviderAdapter.ProviderAdapterSteerRunUnsupportedError({
              driver: MIRT_PROVIDER,
              providerThreadId: args.providerThread.id,
            }),
          ),
        interruptTurn: Effect.fn("MirtAdapter.interruptTurn")(
          function* (args) {
            const turn = active;
            if (!turn && args.requestRuntimeRestart === true) return;
            if (
              !turn ||
              turn.providerTurn.id !== args.providerTurnId ||
              !validateThread(args.providerThread)
            )
              return yield* protocolError("This Mirt task is no longer running");
            yield* api.cancelTask(turn.task.id).pipe(fromApi);
            yield* Deferred.await(turn.done).pipe(
              Effect.timeoutOrElse({
                duration: options.interruptTimeoutMs ?? 30_000,
                orElse: () =>
                  Effect.fail(
                    new ProviderAdapter.ProviderAdapterInterruptTimeoutError({
                      driver: MIRT_PROVIDER,
                      providerThreadId: args.providerThread.id,
                      providerTurnId: args.providerTurnId,
                      timeoutMs: options.interruptTimeoutMs ?? 30_000,
                    }),
                  ),
              }),
            );
          },
          (effect, args) =>
            effect.pipe(
              Effect.mapError((cause) =>
                cause._tag === "ProviderAdapterInterruptTimeoutError"
                  ? cause
                  : new ProviderAdapter.ProviderAdapterInterruptError({
                      driver: MIRT_PROVIDER,
                      providerThreadId: args.providerThread.id,
                      providerTurnId: args.providerTurnId,
                      cause,
                    }),
              ),
            ),
        ),
        respondToRuntimeRequest: (args) =>
          Effect.fail(
            new ProviderAdapter.ProviderAdapterRuntimeRequestResponseError({
              driver: MIRT_PROVIDER,
              requestId: args.requestId,
              cause: "Mirt does not raise runtime requests.",
            }),
          ),
        readThreadSnapshot: (args) =>
          (validateThread(args.providerThread)
            ? snapshot(args.providerThread)
            : Effect.fail(protocolError("Snapshot requested for a different Mirt thread"))
          ).pipe(
            Effect.mapError(
              (cause) =>
                new ProviderAdapter.ProviderAdapterReadThreadSnapshotError({
                  driver: MIRT_PROVIDER,
                  providerThreadId: args.providerThread.id,
                  cause,
                }),
            ),
          ),
        rollbackThread: (args) =>
          Effect.fail(
            new ProviderAdapter.ProviderAdapterRollbackThreadError({
              driver: MIRT_PROVIDER,
              providerThreadId: args.providerThread.id,
              checkpointId: args.target.checkpointId,
              cause: "Mirt does not support conversation rollback.",
            }),
          ),
        forkThread: (args) =>
          Effect.fail(
            new ProviderAdapter.ProviderAdapterForkThreadError({
              driver: MIRT_PROVIDER,
              providerThreadId: args.sourceProviderThread.id,
              cause: "Mirt does not support native forks.",
            }),
          ),
      };
      return runtime;
    }),
  });
});
