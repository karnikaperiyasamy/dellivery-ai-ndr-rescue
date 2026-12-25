import { getEnv, hasGroqConfigured } from '../lib/env.js';
import { allowMethods, handleApiError, sendJson, type ApiRequest } from '../lib/http.js';
import { getStore } from '../lib/store/index.js';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    const store = getStore();
    const [decisions, reminders] = await Promise.all([
      store.listDecisions(undefined, 100),
      store.listReminders(),
    ]);
    const fallbackCount = decisions.filter((d) => d.usedFallback).length;
    const avgLatencyMs =
      decisions.length > 0 ? Math.round(decisions.reduce((a, d) => a + d.latencyMs, 0) / decisions.length) : 0;
    const validationBlocked = decisions.filter((d) => !d.validationPassed).length;
    const env = getEnv();

    sendJson(res, 200, {
      provider: {
        active: hasGroqConfigured() ? 'groq' : 'deterministic-fallback',
        groqConfigured: hasGroqConfigured(),
        model: env.GROQ_MODEL,
      },
      summary: {
        totalDecisions: decisions.length,
        fallbackDecisions: fallbackCount,
        fallbackRate: decisions.length > 0 ? Number(((fallbackCount / decisions.length) * 100).toFixed(1)) : 0,
        avgLatencyMs,
        guardrailBlocks: validationBlocked,
        scheduledReminders: reminders.filter((r) => r.status === 'SCHEDULED').length,
        cancelledOptOutReminders: reminders.filter((r) => r.status === 'CANCELLED_OPT_OUT').length,
      },
      recentDecisions: decisions.slice(0, 40),
      reminders: reminders.slice(0, 30),
    });
  } catch (err) {
    handleApiError(res, err, '/api/agent-monitor');
  }
}
