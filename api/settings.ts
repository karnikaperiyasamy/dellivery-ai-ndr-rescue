import { getEnv, hasDatabaseConfigured, hasGroqConfigured, hasLiveTmsConfigured } from '../lib/env.js';
import { allowMethods, getQueryString, handleApiError, sendJson, type ApiRequest } from '../lib/http.js';
import { getStore } from '../lib/store/index.js';
import { LiveHttpTmsAdapter } from '../lib/tms/http-adapter.js';

type ServiceStatus = 'Connected' | 'Credentials Configured' | 'Connection Failed' | 'Unverified' | 'Not Configured';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    const env = getEnv();
    const store = getStore();
    const verify = getQueryString(req, 'verify') === 'true';

    // Database check
    const dbPing = await store.ping();
    const dbStatus: ServiceStatus = !hasDatabaseConfigured()
      ? 'Not Configured'
      : dbPing.ok
      ? 'Connected'
      : 'Connection Failed';

    // AI (Groq) check — real lightweight probe when verify=true
    let aiStatus: ServiceStatus = hasGroqConfigured() ? 'Credentials Configured' : 'Not Configured';
    let aiDetail = hasGroqConfigured()
      ? 'AI provider credentials are configured. Click "Verify Connections" to test live access.'
      : 'Using deterministic fallback engine because AI credentials are not configured.';

    if (verify && hasGroqConfigured()) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const gRes = await fetch(`${env.GROQ_BASE_URL.replace(/\/+$/, '')}/models`, {
          headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` },
          signal: controller.signal,
        });
        if (gRes.ok) {
          aiStatus = 'Connected';
          aiDetail = 'Verified live connection to Groq AI service.';
        } else {
          aiStatus = 'Connection Failed';
          aiDetail = `AI provider rejected verification request (HTTP ${gRes.status}).`;
        }
      } catch {
        aiStatus = 'Connection Failed';
        aiDetail = 'Could not reach AI provider during live verification.';
      } finally {
        clearTimeout(timer);
      }
    }

    // TMS check — real authenticated Bearer probe when verify=true
    let tmsStatus: ServiceStatus = hasLiveTmsConfigured() ? 'Credentials Configured' : 'Not Configured';
    let tmsDetail = hasLiveTmsConfigured()
      ? 'Delivery TMS credentials are configured. Click "Verify Connections" to verify live access.'
      : 'Delivery TMS API credentials are not configured.';
    let tmsLatencyMs: number | null = null;

    if (verify && hasLiveTmsConfigured()) {
      const adapter = new LiveHttpTmsAdapter();
      const t0 = Date.now();
      try {
        const page = await adapter.listNdrShipments({ status: 'open', page: 1, pageSize: 1 });
        tmsLatencyMs = Date.now() - t0;
        tmsStatus = 'Connected';
        tmsDetail = `Authenticated successfully with Dellivery TMS (${page.items.length > 0 ? 'NDR feed active' : 'no open NDRs'}).`;
      } catch (err) {
        tmsLatencyMs = Date.now() - t0;
        tmsStatus = 'Connection Failed';
        const msg = err instanceof Error ? err.message : 'Verification failed';
        tmsDetail = msg.includes('TMS_AUTH_ERROR')
          ? 'TMS rejected the API key. Please verify credentials.'
          : msg.includes('TMS_RATE_LIMITED')
          ? 'TMS rate limit reached temporarily. Retry in a few seconds.'
          : 'Could not reach Delivery TMS during live verification.';
      }
    }

    sendJson(res, 200, {
      verifiedAt: verify ? new Date().toISOString() : null,
      database: {
        label: hasDatabaseConfigured() ? 'PostgreSQL Cloud Database' : 'Local Preview Storage',
        status: dbStatus,
        ok: dbPing.ok,
        latencyMs: dbPing.latencyMs,
        message: dbPing.ok ? 'Database connection is healthy.' : 'Database is currently unavailable.',
      },
      ai: {
        label: 'Groq AI Agent',
        status: aiStatus,
        modelDisplay: env.GROQ_MODEL,
        fallbackAvailable: true,
        message: aiDetail,
      },
      tms: {
        label: 'Dellivery TMS',
        status: tmsStatus,
        host: (() => {
          try {
            return new URL(env.TMS_BASE_URL).hostname;
          } catch {
            return 'unconfigured';
          }
        })(),
        tenantDisplay: env.TMS_TENANT_ID || 'Default Tenant',
        latencyMs: tmsLatencyMs,
        rateLimitPerMin: env.TMS_RATE_LIMIT_PER_MIN,
        message: tmsDetail,
      },
      serviceability: {
        label: 'PIN Code Serviceability',
        status: hasLiveTmsConfigured() ? (tmsStatus === 'Connected' ? 'Connected' : 'Credentials Configured') : 'Unverified',
        message: hasLiveTmsConfigured()
          ? 'Uses Dellivery TMS serviceability verification before address updates.'
          : 'Format validated locally; live serviceability requires TMS connection.',
      },
      security: {
        piiMasking: true,
        promptInjectionProtection: true,
        stopOptOutEnforcement: true,
        accessControl: env.OPS_AUTH_REQUIRED ? 'Role-Based Auth Enforced' : 'Workspace Preview Mode',
        accessControlEnforced: env.OPS_AUTH_REQUIRED,
        reminderSchedulerConfigured: Boolean(env.CRON_SECRET),
        evaluationEndpointsActive: env.ENABLE_EVAL_ENDPOINTS,
      },
      diagnostics: {
        runtimeMode: env.NODE_ENV,
        retryLimit: env.TMS_MAX_RETRIES,
        timeoutMs: env.TMS_TIMEOUT_MS,
        aiTimeoutMs: env.GROQ_TIMEOUT_MS,
      },
    });
  } catch (err) {
    handleApiError(res, err, '/api/settings');
  }
}
