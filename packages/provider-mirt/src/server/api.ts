import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";

import {
  MirtAgentList,
  MirtErrorBody,
  MirtEvent,
  MirtProject,
  MirtProjectList,
  MirtSession,
  MirtTask,
  MirtTaskList,
  type MirtAgentInfo,
} from "./protocol.ts";

/** Details never carry the token or a request: errors can reach logs and clients. */
export class MirtApiError extends Schema.TaggedError<MirtApiError>()("MirtApiError", {
  detail: Schema.String,
  status: Schema.optional(Schema.Number),
  code: Schema.optional(Schema.String),
}) {
  override get message(): string {
    return this.detail;
  }
}

export interface MirtTaskInput {
  readonly prompt: string;
  readonly agentId: string;
  readonly model: string | null;
}

export interface MirtEventFilter {
  readonly sessionId: string;
  readonly taskId: string;
  /** Replays persisted events with a larger seq first; 0 replays the task's whole history. */
  readonly after: number;
}

export interface MirtApi {
  readonly listAgents: Effect.Effect<ReadonlyArray<MirtAgentInfo>, MirtApiError>;
  readonly listProjects: Effect.Effect<ReadonlyArray<MirtProject>, MirtApiError>;
  readonly createProject: (input: {
    readonly name: string;
    readonly rootPath: string;
  }) => Effect.Effect<MirtProject, MirtApiError>;
  readonly getSession: (
    sessionId: string,
  ) => Effect.Effect<Option.Option<MirtSession>, MirtApiError>;
  readonly createSession: (
    projectId: string,
    title: string | undefined,
  ) => Effect.Effect<MirtSession, MirtApiError>;
  readonly listTasks: (sessionId: string) => Effect.Effect<ReadonlyArray<MirtTask>, MirtApiError>;
  readonly createTask: (
    sessionId: string,
    input: MirtTaskInput,
  ) => Effect.Effect<MirtTask, MirtApiError>;
  readonly cancelTask: (taskId: string) => Effect.Effect<MirtTask, MirtApiError>;
  readonly events: (filter: MirtEventFilter) => Stream.Stream<MirtEvent, MirtApiError>;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** mirtd accepts the bearer token from anyone who can reach it, so it must stay on this host. */
export const parseLoopbackBaseUrl = (value: string): Option.Option<string> => {
  if (!URL.canParse(value)) return Option.none();
  const url = new URL(value);
  if (url.protocol !== "http:" || !LOOPBACK_HOSTS.has(url.hostname)) return Option.none();
  if (url.username || url.password || url.search || url.hash) return Option.none();
  return Option.some(`${url.origin}${url.pathname.replace(/\/+$/, "")}`);
};

/** Error details can reach clients, so an address never carries its userinfo there. */
const redactBaseUrl = (value: string): string => {
  if (!URL.canParse(value)) return value.replace(/\/\/[^/@]*@/, "//");
  const url = new URL(value);
  url.username = "";
  url.password = "";
  return url.toString();
};

// Covers one JSON call, body included; the SSE stream stays open on purpose and has no limit.
const REQUEST_TIMEOUT = "15 seconds";

/** Folds SSE lines into the `data` payload of each complete frame. */
export const foldSseLine = (
  pending: string | undefined,
  line: string,
): readonly [string | undefined, ReadonlyArray<string>] => {
  if (line === "") return [undefined, pending === undefined ? [] : [pending]];
  if (!line.startsWith("data:")) return [pending, []];
  const value = line.slice(5).replace(/^ /, "");
  return [pending === undefined ? value : `${pending}\n${value}`, []];
};

const decodeEvent = Schema.decodeUnknownEffect(Schema.fromJsonString(MirtEvent));
const decodeErrorBody = Schema.decodeUnknownOption(MirtErrorBody);

export const makeMirtApi = Effect.fn("makeMirtApi")(function* (input: {
  readonly baseUrl: string;
  readonly tokenPath: string;
}) {
  const http = yield* HttpClient.HttpClient;
  const fileSystem = yield* FileSystem.FileSystem;

  const base = Effect.fromOption(parseLoopbackBaseUrl(input.baseUrl)).pipe(
    Effect.mapError(
      () =>
        new MirtApiError({
          detail: `The mirtd address must be a loopback http URL such as http://127.0.0.1:4317 (got "${redactBaseUrl(input.baseUrl)}").`,
        }),
    ),
  );
  const token = fileSystem.readFileString(input.tokenPath).pipe(
    Effect.map((value) => value.trim()),
    // A CR or LF would split the Authorization header.
    Effect.filterOrFail(
      (value) => value.length > 0 && !/[\r\n]/.test(value),
      () => undefined,
    ),
    Effect.mapError(
      () =>
        new MirtApiError({
          detail: `Cannot read the mirtd token from ${input.tokenPath}. Start mirtd once with mirtd serve.`,
        }),
    ),
  );

  const execute = Effect.fnUntraced(function* (
    method: "GET" | "POST",
    path: string,
    options: {
      readonly body?: unknown;
      readonly urlParams?: Record<string, string>;
      readonly accept?: string;
    } = {},
  ) {
    const origin = yield* base;
    let request = HttpClientRequest.make(method)(`${origin}${path}`).pipe(
      HttpClientRequest.bearerToken(yield* token),
      HttpClientRequest.setHeader("accept", options.accept ?? "application/json"),
    );
    if (options.urlParams) request = HttpClientRequest.setUrlParams(request, options.urlParams);
    if (options.body !== undefined)
      request = HttpClientRequest.bodyJsonUnsafe(request, options.body);
    const response = yield* http.execute(request).pipe(
      Effect.mapError(
        () =>
          new MirtApiError({
            detail: `mirtd is not reachable at ${origin}. Start it with mirtd serve.`,
          }),
      ),
    );
    if (response.status < 400) return response;
    const body = yield* response.json.pipe(Effect.orElseSucceed(() => null));
    const error = Option.getOrUndefined(decodeErrorBody(body))?.error;
    return yield* new MirtApiError({
      detail: `mirtd ${method} ${path} failed (${response.status}${error ? `, ${error.code}` : ""})${error ? `: ${error.message}` : "."}`,
      status: response.status,
      ...(error ? { code: error.code } : {}),
    });
  });

  const json = <S extends Schema.Top>(schema: S) => {
    const decode = Schema.decodeUnknownEffect(schema);
    return (response: HttpClientResponse.HttpClientResponse) =>
      response.json.pipe(
        Effect.flatMap(decode),
        Effect.mapError(
          () => new MirtApiError({ detail: "mirtd returned an unexpected response." }),
        ),
      );
  };
  const call = <S extends Schema.Top>(
    method: "GET" | "POST",
    path: string,
    schema: S,
    options?: { readonly body?: unknown },
  ) =>
    execute(method, path, options).pipe(
      Effect.flatMap(json(schema)),
      Effect.timeoutOrElse({
        duration: REQUEST_TIMEOUT,
        orElse: () =>
          Effect.fail(
            new MirtApiError({ detail: `mirtd did not answer ${method} ${path} in time.` }),
          ),
      }),
    );

  const api: MirtApi = {
    listAgents: call("GET", "/v1/agents", MirtAgentList).pipe(Effect.map((body) => body.agents)),
    listProjects: call("GET", "/v1/projects", MirtProjectList).pipe(
      Effect.map((body) => body.projects),
    ),
    createProject: (body) => call("POST", "/v1/projects", MirtProject, { body }),
    getSession: (sessionId) =>
      call("GET", `/v1/sessions/${encodeURIComponent(sessionId)}`, MirtSession).pipe(
        Effect.asSome,
        Effect.catchIf(
          (error) => error.status === 404,
          () => Effect.succeedNone,
        ),
      ),
    createSession: (projectId, title) =>
      call("POST", `/v1/projects/${encodeURIComponent(projectId)}/sessions`, MirtSession, {
        body: title ? { title } : {},
      }),
    listTasks: (sessionId) =>
      call("GET", `/v1/sessions/${encodeURIComponent(sessionId)}/tasks`, MirtTaskList).pipe(
        Effect.map((body) => body.tasks),
      ),
    createTask: (sessionId, task) =>
      call("POST", `/v1/sessions/${encodeURIComponent(sessionId)}/tasks`, MirtTask, {
        body: {
          prompt: task.prompt,
          agentId: task.agentId,
          ...(task.model === null ? {} : { model: task.model }),
        },
      }),
    cancelTask: (taskId) =>
      call("POST", `/v1/tasks/${encodeURIComponent(taskId)}/cancel`, MirtTask),
    events: (filter) =>
      Stream.unwrap(
        execute("GET", "/v1/events", {
          accept: "text/event-stream",
          urlParams: {
            sessionId: filter.sessionId,
            taskId: filter.taskId,
            after: String(filter.after),
          },
        }).pipe(
          Effect.map((response) =>
            response.stream.pipe(
              Stream.mapError(
                () => new MirtApiError({ detail: "The mirtd event stream was interrupted." }),
              ),
              Stream.decodeText(),
              Stream.splitLines,
              Stream.mapAccum((): string | undefined => undefined, foldSseLine),
              Stream.mapEffect((data) =>
                decodeEvent(data).pipe(
                  Effect.mapError(
                    () => new MirtApiError({ detail: "mirtd sent an unreadable event." }),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
  };
  return api;
});
