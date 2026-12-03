import { statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { ensureToken, loadConfig } from "../src/config.ts";
import { tmpDir } from "./helpers.ts";

describe("config", () => {
  it("defaults to loopback with data outside the repo", () => {
    const c = loadConfig({ MIRT_HOME: "/data/mirt" });
    expect(c).toMatchObject({
      home: "/data/mirt",
      dbPath: "/data/mirt/mirt.db",
      host: "127.0.0.1",
      port: 4317,
      maxConcurrency: 2,
    });
    expect(c.enableMockAgent).toBe(true);
    expect(
      loadConfig({ MIRT_ALLOWED_ORIGINS: "http://localhost:5173, app://mirt", MIRT_PORT: "0" }),
    ).toMatchObject({
      allowedOrigins: ["http://localhost:5173", "app://mirt"],
      port: 0,
    });
    expect(() => loadConfig({ MIRT_PORT: "abc" })).toThrow(/MIRT_PORT/);
  });

  it("generates a private token on first run and reuses it", () => {
    const home = join(tmpDir(), "home");
    const first = ensureToken(home, {});
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.path).toBe(join(home, "token"));
    if (process.platform !== "win32") expect(statSync(first.path!).mode & 0o777).toBe(0o600);
    expect(ensureToken(home, {}).token).toBe(first.token);
    expect(ensureToken(home, { MIRT_TOKEN: "from-env" })).toEqual({
      token: "from-env",
      path: null,
    });
  });

  it("creates a private data dir even when the token comes from MIRT_TOKEN", () => {
    const home = join(tmpDir(), "fresh-home");
    ensureToken(home, { MIRT_TOKEN: "from-env" });
    if (process.platform !== "win32") expect(statSync(home).mode & 0o777).toBe(0o700);
  });
});
