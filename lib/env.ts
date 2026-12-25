import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

let dotenvLoaded = false;

/**
 * Lightweight zero-dependency .env loader for local dev & CLI scripts.
 * On Vercel, environment variables are already injected into process.env
 * and no .env file exists, so this is a safe no-op in production.
 * Never overrides already-set process.env keys.
 */
function loadLocalDotEnvOnce(): void {
  if (dotenvLoaded) return;
  dotenvLoaded = true;
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!key || process.env[key] !== undefined) continue;
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch {
    // Ignore unreadable .env in restricted runtimes
  }
}

const envSchema = z.object({
  NODE_ENV: z.string().optional().default('development'),
  DATABASE_URL: z.string().optional().default(''),
  DIRECT_URL: z.string().optional().default(''),
  GROQ_API_KEY: z.string().optional().default(''),
  GROQ_MODEL: z.string().optional().default('openai/gpt-oss-20b'),
  GROQ_BASE_URL: z.string().optional().default('https://api.groq.com/openai/v1'),
  GROQ_TIMEOUT_MS: z.coerce.number().int().positive().optional().default(18000),
  TMS_BASE_URL: z.string().optional().default('https://d2fx6o52qv8n2b.cloudfront.net'),
  TMS_TENANT_ID: z.string().optional().default(''),
  TMS_API_KEY: z.string().optional().default(''),
  TMS_MODE: z.enum(['auto', 'live', 'sandbox']).optional().default('auto'),
  TMS_NDR_LIST_PATH: z.string().optional().default('/v1/ndr'),
  TMS_SHIPMENT_LOOKUP_PATH: z.string().optional().default('/v1/shipments/{awb}'),
  TMS_UPDATE_ACTION_PATH: z.string().optional().default('/v1/shipments/{awb}'),
  TMS_AUTH_HEADER: z.string().optional().default('Authorization'),
  TMS_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().optional().default(30),
  TMS_TIMEOUT_MS: z.coerce.number().int().positive().optional().default(8000),
  TMS_MAX_RETRIES: z.coerce.number().int().min(0).max(5).optional().default(3),
  SERVICEABILITY_API_URL: z.string().optional().default(''),
  SERVICEABILITY_API_KEY: z.string().optional().default(''),
  ENABLE_EVAL_ENDPOINTS: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v.toLowerCase() === 'true' || v === '1'),
  APP_BASE_URL: z.string().optional().default('http://localhost:5173'),
  CRON_SECRET: z.string().optional().default(''),
  OPS_AUTH_REQUIRED: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true' || v === '1'),
  OPS_API_TOKENS: z.string().optional().default(''),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).optional().default('info'),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  loadLocalDotEnvOnce();
  if (cachedEnv) return cachedEnv;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}

export function reloadLocalEnv(): void {
  dotenvLoaded = false;
  cachedEnv = null;
  loadLocalDotEnvOnce();
}

export function hasDatabaseConfigured(): boolean {
  const url = getEnv().DATABASE_URL;
  return Boolean(url && (url.startsWith('postgres://') || url.startsWith('postgresql://')));
}

export function hasGroqConfigured(): boolean {
  return Boolean(getEnv().GROQ_API_KEY && getEnv().GROQ_API_KEY.trim().length > 0);
}

export function hasLiveTmsConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.TMS_BASE_URL && env.TMS_API_KEY && env.TMS_MODE !== 'sandbox');
}
