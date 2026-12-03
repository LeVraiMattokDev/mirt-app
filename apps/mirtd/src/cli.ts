#!/usr/bin/env node
import { parseArgs } from "node:util";
import { ensureToken, loadConfig } from "./config.ts";

// The API server (zod, node:http, node:sqlite) loads only for the commands that use it, so
// `--help` and `token` do not pay for it.

const USAGE = `mirtd: the Mirt backend daemon (local API for the Mirt app)

Usage:
  mirtd serve [--host 127.0.0.1] [--port 4317]  start the local API server
  mirtd token                                   print the local API token and where it is stored
  mirtd agents                                  list agent adapters and whether they are available

Environment: MIRT_HOME, MIRT_DB, MIRT_HOST, MIRT_PORT, MIRT_MAX_CONCURRENCY, MIRT_ALLOWED_ORIGINS,
MIRT_ALLOWED_HOSTS, MIRT_TOKEN, MIRT_DISABLE_MOCK_AGENT, MIRT_CLAUDE_BIN, MIRT_CLAUDE_PERMISSION_MODE
(see .env.example).`;

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      host: { type: "string" },
      port: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const cmd = positionals[0] ?? "serve";
  if (values.help || cmd === "help") {
    console.log(USAGE);
    return 0;
  }

  const config = loadConfig({
    ...process.env,
    ...(values.host ? { MIRT_HOST: values.host } : {}),
    ...(values.port ? { MIRT_PORT: values.port } : {}),
  });

  switch (cmd) {
    case "serve": {
      if (!LOOPBACK.has(config.host)) {
        console.warn(
          `[mirtd] WARNING: binding to non-loopback host ${config.host}. The API controls coding agents on this machine.`,
        );
      }
      const { startMirt } = await import("./server.ts");
      const mirt = await startMirt(config);
      console.log(`[mirtd] API listening on ${mirt.http.url}`);
      console.log(`[mirtd] data: ${config.dbPath}`);
      console.log(
        `[mirtd] token: ${mirt.tokenPath ?? "(from MIRT_TOKEN)"} (send as "Authorization: Bearer <token>")`,
      );
      let stopping = false;
      const shutdown = (sig: string) => {
        if (stopping) return;
        stopping = true;
        console.log(`[mirtd] ${sig} received, stopping…`);
        mirt.stop().then(
          () => process.exit(0),
          (err: unknown) => {
            console.error(err);
            process.exit(1);
          },
        );
      };
      process.on("SIGINT", () => shutdown("SIGINT"));
      process.on("SIGTERM", () => shutdown("SIGTERM"));
      return -1; // keep running
    }
    case "token": {
      const { token, path } = ensureToken(config.home);
      console.log(token);
      console.error(path ? `(stored in ${path})` : "(from MIRT_TOKEN)");
      return 0;
    }
    case "agents": {
      const [{ defaultAdapters }, { AgentRegistry }] = await Promise.all([
        import("./app.ts"),
        import("./agents/registry.ts"),
      ]);
      const agents = await new AgentRegistry(defaultAdapters(config)).list();
      for (const a of agents) {
        const state = a.availability.available
          ? `available${a.availability.version ? ` (${a.availability.version})` : ""}`
          : `unavailable: ${a.availability.reason ?? "unknown"}`;
        console.log(`${a.id.padEnd(14)} ${a.displayName.padEnd(40)} ${state}`);
      }
      return 0;
    }
    default:
      console.error(`unknown command: ${cmd}\n\n${USAGE}`);
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code >= 0) process.exit(code);
  },
  (err: unknown) => {
    console.error("[mirtd]", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
