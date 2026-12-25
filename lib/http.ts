import type { IncomingMessage, ServerResponse } from 'node:http';
import { ZodError } from 'zod';
import { isAppError } from './errors.js';
import { safeLog } from './security.js';

export type ApiRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};

export function setCorsAndSecurityHeaders(res: ServerResponse): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
}

export function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  setCorsAndSecurityHeaders(res);
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

export function allowMethods(req: ApiRequest, res: ServerResponse, methods: string[]): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', methods.join(', '));
    res.end();
    return false;
  }
  if (!methods.includes(method)) {
    res.setHeader('Allow', methods.join(', '));
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: `Method ${method} not allowed.` });
    return false;
  }
  return true;
}

export async function readJsonBody<T = unknown>(req: ApiRequest): Promise<T> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      return JSON.parse(req.body || '{}') as T;
    }
    return req.body as T;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 1_000_000) {
      throw new Error('Request payload too large');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

export function getQueryString(req: ApiRequest, key: string): string | undefined {
  if (req.query && key in req.query) {
    const val = req.query[key];
    return Array.isArray(val) ? val[0] : val;
  }
  const url = req.url || '';
  const idx = url.indexOf('?');
  if (idx === -1) return undefined;
  const params = new URLSearchParams(url.slice(idx + 1));
  return params.get(key) ?? undefined;
}

export function handleApiError(res: ServerResponse, err: unknown, route: string): void {
  if (err instanceof ZodError) {
    sendJson(res, 400, {
      error: 'VALIDATION_ERROR',
      message: 'Request validation failed.',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }
  if (err instanceof SyntaxError) {
    sendJson(res, 400, {
      error: 'INVALID_JSON',
      message: 'Request body must be valid JSON.',
    });
    return;
  }
  if (isAppError(err)) {
    sendJson(res, err.statusCode, {
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  const errMsg = err instanceof Error ? err.message : String(err);
  const errCode = (err as { code?: string } | null)?.code;
  if (
    errCode === 'P1001' ||
    errCode === 'P1002' ||
    errCode === 'P1008' ||
    errCode === 'P1017' ||
    errCode === 'P2024' ||
    errCode === 'P2028' ||
    /10054|econnreset|etimedout|epipe|socket hang up|timed out fetching a new connection|can't reach database server|connection pool|server has closed the connection|forcibly closed|connection reset/i.test(errMsg)
  ) {
    safeLog('warn', 'api_database_unavailable', { route, code: errCode });
    sendJson(res, 503, {
      error: 'DATABASE_TEMPORARILY_UNAVAILABLE',
      message: 'Database is waking up or temporarily busy. Please retry in a moment.',
    });
    return;
  }

  safeLog('error', 'api_unhandled_error', {
    route,
    message: errMsg,
  });
  sendJson(res, 500, {
    error: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected error occurred.',
  });
}
