import * as Schema from "effect/Schema";

// Shapes from mirtd's docs/api.md. Decoding ignores fields this driver does not read.
export const MirtProject = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  rootPath: Schema.String,
});
export type MirtProject = typeof MirtProject.Type;

export const MirtSession = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  title: Schema.String,
});
export type MirtSession = typeof MirtSession.Type;

export const MirtTaskStatus = Schema.Literals([
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export type MirtTaskStatus = typeof MirtTaskStatus.Type;

export const MirtTask = Schema.Struct({
  id: Schema.String,
  sessionId: Schema.String,
  prompt: Schema.String,
  agentId: Schema.String,
  model: Schema.NullOr(Schema.String),
  status: MirtTaskStatus,
  result: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
  startedAt: Schema.NullOr(Schema.String),
});
export type MirtTask = typeof MirtTask.Type;

export const MirtAgentInfo = Schema.Struct({
  id: Schema.String,
  displayName: Schema.String,
  capabilities: Schema.Struct({
    implemented: Schema.Boolean,
    models: Schema.Array(Schema.String),
  }),
  availability: Schema.Struct({
    available: Schema.Boolean,
    version: Schema.optional(Schema.String),
    reason: Schema.optional(Schema.String),
  }),
});
export type MirtAgentInfo = typeof MirtAgentInfo.Type;

export const MirtAgentList = Schema.Struct({ agents: Schema.Array(MirtAgentInfo) });
export const MirtProjectList = Schema.Struct({ projects: Schema.Array(MirtProject) });
export const MirtTaskList = Schema.Struct({ tasks: Schema.Array(MirtTask) });

export const MirtErrorBody = Schema.Struct({
  error: Schema.Struct({ code: Schema.String, message: Schema.String }),
});

export const MirtEvent = Schema.Struct({
  seq: Schema.NullOr(Schema.Number),
  id: Schema.String,
  type: Schema.String,
  sessionId: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  data: Schema.Record(Schema.String, Schema.Unknown),
  createdAt: Schema.String,
});
export type MirtEvent = typeof MirtEvent.Type;

export const MirtTaskStatusData = Schema.Struct({
  status: MirtTaskStatus,
  error: Schema.optional(Schema.NullOr(Schema.String)),
});
export const MirtAgentStatusData = Schema.Struct({
  status: Schema.String,
  model: Schema.optional(Schema.NullOr(Schema.String)),
});
export const MirtMessageData = Schema.Struct({
  role: Schema.Literals(["assistant", "system"]),
  text: Schema.String,
});
export const MirtToolCallData = Schema.Struct({
  callId: Schema.String,
  name: Schema.String,
  input: Schema.Unknown,
});
export const MirtToolResultData = Schema.Struct({
  callId: Schema.String,
  output: Schema.Unknown,
  isError: Schema.Boolean,
});
export const MirtFileChangeData = Schema.Struct({ path: Schema.String, action: Schema.String });
export const MirtErrorData = Schema.Struct({ message: Schema.String, fatal: Schema.Boolean });
export const MirtDoneData = Schema.Struct({
  result: Schema.optional(Schema.NullOr(Schema.String)),
  isError: Schema.optional(Schema.Boolean),
});
