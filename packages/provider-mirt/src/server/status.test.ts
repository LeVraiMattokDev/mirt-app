import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { MirtSettings } from "../settings.ts";
import { MirtApiError, type MirtApi } from "./api.ts";
import type { MirtAgentInfo } from "./protocol.ts";
import { checkMirtProviderStatus } from "./status.ts";

const settings = Schema.decodeSync(MirtSettings)({});
const unused = Effect.die("not used by the status check");

const apiListing = (
  listAgents: Effect.Effect<ReadonlyArray<MirtAgentInfo>, MirtApiError>,
): MirtApi => ({
  listAgents,
  listProjects: unused,
  createProject: () => unused,
  getSession: () => unused,
  createSession: () => unused,
  listTasks: () => unused,
  createTask: () => unused,
  cancelTask: () => unused,
  events: () => Stream.die("not used by the status check"),
});

const claudeCode: MirtAgentInfo = {
  id: "claude-code",
  displayName: "Claude Code",
  capabilities: { implemented: true, models: ["sonnet"] },
  availability: { available: true },
};

describe("checkMirtProviderStatus", () => {
  it.effect("is ready with the agents mirtd reports", () =>
    Effect.gen(function* () {
      const snapshot = yield* checkMirtProviderStatus(
        settings,
        apiListing(Effect.succeed([claudeCode])),
      );
      assert.equal(snapshot.status, "ready");
      assert.equal(snapshot.auth.status, "authenticated");
      assert.deepStrictEqual(
        snapshot.models.map((model) => model.slug),
        ["claude-code", "claude-code/sonnet"],
      );
    }),
  );

  it.effect("warns when mirtd reports no available agent", () =>
    Effect.gen(function* () {
      const snapshot = yield* checkMirtProviderStatus(
        settings,
        apiListing(
          Effect.succeed([{ ...claudeCode, availability: { available: false, reason: "no CLI" } }]),
        ),
      );
      assert.equal(snapshot.status, "warning");
      assert.match(snapshot.message ?? "", /no available agent/);
    }),
  );

  it.effect("reports a rejected token as signed out", () =>
    Effect.gen(function* () {
      const snapshot = yield* checkMirtProviderStatus(
        settings,
        apiListing(Effect.fail(new MirtApiError({ detail: "unauthorized", status: 401 }))),
      );
      assert.equal(snapshot.status, "error");
      assert.equal(snapshot.auth.status, "unauthenticated");
      assert.match(snapshot.message ?? "", /rejected the token/);
    }),
  );

  it.effect("reports an unreachable daemon as not installed", () =>
    Effect.gen(function* () {
      const detail = "mirtd is not reachable at http://127.0.0.1:4317. Start it with mirtd serve.";
      const snapshot = yield* checkMirtProviderStatus(
        settings,
        apiListing(Effect.fail(new MirtApiError({ detail }))),
      );
      assert.equal(snapshot.status, "error");
      assert.isFalse(snapshot.installed);
      assert.equal(snapshot.message, detail);
    }),
  );
});
