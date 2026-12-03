import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

/** Locate an executable on PATH (or verify an explicit path). Returns null when not found. */
export async function findExecutable(
  nameOrPath: string,
  envPath = process.env.PATH ?? "",
): Promise<string | null> {
  const candidates: string[] = [];
  if (isAbsolute(nameOrPath) || nameOrPath.includes("/")) {
    candidates.push(nameOrPath);
  } else {
    const exts = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
    for (const dir of envPath.split(delimiter).filter(Boolean)) {
      for (const ext of exts) candidates.push(join(dir, nameOrPath + ext));
    }
  }
  for (const c of candidates) {
    try {
      await access(c, constants.X_OK);
      return c;
    } catch {
      // keep looking
    }
  }
  return null;
}

/** Run a short command and capture stdout (e.g. `--version`). Never throws. */
export function captureOutput(
  cmd: string,
  args: string[],
  timeoutMs = 5_000,
): Promise<string | null> {
  return new Promise((resolve) => {
    let out = "";
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(cmd, args, { stdio: "pipe", timeout: timeoutMs });
    } catch {
      resolve(null);
      return;
    }
    child.stdin.end();
    child.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.on("error", () => resolve(null));
    child.on("close", (code) => resolve(code === 0 ? out.trim() : null));
  });
}

export type ProcessEvent =
  | { kind: "line"; line: string }
  | { kind: "exit"; code: number | null; signal: NodeJS.Signals | null; stderr: string };

export interface StreamProcessOptions {
  cmd: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv | undefined;
  /** Written to stdin, then stdin is closed. */
  stdin?: string | undefined;
  signal: AbortSignal;
  /** Grace period between SIGTERM and SIGKILL when stopping the process tree. Default 3000 ms. */
  killGraceMs?: number | undefined;
  /**
   * When the consumer stops iterating early (e.g. after the agent's final result), how long to
   * let the process exit on its own before stopping it. Default 2000 ms.
   */
  exitGraceMs?: number | undefined;
  /**
   * After the main process exited, how long to keep reading stdout before giving up on EOF
   * (a leftover grandchild can hold the pipe open). Default 500 ms.
   */
  drainMs?: number | undefined;
  /** Keep at most this many bytes of stderr for error reporting. */
  maxStderrBytes?: number | undefined;
}

const POSIX = process.platform !== "win32";

/**
 * Spawn a process and yield its stdout line by line, then a final `exit` event.
 *
 * Lifecycle guarantees (the dispatcher relies on them to keep one task per session):
 * - Nothing is spawned if `signal` is already aborted.
 * - On POSIX the child gets its own process group, and stopping signals the whole group
 *   (SIGTERM, then SIGKILL after `killGraceMs`), so tool subprocesses (grandchildren) die too.
 * - Aborting the signal stops the tree and ends the iteration without an `exit` event.
 * - If the consumer stops early, the process gets `exitGraceMs` to exit on its own, then the tree
 *   is stopped.
 * - The generator only completes (including via `return()`/`break`) once the main process has
 *   exited and no member of its process group is left, or after SIGKILL was sent to it.
 */
export async function* streamProcessLines(
  opts: StreamProcessOptions,
): AsyncGenerator<ProcessEvent> {
  if (opts.signal.aborted) return;

  const killGraceMs = opts.killGraceMs ?? 3_000;
  const child = spawn(opts.cmd, opts.args, {
    cwd: opts.cwd,
    env: opts.env ?? process.env,
    stdio: ["pipe", "pipe", "pipe"],
    detached: POSIX,
  });

  const queue: string[] = [];
  let wake: (() => void) | null = null;
  const notify = () => {
    const w = wake;
    wake = null;
    w?.();
  };

  let stderr = "";
  const maxErr = opts.maxStderrBytes ?? 16_384;
  child.stderr.on("data", (d: Buffer) => {
    if (stderr.length < maxErr) stderr += d.toString("utf8").slice(0, maxErr - stderr.length);
  });

  let stdoutEnded = false;
  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
  rl.on("line", (line) => {
    if (line.trim() === "") return;
    queue.push(line);
    notify();
  });
  rl.on("close", () => {
    stdoutEnded = true;
    notify();
  });

  let exitInfo: { code: number | null; signal: NodeJS.Signals | null } | null = null;
  let spawnError: Error | null = null;
  const exited = new Promise<void>((resolve) => {
    child.once("exit", (code, signal) => {
      exitInfo = { code, signal };
      resolve();
      notify();
    });
    child.once("error", (err) => {
      spawnError = err;
      // A spawn failure (no pid) never emits 'exit'.
      if (child.pid === undefined) resolve();
      notify();
    });
  });

  const signalTree = (sig: NodeJS.Signals) => {
    if (child.pid === undefined) return;
    try {
      if (POSIX) process.kill(-child.pid, sig);
      else child.kill(sig);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ESRCH") throw err;
    }
  };
  const treeAlive = (): boolean => {
    if (child.pid === undefined) return false;
    if (!POSIX) return exitInfo === null;
    try {
      process.kill(-child.pid, 0);
      return true;
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === "EPERM";
    }
  };
  /** SIGTERM the tree, wait for it to disappear, SIGKILL whatever is left after the grace period. */
  const stopTree = async () => {
    if (!treeAlive()) return;
    signalTree("SIGTERM");
    const deadline = Date.now() + killGraceMs;
    while (Date.now() < deadline) {
      if (exitInfo !== null && !treeAlive()) return;
      await sleep(25);
    }
    signalTree("SIGKILL");
    await exited;
    // SIGKILL delivery is asynchronous: give the kernel a moment to actually tear the group down.
    const killDeadline = Date.now() + 1_000;
    while (treeAlive() && Date.now() < killDeadline) await sleep(10);
  };

  const onAbort = () => notify();
  opts.signal.addEventListener("abort", onAbort, { once: true });

  child.stdin.on("error", () => undefined); // EPIPE if the child exits early
  child.stdin.end(opts.stdin ?? "");

  let drainTimer: NodeJS.Timeout | undefined;
  try {
    for (;;) {
      if (opts.signal.aborted) return;
      const line = queue.shift();
      if (line !== undefined) {
        yield { kind: "line", line };
        continue;
      }
      if (spawnError) throw spawnError;
      if (exitInfo !== null && stdoutEnded) break;
      if (exitInfo !== null && !drainTimer) {
        // The process exited but something still holds stdout open: stop waiting after drainMs.
        drainTimer = setTimeout(() => {
          stdoutEnded = true;
          notify();
        }, opts.drainMs ?? 500);
      }
      await new Promise<void>((resolve) => (wake = resolve));
    }
    const info = exitInfo as { code: number | null; signal: NodeJS.Signals | null } | null;
    yield { kind: "exit", code: info?.code ?? null, signal: info?.signal ?? null, stderr };
  } finally {
    opts.signal.removeEventListener("abort", onAbort);
    if (drainTimer) clearTimeout(drainTimer);
    if (!opts.signal.aborted && exitInfo === null && !spawnError) {
      // Consumer stopped early (e.g. got the final result): give the process a chance to exit cleanly.
      await Promise.race([exited, sleep(opts.exitGraceMs ?? 2_000)]);
    }
    // Stop the main process if still running, and any leftover tool subprocesses.
    await stopTree();
    rl.close();
    child.stdout.destroy();
    child.stderr.destroy();
    child.stdin.destroy();
  }
}
