import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface MirtConfig {
  /** Data directory (token, database). Default `~/.mirt`, override with MIRT_HOME. Never inside the repo. */
  home: string;
  dbPath: string;
  host: string;
  port: number;
  maxConcurrency: number;
  /** Browser origins allowed to call the API (CORS). Empty = no CORS headers, cross-origin browser calls refused. */
  allowedOrigins: string[];
  /** Extra Host header values accepted besides loopback names (DNS-rebinding guard). */
  allowedHosts: string[];
  enableMockAgent: boolean;
  claude: { binary: string | undefined; permissionMode: string | undefined };
}

const list = (v: string | undefined): string[] =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

function intEnv(v: string | undefined, fallback: number, name: string): number {
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0)
    throw new Error(`${name} must be a non-negative integer, got "${v}"`);
  return n;
}

/**
 * Configuration from environment variables (see `.env.example`). Nothing secret is read from
 * the repository; the API token lives in `$MIRT_HOME/token`.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): MirtConfig {
  const home = resolve(env.MIRT_HOME || join(homedir(), ".mirt"));
  return {
    home,
    dbPath: env.MIRT_DB ? resolve(env.MIRT_DB) : join(home, "mirt.db"),
    host: env.MIRT_HOST || "127.0.0.1",
    port: intEnv(env.MIRT_PORT, 4317, "MIRT_PORT"),
    maxConcurrency: Math.max(1, intEnv(env.MIRT_MAX_CONCURRENCY, 2, "MIRT_MAX_CONCURRENCY")),
    allowedOrigins: list(env.MIRT_ALLOWED_ORIGINS),
    allowedHosts: list(env.MIRT_ALLOWED_HOSTS),
    enableMockAgent: env.MIRT_DISABLE_MOCK_AGENT !== "1",
    claude: {
      binary: env.MIRT_CLAUDE_BIN || undefined,
      permissionMode: env.MIRT_CLAUDE_PERMISSION_MODE || undefined,
    },
  };
}

/**
 * Load the local API token, generating it on first run (32 random bytes, base64url) into
 * `<home>/token` with mode 0600. `MIRT_TOKEN` overrides the file (useful for tests/CI).
 */
export function ensureToken(
  home: string,
  env: NodeJS.ProcessEnv = process.env,
): { token: string; path: string | null } {
  // The data dir also holds the database: keep it private even when the token comes from the env.
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (env.MIRT_TOKEN) return { token: env.MIRT_TOKEN, path: null };
  const path = join(home, "token");
  if (existsSync(path)) {
    const token = readFileSync(path, "utf8").trim();
    if (token.length >= 32) return { token, path };
  }
  const token = randomBytes(32).toString("base64url");
  writeFileSync(path, `${token}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  return { token, path };
}
