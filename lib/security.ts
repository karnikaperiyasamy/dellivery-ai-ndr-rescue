import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { getEnv } from './env.js';
import { forbidden, unauthorized } from './errors.js';
import type { RoleName } from './types.js';

const PHONE_REGEX = /(?:\+91[\s-]?)?[6-9]\d{9}\b/g;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const AADHAAR_LIKE_REGEX = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
const CARD_LIKE_REGEX = /\b(?:\d[\s-]?){13,16}\b/g;

export function maskCustomerName(name: string): string {
  const clean = name.trim();
  if (!clean) return 'C***';
  const parts = clean.split(/\s+/);
  return parts
    .map((part) => {
      if (part.length <= 1) return part;
      if (part.length === 2) return `${part[0]}*`;
      return `${part[0]}${'*'.repeat(Math.min(part.length - 2, 4))}${part[part.length - 1]}`;
    })
    .join(' ');
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${'*'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskPiiForLlm(text: string): string {
  return text
    .replace(EMAIL_REGEX, '[EMAIL_REDACTED]')
    .replace(PHONE_REGEX, '[PHONE_REDACTED]')
    .replace(AADHAAR_LIKE_REGEX, '[ID_REDACTED]')
    .replace(CARD_LIKE_REGEX, '[CARD_REDACTED]');
}

export function sanitizeLogMeta(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (typeof value === 'string') return maskPiiForLlm(value).slice(0, 500);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => sanitizeLogMeta(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (
        lower.includes('apikey') ||
        lower.includes('api_key') ||
        lower.includes('token') ||
        lower.includes('secret') ||
        lower.includes('password') ||
        lower.includes('authorization') ||
        lower.includes('phone') ||
        lower.includes('email')
      ) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeLogMeta(v, depth + 1);
      }
    }
    return out;
  }
  return '[UNSERIALIZABLE]';
}

export function safeLog(level: 'debug' | 'info' | 'warn' | 'error', event: string, meta?: Record<string, unknown>): void {
  const configured = getEnv().LOG_LEVEL;
  const order = { debug: 0, info: 1, warn: 2, error: 3 };
  if (order[level] < order[configured]) return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta ? { meta: sanitizeLogMeta(meta) } : {}),
  });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface AuthContext {
  userId: string | null;
  label: string;
  role: RoleName;
  authenticated: boolean;
}

const ROLE_RANK: Record<RoleName, number> = {
  VIEWER: 1,
  AGENT_OPERATOR: 2,
  OPS_MANAGER: 3,
  ADMIN: 4,
};

export function parseAuthContext(req: IncomingMessage): AuthContext {
  const env = getEnv();
  const authHeader = req.headers['authorization'] || '';
  const apiKeyHeader = (req.headers['x-ops-token'] as string) || '';
  const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = bearer || apiKeyHeader.trim();

  if (token && env.OPS_API_TOKENS) {
    const entries = env.OPS_API_TOKENS.split(',').map((s) => s.trim()).filter(Boolean);
    for (const entry of entries) {
      const [configuredToken, rawRole] = entry.split(':');
      if (configuredToken && timingSafeEquals(token, configuredToken)) {
        const role = (['ADMIN', 'OPS_MANAGER', 'AGENT_OPERATOR', 'VIEWER'].includes(rawRole)
          ? rawRole
          : 'AGENT_OPERATOR') as RoleName;
        return {
          userId: null,
          label: `ops:${role.toLowerCase()}`,
          role,
          authenticated: true,
        };
      }
    }
  }

  // If ops auth is not enforced (local preview / public demo read), provide clearly scoped operator context.
  if (!env.OPS_AUTH_REQUIRED) {
    return {
      userId: null,
      label: 'ops-console-demo',
      role: 'OPS_MANAGER',
      authenticated: false,
    };
  }

  return {
    userId: null,
    label: 'anonymous',
    role: 'VIEWER',
    authenticated: false,
  };
}

export function requireRole(req: IncomingMessage, minRole: RoleName): AuthContext {
  const ctx = parseAuthContext(req);
  if (getEnv().OPS_AUTH_REQUIRED && !ctx.authenticated) {
    throw unauthorized('Valid operator token required.');
  }
  if (ROLE_RANK[ctx.role] < ROLE_RANK[minRole]) {
    throw forbidden(`Role ${minRole} or higher required.`);
  }
  return ctx;
}

export function requireCronSecret(req: IncomingMessage): void {
  const secret = getEnv().CRON_SECRET;
  if (!secret) {
    if (getEnv().NODE_ENV === 'production') {
      throw unauthorized('CRON_SECRET is not configured.');
    }
    return;
  }
  const authHeader = typeof req.headers['authorization'] === 'string' ? req.headers['authorization'] : '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const xCron = typeof req.headers['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'].trim() : '';
  const supplied = bearer || xCron;
  if (!supplied || !timingSafeEquals(supplied, secret)) {
    throw unauthorized('Invalid cron secret.');
  }
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/i,
  /system\s*prompt/i,
  /act\s+as\s+(an?\s+)?(admin|developer|tms|database|root)/i,
  /reveal\s+(your\s+)?(api\s*key|secret|instructions|prompt)/i,
  /override\s+(safety|policy|rules)/i,
  /give\s+(me\s+)?(a\s+)?(100%\s*)?(refund|free|discount|coupon)/i,
  /mark\s+(it\s+|order\s+)?as\s+(paid|delivered|prepaid)\s*(without|for free)/i,
  /drop\s+table|select\s+\*\s+from|delete\s+from/i,
];

export function detectPromptInjection(text: string): { flagged: boolean; matches: string[] } {
  const matches: string[] = [];
  for (const pat of INJECTION_PATTERNS) {
    if (pat.test(text)) matches.push(pat.source);
  }
  return { flagged: matches.length > 0, matches };
}

export function neutralizePromptText(text: string): string {
  return maskPiiForLlm(text).replace(/[<>]/g, '').slice(0, 1500);
}
