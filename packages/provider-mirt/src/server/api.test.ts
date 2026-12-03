import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { TestClock } from "effect/testing";
import * as Headers from "effect/http/Headers";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as UrlParams from "effect/http/UrlParams";

import { foldSseLine, makeMirtApi, parseLoopbackBaseUrl } from "./api.ts";
import { mirtModelsFromAgents } from "./status.ts";

const TOKEN = "test-token-0123456789abcdefghijklmnopqrstuvwxyz";

const withTokenFile = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "mirt-token-" });
  const tokenPath = path.join(dir, "token");
  yield* fileSystem.writeFileString(tokenPath, `${TOKEN}\n`);
  return tokenPath;
});

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
}

const fakeMirtd = (
  seen: Seen[],
  respond: (url: URL) => Response = () => Response.json({ agents: [] }),
) =>
  HttpClient.make((request) => {
    const query = UrlParams.toString(request.urlParams);
    const url = new URL(query ? `${request.url}?${query}` : request.url);
    seen.push({
      method: request.method,
      url: url.toString(),
      authorization: Option.getOrUndefined(Headers.get(request.headers, "authorization")),
    });
    return Effect.succeed(HttpClientResponse.fromWeb(request, respond(url)));
  });

describe("makeMirtApi", () => {
  it.effect("sends the token from the token file as a bearer header", () =>
    Effect.gen(function* () {
      const seen: Seen[] = [];
      const api = yield* makeMirtApi({
        baseUrl: "http://127.0.0.1:4317/",
        tokenPath: yield* withTokenFile,
      }).pipe(Effect.provideService(HttpClient.HttpClient, fakeMirtd(seen)));

      assert.deepStrictEqual(yield* api.listAgents, []);
      assert.deepStrictEqual(seen, [
        {
          method: "GET",
          url: "http://127.0.0.1:4317/v1/agents",
          authorization: `Bearer ${TOKEN}`,
        },
      ]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("refuses a non-loopback address before sending the token", () =>
    Effect.gen(function* () {
      const seen: Seen[] = [];
      const api = yield* makeMirtApi({
        baseUrl: "http://192.168.1.20:4317",
        tokenPath: yield* withTokenFile,
      }).pipe(Effect.provideService(HttpClient.HttpClient, fakeMirtd(seen)));

      const error = yield* api.listAgents.pipe(Effect.flip);
      assert.match(error.detail, /loopback/);
      assert.deepStrictEqual(seen, []);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("reports mirtd errors without the token", () =>
    Effect.gen(function* () {
      const api = yield* makeMirtApi({
        baseUrl: "http://localhost:4317",
        tokenPath: yield* withTokenFile,
      }).pipe(
        Effect.provideService(
          HttpClient.HttpClient,
          fakeMirtd([], () =>
            Response.json(
              { error: { code: "unauthorized", message: "missing or invalid token" } },
              { status: 401 },
            ),
          ),
        ),
      );

      const error = yield* api.listAgents.pipe(Effect.flip);
      assert.equal(error.status, 401);
      assert.equal(error.code, "unauthorized");
      assert.notInclude(JSON.stringify(error), TOKEN);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("refuses a token that would split the Authorization header", () =>
    Effect.gen(function* () {
      const seen: Seen[] = [];
      const fileSystem = yield* FileSystem.FileSystem;
      const tokenPath = yield* withTokenFile;
      yield* fileSystem.writeFileString(tokenPath, `${TOKEN}\r\nX-Injected: 1\n`);
      const api = yield* makeMirtApi({ baseUrl: "http://127.0.0.1:4317", tokenPath }).pipe(
        Effect.provideService(HttpClient.HttpClient, fakeMirtd(seen)),
      );

      const error = yield* api.listAgents.pipe(Effect.flip);
      assert.match(error.detail, /Cannot read the mirtd token/);
      assert.deepStrictEqual(seen, []);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("leaves credentials out of a rejected address", () =>
    Effect.gen(function* () {
      const api = yield* makeMirtApi({
        baseUrl: "http://admin:hunter2@example.com:4317",
        tokenPath: yield* withTokenFile,
      }).pipe(Effect.provideService(HttpClient.HttpClient, fakeMirtd([])));

      const error = yield* api.listAgents.pipe(Effect.flip);
      assert.include(error.detail, "http://example.com:4317");
      assert.notInclude(error.detail, "hunter2");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("gives up on a JSON call mirtd never answers", () =>
    Effect.gen(function* () {
      const api = yield* makeMirtApi({
        baseUrl: "http://127.0.0.1:4317",
        tokenPath: yield* withTokenFile,
      }).pipe(
        Effect.provideService(
          HttpClient.HttpClient,
          HttpClient.make(() => Effect.never),
        ),
      );

      const fiber = yield* api.listAgents.pipe(Effect.flip, Effect.forkChild);
      yield* TestClock.adjust("15 seconds");
      const error = yield* Fiber.join(fiber);
      assert.match(error.detail, /did not answer GET \/v1\/agents/);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("returns none for a missing session", () =>
    Effect.gen(function* () {
      const api = yield* makeMirtApi({
        baseUrl: "http://127.0.0.1:4317",
        tokenPath: yield* withTokenFile,
      }).pipe(
        Effect.provideService(
          HttpClient.HttpClient,
          fakeMirtd([], () =>
            Response.json({ error: { code: "not_found", message: "no" } }, { status: 404 }),
          ),
        ),
      );

      assert.isTrue(Option.isNone(yield* api.getSession("ses_gone")));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("reads task events from the SSE stream", () =>
    Effect.gen(function* () {
      const seen: Seen[] = [];
      const event = (seq: number, type: string, data: object) =>
        JSON.stringify({
          seq,
          id: `evt_${seq}`,
          type,
          projectId: "prj_1",
          sessionId: "ses_1",
          taskId: "tsk_1",
          data,
          createdAt: "2026-12-03T00:00:00.000Z",
        });
      const body = [
        ": ping",
        "",
        `id: 3`,
        `event: agent.message`,
        `data: ${event(3, "agent.message", { role: "assistant", text: "Hi" })}`,
        "",
        `id: 4`,
        `event: task.status`,
        `data: ${event(4, "task.status", { status: "succeeded" })}`,
        "",
        "",
      ].join("\n");
      const api = yield* makeMirtApi({
        baseUrl: "http://127.0.0.1:4317",
        tokenPath: yield* withTokenFile,
      }).pipe(
        Effect.provideService(
          HttpClient.HttpClient,
          fakeMirtd(
            seen,
            () => new Response(body, { headers: { "content-type": "text/event-stream" } }),
          ),
        ),
      );

      const events = yield* api
        .events({ sessionId: "ses_1", taskId: "tsk_1", after: 2 })
        .pipe(Stream.runCollect);
      assert.deepStrictEqual(
        events.map((received) => [received.seq, received.type]),
        [
          [3, "agent.message"],
          [4, "task.status"],
        ],
      );
      assert.equal(
        seen[0]?.url,
        "http://127.0.0.1:4317/v1/events?sessionId=ses_1&taskId=tsk_1&after=2",
      );
      assert.equal(seen[0]?.authorization, `Bearer ${TOKEN}`);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});

describe("parseLoopbackBaseUrl", () => {
  it("accepts loopback http addresses only", () => {
    assert.deepStrictEqual(
      parseLoopbackBaseUrl("http://127.0.0.1:4317/"),
      Option.some("http://127.0.0.1:4317"),
    );
    assert.deepStrictEqual(
      parseLoopbackBaseUrl("http://[::1]:4317"),
      Option.some("http://[::1]:4317"),
    );
    for (const rejected of [
      "https://127.0.0.1:4317",
      "http://example.com:4317",
      "http://user:pass@localhost:4317",
      "not a url",
    ])
      assert.isTrue(Option.isNone(parseLoopbackBaseUrl(rejected)), rejected);
  });
});

describe("foldSseLine", () => {
  it("joins multi-line data and drops comments", () => {
    let pending: string | undefined;
    const frames: string[] = [];
    for (const line of [": ping", "", "event: x", "data: a", "data: b", "", ""]) {
      const [next, out] = foldSseLine(pending, line);
      pending = next;
      frames.push(...out);
    }
    assert.deepStrictEqual(frames, ["a\nb"]);
  });
});

describe("mirtModelsFromAgents", () => {
  it("lists usable agents with their models and defaults to a real agent", () => {
    const agent = (id: string, models: string[], available = true) => ({
      id,
      displayName: id,
      capabilities: { implemented: true, models },
      availability: { available },
    });
    const models = mirtModelsFromAgents([
      agent("mock", []),
      agent("claude-code", ["sonnet", "opus"]),
      agent("gemini", ["pro"], false),
    ]);
    assert.deepStrictEqual(
      models.map((model) => [model.slug, model.isDefault ?? false]),
      [
        ["mock", false],
        ["claude-code", true],
        ["claude-code/sonnet", false],
        ["claude-code/opus", false],
      ],
    );
  });
});
