import { timingSafeEqual, createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { ZodError } from "zod";
import type { MirtCore } from "../app.ts";
import { ConflictError, NotFoundError } from "../core/util.ts";
import { DispatchError } from "../dispatch/dispatcher.ts";
import { buildRoutes } from "./routes.ts";
import { HttpError, Reply, type Route } from "./types.ts";

interface CompiledRoute extends Route {
  regex: RegExp;
  keys: string[];
}

function compile(route: Route): CompiledRoute {
  const keys: string[] = [];
  const pattern = route.path.replace(/:([A-Za-z]+)/g, (_, k: string) => {
    keys.push(k);
    return "([^/]+)";
  });
  return { ...route, regex: new RegExp(`^${pattern}/?$`), keys };
}

export interface ApiServerOptions {
  token: string;
  allowedOrigins?: string[] | undefined;
  allowedHosts?: string[] | undefined;
  maxBodyBytes?: number | undefined;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** `host` or `host:port`, where host is a DNS name / IPv4 or a bracketed IPv6 literal. */
const HOST_HEADER = /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(?::(\d{1,5}))?$/;

/** Strictly parse a Host header; returns the lower-cased host name, or null if malformed. */
export function parseHostHeader(value: string): string | null {
  const m = HOST_HEADER.exec(value);
  if (!m) return null;
  if (m[2] !== undefined && Number(m[2]) > 65_535) return null;
  return m[1]!.toLowerCase();
}

/** Split an origin-form request target without URL resolution (which can reinterpret `//x`). */
function parseTarget(raw: string | undefined): { pathname: string; query: URLSearchParams } {
  if (!raw || !raw.startsWith("/"))
    throw new HttpError(400, "invalid_request", "invalid request target");
  const i = raw.indexOf("?");
  return {
    pathname: i === -1 ? raw : raw.slice(0, i),
    query: new URLSearchParams(i === -1 ? "" : raw.slice(i + 1)),
  };
}

function safeEqual(a: string, b: string): boolean {
  // Hash both sides so lengths match and the comparison is constant-time.
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, "payload_too_large", `body exceeds ${limit} bytes`);
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return undefined;
  const ctype = req.headers["content-type"] ?? "";
  if (!ctype.includes("application/json")) {
    throw new HttpError(415, "unsupported_media_type", "expected Content-Type: application/json");
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json", "request body is not valid JSON");
  }
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(payload);
}

function errorReply(err: unknown): { status: number; body: unknown } {
  if (err instanceof HttpError) {
    return {
      status: err.status,
      body: { error: { code: err.code, message: err.message, details: err.details } },
    };
  }
  if (err instanceof ZodError) {
    return {
      status: 400,
      body: {
        error: {
          code: "invalid_request",
          message: "request validation failed",
          details: err.issues,
        },
      },
    };
  }
  if (err instanceof URIError) {
    return {
      status: 400,
      body: { error: { code: "invalid_request", message: "malformed percent-encoding in path" } },
    };
  }
  if (err instanceof NotFoundError)
    return { status: 404, body: { error: { code: "not_found", message: err.message } } };
  if (err instanceof ConflictError)
    return { status: 409, body: { error: { code: "conflict", message: err.message } } };
  if (err instanceof DispatchError) {
    return { status: 400, body: { error: { code: "dispatch_error", message: err.message } } };
  }
  console.error("[mirtd] unhandled API error", err);
  return { status: 500, body: { error: { code: "internal", message: "internal server error" } } };
}

export function createApiServer(core: MirtCore, opts: ApiServerOptions): Server {
  const routes = buildRoutes().map(compile);
  const allowedOrigins = new Set(opts.allowedOrigins ?? []);
  const allowedHosts = new Set([
    ...LOOPBACK_HOSTS,
    ...(opts.allowedHosts ?? []).map((h) => h.toLowerCase()),
  ]);
  const maxBody = opts.maxBodyBytes ?? 1_048_576;

  return createServer((req, res) => {
    void (async () => {
      try {
        // DNS-rebinding guard: only accept requests addressed to a loopback (or explicitly allowed) host.
        const hostname = parseHostHeader(req.headers.host ?? "");
        if (!hostname || !allowedHosts.has(hostname)) {
          throw new HttpError(403, "forbidden_host", "Host header not allowed");
        }

        // CORS: refuse browser cross-origin calls unless the origin is allowlisted.
        const origin = req.headers.origin;
        if (origin) {
          if (!allowedOrigins.has(origin))
            throw new HttpError(403, "forbidden_origin", "Origin not allowed");
          res.setHeader("access-control-allow-origin", origin);
          res.setHeader("vary", "Origin");
          if (req.method === "OPTIONS") {
            res.writeHead(204, {
              "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
              "access-control-allow-headers": "authorization, content-type, last-event-id",
              "access-control-max-age": "600",
            });
            res.end();
            return;
          }
        }

        const { pathname, query } = parseTarget(req.url);
        if (req.method === "GET" && pathname === "/health") {
          sendJson(res, 200, { ok: true, name: "mirt", apiVersion: 1 });
          return;
        }

        // Authenticate before any decoding or route resolution. `?token=` is honoured only on
        // routes that opt in (the SSE stream); the regex test does not decode anything.
        const auth = req.headers.authorization;
        let presented = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : undefined;
        const queryTokenAllowed = routes.some(
          (r) => r.allowQueryToken && r.method === req.method && r.regex.test(pathname),
        );
        if (!presented && queryTokenAllowed) presented = query.get("token") ?? undefined;
        if (!presented || !safeEqual(presented, opts.token)) {
          res.setHeader("www-authenticate", 'Bearer realm="mirt"');
          throw new HttpError(401, "unauthorized", "missing or invalid bearer token");
        }

        let match: { route: CompiledRoute; params: Record<string, string> } | undefined;
        let pathMatched = false;
        for (const route of routes) {
          const m = route.regex.exec(pathname);
          if (!m) continue;
          pathMatched = true;
          if (route.method !== req.method) continue;
          const params: Record<string, string> = {};
          route.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1]!))); // URIError → 400
          match = { route, params };
          break;
        }
        if (!match) {
          throw pathMatched
            ? new HttpError(405, "method_not_allowed", `${req.method} not allowed on this path`)
            : new HttpError(404, "not_found", "no such route");
        }

        const body =
          req.method === "GET" || req.method === "DELETE"
            ? undefined
            : await readJson(req, maxBody);
        const out = await match.route.handler({
          req,
          res,
          params: match.params,
          query,
          body,
          core,
        });
        if (res.headersSent || res.writableEnded) return;
        if (out instanceof Reply) sendJson(res, out.status, out.body);
        else if (out === undefined) sendJson(res, 204, undefined);
        else sendJson(res, 200, out);
      } catch (err) {
        if (res.headersSent) {
          res.end();
          return;
        }
        const { status, body } = errorReply(err);
        sendJson(res, status, body);
      }
    })();
  });
}

export interface RunningServer {
  server: Server;
  url: string;
  port: number;
  close(): Promise<void>;
}

export async function listen(server: Server, host: string, port: number): Promise<RunningServer> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const addr = server.address() as AddressInfo;
  const urlHost = addr.family === "IPv6" ? `[${addr.address}]` : addr.address;
  return {
    server,
    port: addr.port,
    url: `http://${urlHost}:${addr.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
