import { getEnv, hasGroqConfigured } from '../env.js';
import { neutralizePromptText, safeLog } from '../security.js';
import type { MessageRecord } from '../types.js';
import { agentDecisionOutputSchema, type AgentDecisionOutput } from './schemas.js';

export interface GroqCallResult {
  ok: boolean;
  output?: AgentDecisionOutput;
  provider: string;
  model: string | null;
  latencyMs: number;
  error?: string;
}

/**
 * Provider-independent Groq API client.
 * - Sends PII-masked conversation history only.
 * - Enforces strict JSON schema validation via Zod before accepting output.
 * - Gracefully returns { ok: false } when unconfigured, timed out, or malformed
 *   so the orchestrator can fall back cleanly to the deterministic engine.
 */
export async function callGroqDecision(params: {
  systemPrompt: string;
  history: MessageRecord[];
  latestCustomerMessage: string;
}): Promise<GroqCallResult> {
  const env = getEnv();
  const started = Date.now();

  if (!hasGroqConfigured()) {
    return {
      ok: false,
      provider: 'groq',
      model: env.GROQ_MODEL,
      latencyMs: 0,
      error: 'GROQ_API_KEY is not configured.',
    };
  }

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: params.systemPrompt },
  ];

  // Include last 8 masked messages for context
  for (const m of params.history.slice(-8)) {
    messages.push({
      role: m.sender === 'CUSTOMER' ? 'user' : 'assistant',
      content: neutralizePromptText(m.maskedText || m.text),
    });
  }

  messages.push({
    role: 'user',
    content: neutralizePromptText(params.latestCustomerMessage),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.GROQ_TIMEOUT_MS);

  const FALLBACK_MODELS = ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b'];
  const candidateModels = [env.GROQ_MODEL, ...FALLBACK_MODELS.filter((m) => m !== env.GROQ_MODEL)];
  let lastError = 'Unknown Groq error';
  let activeModel = env.GROQ_MODEL;

  try {
    const endpoint = `${env.GROQ_BASE_URL.replace(/\/+$/, '')}/chat/completions`;
    let res: Response | null = null;

    for (const modelName of candidateModels) {
      activeModel = modelName;
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.GROQ_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: modelName,
          temperature: 0.1,
          max_tokens: 1200,
          response_format: { type: 'json_object' },
          messages,
        }),
        signal: controller.signal,
      });

      if (res.ok) break;

      // Retry next verified model only if the requested model is unavailable / decommissioned
      if (res.status === 404 || res.status === 400) {
        const errBody = await res.text();
        lastError = `Groq ${modelName} HTTP ${res.status}: ${errBody.slice(0, 140)}`;
        safeLog('warn', 'groq_model_unavailable_retrying', { model: modelName, status: res.status });
        continue;
      }

      lastError = `Groq returned HTTP ${res.status}`;
      break;
    }

    const latencyMs = Date.now() - started;

    if (!res || !res.ok) {
      safeLog('warn', 'groq_http_error', { status: res?.status ?? 0, model: activeModel });
      return {
        ok: false,
        provider: 'groq',
        model: activeModel,
        latencyMs,
        error: lastError,
      };
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    let rawContent = json.choices?.[0]?.message?.content?.trim();
    if (!rawContent) {
      return {
        ok: false,
        provider: 'groq',
        model: activeModel,
        latencyMs,
        error: 'Groq returned empty content.',
      };
    }

    // Strip accidental markdown code fences if emitted by reasoning models
    if (rawContent.startsWith('```')) {
      rawContent = rawContent.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    }

    const parsedJson = JSON.parse(rawContent) as unknown;
    const validated = agentDecisionOutputSchema.safeParse(parsedJson);
    if (!validated.success) {
      safeLog('warn', 'groq_schema_validation_failed', {
        model: activeModel,
        issues: validated.error.issues.slice(0, 5),
      });
      return {
        ok: false,
        provider: 'groq',
        model: activeModel,
        latencyMs,
        error: 'Groq JSON output failed schema validation.',
      };
    }

    return {
      ok: true,
      output: validated.data,
      provider: 'groq',
      model: activeModel,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const msg = err instanceof Error ? err.message : String(err);
    safeLog('warn', 'groq_call_failed', { error: msg });
    return {
      ok: false,
      provider: 'groq',
      model: env.GROQ_MODEL,
      latencyMs,
      error: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}
