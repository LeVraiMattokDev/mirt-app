import type { IncomingMessage, ServerResponse } from 'node:http';
import type { MirtCore } from '../app.js';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export interface RequestContext {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
  /** Parsed JSON body (undefined when empty). */
  body: unknown;
  core: MirtCore;
}

/** A handler returns a JSON-serializable value (200), a `{ status, body }` reply, or `undefined` if it wrote the response itself. */
export type Handler = (ctx: RequestContext) => unknown;

export interface Route {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  handler: Handler;
  /** Accept the token from `?token=` (SSE only; EventSource cannot set headers). */
  allowQueryToken?: boolean;
}

export class Reply {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {}
}
