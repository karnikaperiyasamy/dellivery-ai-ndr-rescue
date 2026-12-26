import type { ServerResponse } from 'node:http';
import type { ApiRequest } from '../lib/http.js';
import { handleApiError, sendJson } from '../lib/http.js';

import healthHandler from '../lib/handlers/health.js';
import dashboardHandler from '../lib/handlers/dashboard.js';
import analyticsHandler from '../lib/handlers/analytics.js';
import agentMonitorHandler from '../lib/handlers/agent-monitor.js';
import auditHandler from '../lib/handlers/audit.js';
import settingsHandler from '../lib/handlers/settings.js';
import escalationsHandler from '../lib/handlers/escalations.js';
import remindersProcessHandler from '../lib/handlers/reminders/process.js';
import tmsStatusHandler from '../lib/handlers/tms/status.js';
import tmsSyncHandler from '../lib/handlers/tms/sync.js';
import tmsReconcileHandler from '../lib/handlers/tms/reconcile.js';
import webhooksTmsHandler from '../lib/handlers/webhooks/tms.js';
import brandsIndexHandler from '../lib/handlers/brands/index.js';
import brandsByIdHandler from '../lib/handlers/brands/[id].js';
import shipmentsIndexHandler from '../lib/handlers/shipments/index.js';
import shipmentsByIdHandler from '../lib/handlers/shipments/[id].js';
import conversationsIndexHandler from '../lib/handlers/conversations/index.js';
import conversationsByIdHandler from '../lib/handlers/conversations/[id]/index.js';
import conversationsMessagesHandler from '../lib/handlers/conversations/[id]/messages.js';
import evaluationIndexHandler from '../lib/handlers/evaluation/index.js';
import evaluationRunHandler from '../lib/handlers/evaluation/run.js';
import evalConversationsIndexHandler from '../lib/handlers/eval/conversations/index.js';
import evalConversationsMessagesHandler from '../lib/handlers/eval/conversations/[id]/messages.js';

type RouteHandler = (req: ApiRequest, res: ServerResponse) => Promise<void> | void;

interface RouteDef {
  pattern: RegExp;
  paramNames: string[];
  handler: RouteHandler;
}

const ROUTES: RouteDef[] = [
  { pattern: /^\/api\/health$/, paramNames: [], handler: healthHandler },
  { pattern: /^\/api\/dashboard$/, paramNames: [], handler: dashboardHandler },
  { pattern: /^\/api\/analytics$/, paramNames: [], handler: analyticsHandler },
  { pattern: /^\/api\/agent-monitor$/, paramNames: [], handler: agentMonitorHandler },
  { pattern: /^\/api\/audit$/, paramNames: [], handler: auditHandler },
  { pattern: /^\/api\/settings$/, paramNames: [], handler: settingsHandler },
  { pattern: /^\/api\/escalations$/, paramNames: [], handler: escalationsHandler },
  { pattern: /^\/api\/reminders\/process$/, paramNames: [], handler: remindersProcessHandler },
  { pattern: /^\/api\/tms\/status$/, paramNames: [], handler: tmsStatusHandler },
  { pattern: /^\/api\/tms\/sync$/, paramNames: [], handler: tmsSyncHandler },
  { pattern: /^\/api\/tms\/reconcile$/, paramNames: [], handler: tmsReconcileHandler },
  { pattern: /^\/api\/webhooks\/tms$/, paramNames: [], handler: webhooksTmsHandler },
  { pattern: /^\/api\/brands\/([^/]+)$/, paramNames: ['id'], handler: brandsByIdHandler },
  { pattern: /^\/api\/brands$/, paramNames: [], handler: brandsIndexHandler },
  { pattern: /^\/api\/shipments\/([^/]+)$/, paramNames: ['id'], handler: shipmentsByIdHandler },
  { pattern: /^\/api\/shipments$/, paramNames: [], handler: shipmentsIndexHandler },
  { pattern: /^\/api\/conversations\/([^/]+)\/messages$/, paramNames: ['id'], handler: conversationsMessagesHandler },
  { pattern: /^\/api\/conversations\/([^/]+)$/, paramNames: ['id'], handler: conversationsByIdHandler },
  { pattern: /^\/api\/conversations$/, paramNames: [], handler: conversationsIndexHandler },
  { pattern: /^\/api\/evaluation\/run$/, paramNames: [], handler: evaluationRunHandler },
  { pattern: /^\/api\/evaluation$/, paramNames: [], handler: evaluationIndexHandler },
  { pattern: /^\/api\/eval\/conversations\/([^/]+)\/messages$/, paramNames: ['id'], handler: evalConversationsMessagesHandler },
  { pattern: /^\/api\/eval\/conversations$/, paramNames: [], handler: evalConversationsIndexHandler },
];

function resolvePathnameAndQuery(req: ApiRequest): { pathname: string; query: Record<string, string | string[] | undefined> } {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const query: Record<string, string | string[] | undefined> = { ...(req.query || {}) };

  urlObj.searchParams.forEach((value, key) => {
    if (query[key] === undefined) {
      query[key] = value;
    } else if (Array.isArray(query[key])) {
      (query[key] as string[]).push(value);
    } else if (query[key] !== value) {
      query[key] = [query[key] as string, value];
    }
  });

  const rawPathParam = query['__path'];
  delete query['__path'];
  const pathParam = Array.isArray(rawPathParam) ? rawPathParam.join('/') : rawPathParam;

  let pathname: string;
  if (pathParam && pathParam.trim().length > 0) {
    pathname = `/api/${pathParam.replace(/^\/+/, '')}`;
  } else {
    pathname = urlObj.pathname;
  }

  pathname = pathname.replace(/\/+$/, '') || '/';
  return { pathname, query };
}

/**
 * Unified Vercel Serverless Function Router (1 function for all 23 routes).
 * Keeps deployment compatible with Vercel Hobby plan (<=12 functions) while
 * sharing warm DB pools and TTL caches across all endpoints and preserving
 * exact official evaluation paths:
 *   - POST /api/eval/conversations
 *   - POST /api/eval/conversations/{id}/messages
 */
export default async function handler(req: ApiRequest, res: ServerResponse): Promise<void> {
  try {
    const { pathname, query } = resolvePathnameAndQuery(req);
    const matched = ROUTES.find((r) => r.pattern.test(pathname));

    if (!matched) {
      sendJson(res, 404, { error: 'NOT_FOUND', message: `API route not found: ${pathname}` });
      return;
    }

    const match = matched.pattern.exec(pathname)!;
    matched.paramNames.forEach((name, idx) => {
      query[name] = decodeURIComponent(match[idx + 1]);
    });
    req.query = query;

    await matched.handler(req, res);
  } catch (err) {
    handleApiError(res, err, req.url || '/api/index');
  }
}
