import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';

/** Locate an executable on PATH (or verify an explicit path). Returns null when not found. */
export async function findExecutable(nameOrPath: string, envPath = process.env.PATH ?? ''): Promise<string | null> {
  const candidates: string[] = [];
  if (isAbsolute(nameOrPath) || nameOrPath.includes('/')) {
    candidates.push(nameOrPath);
  } else {
    const exts = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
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
export function captureOutput(cmd: string, args: string[], timeoutMs = 5_000): Promise<string | null> {
  return new Promise((resolve) => {
    let out = '';
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(cmd, args, { stdio: 'pipe', timeout: timeoutMs });
    } catch {
      resolve(null);
      return;
    }
    child.stdin.end();
    child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code === 0 ? out.trim() : null));
  });
}

export type ProcessEvent =
  | { kind: 'line'; line: string }
  | { kind: 'exit'; code: number | null; signal: NodeJS.Signals | null; stderr: string };

export interface StreamProcessOptions {
  cmd: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv | undefined;
  /** Written to stdin, then stdin is closed. */
  stdin?: string | undefined;
  signal: AbortSignal;
  /** Grace period between SIGTERM and SIGKILL on abort. */
  killGraceMs?: number | undefined;
  /** Keep at most this many bytes of stderr for error reporting. */
  maxStderrBytes?: number | undefined;
}

/**
 * Spawn a process and yield its stdout line by line, then a final `exit` event.
 * Aborting the signal sends SIGTERM, then SIGKILL after `killGraceMs`.
 */
export async function* streamProcessLines(opts: StreamProcessOptions): AsyncGenerator<ProcessEvent> {
  const child = spawn(opts.cmd, opts.args, {
    cwd: opts.cwd,
    env: opts.env ?? process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stderr = '';
  const maxErr = opts.maxStderrBytes ?? 16_384;
  child.stderr.on('data', (d: Buffer) => {
    if (stderr.length < maxErr) stderr += d.toString('utf8').slice(0, maxErr - stderr.length);
  });

  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  // Avoid an unhandled rejection if we never reach the await below.
  exited.catch(() => undefined);

  let killTimer: NodeJS.Timeout | undefined;
  const onAbort = () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    killTimer = setTimeout(() => child.kill('SIGKILL'), opts.killGraceMs ?? 3_000);
    killTimer.unref();
  };
  if (opts.signal.aborted) onAbort();
  else opts.signal.addEventListener('abort', onAbort, { once: true });

  child.stdin.on('error', () => undefined); // EPIPE if the child exits early
  child.stdin.end(opts.stdin ?? '');

  try {
    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    for await (const line of rl) {
      if (line.trim() === '') continue;
      yield { kind: 'line', line };
    }
    const { code, signal } = await exited;
    yield { kind: 'exit', code, signal, stderr };
  } finally {
    opts.signal.removeEventListener('abort', onAbort);
    if (killTimer) clearTimeout(killTimer);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  }
}
