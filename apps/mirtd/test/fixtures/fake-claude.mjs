#!/usr/bin/env node
// Fake `claude` CLI for tests. No network, no API key.
//   --version                 prints a version
//   FAKE_CLAUDE_FIXTURE=path  JSONL file to replay on stdout (default: claude-stream.jsonl)
//   FAKE_CLAUDE_RECORD=path   write {args, cwd, stdin, pid} as JSON to this path
//   FAKE_CLAUDE_LOG=path      append "<event> <pid> <epoch ms>" lines (start, exit, sigterm…)
//   FAKE_CLAUDE_PIDFILE=path  where the grandchild modes write the grandchild pid
//   FAKE_CLAUDE_MODE:
//     replay       (default) print the fixture and exit 0
//     hang         print init then wait until killed
//     crash        print to stderr and exit 3 without a result
//     ignore-term  print init, ignore SIGTERM, wait until SIGKILLed
//     grandchild   spawn a SIGTERM-ignoring grandchild that shares stdout, print init, wait
//     orphan       spawn a SIGTERM-ignoring grandchild that shares stdout, replay fixture, exit 0
//     linger       replay fixture, then stay alive FAKE_CLAUDE_LINGER_MS (default 300) before exiting 0
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args.includes("--version")) {
  process.stdout.write("9.9.9 (Fake Claude)\n");
  process.exit(0);
}

const log = (what) => {
  if (process.env.FAKE_CLAUDE_LOG)
    appendFileSync(process.env.FAKE_CLAUDE_LOG, `${what} ${process.pid} ${Date.now()}\n`);
};
log("start");
process.on("exit", () => log("exit"));

let stdin = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) stdin += chunk;

if (process.env.FAKE_CLAUDE_RECORD) {
  writeFileSync(
    process.env.FAKE_CLAUDE_RECORD,
    JSON.stringify({ args, cwd: process.cwd(), stdin, pid: process.pid }),
  );
}

const here = dirname(fileURLToPath(import.meta.url));
const replay = () =>
  process.stdout.write(
    readFileSync(process.env.FAKE_CLAUDE_FIXTURE ?? join(here, "claude-stream.jsonl"), "utf8"),
  );
const init = () =>
  process.stdout.write(
    JSON.stringify({ type: "system", subtype: "init", session_id: "fake", model: "x" }) + "\n",
  );
const forever = () => setInterval(() => {}, 1000);
const spawnGrandchild = () => {
  const gc = spawn(
    process.execPath,
    ["-e", "process.on('SIGTERM',()=>{}); setInterval(()=>{},1000)"],
    {
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  if (process.env.FAKE_CLAUDE_PIDFILE)
    writeFileSync(process.env.FAKE_CLAUDE_PIDFILE, String(gc.pid));
};

switch (process.env.FAKE_CLAUDE_MODE ?? "replay") {
  case "crash":
    process.stderr.write("fatal: simulated crash\n");
    process.exit(3);
    break;
  case "hang":
    init();
    forever();
    break;
  case "ignore-term":
    process.on("SIGTERM", () => log("sigterm-ignored"));
    init();
    forever();
    break;
  case "grandchild":
    spawnGrandchild();
    init();
    forever();
    break;
  case "orphan":
    spawnGrandchild();
    replay();
    process.exit(0);
    break;
  case "linger":
    process.on("SIGTERM", () => {
      log("sigterm");
      process.exit(143);
    });
    replay();
    setTimeout(() => process.exit(0), Number(process.env.FAKE_CLAUDE_LINGER_MS ?? 300));
    break;
  default:
    replay();
}
