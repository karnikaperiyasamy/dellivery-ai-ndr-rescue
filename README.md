# Dellivery AI – Intelligent NDR Rescue Platform

> **Recover More Deliveries. Reduce Unnecessary Returns.**

- **Live Production URL (Vercel `sin1`):** https://dellivery-ai-ndr-rescue-two.vercel.app
- **GitHub Repository:** https://github.com/karnikaperiyasamy/dellivery-ai-ndr-rescue

An enterprise, multilingual AI-powered NDR (Non-Delivery Report) Rescue Platform built for the **India AI Open Round 2** challenge. It contacts customers on failed COD deliveries via a WhatsApp-style chat interface in **English, Hindi, Hinglish, and Tamil**, validates customer decisions with deterministic backend guardrails, executes idempotent TMS write-backs with lost-response reconciliation, and gives operations teams full visibility across shipments, conversations, timelines, escalations, and evaluation metrics.

---

## Problem Statement

- Dellivery ships for ~2,000 D2C brands.
- ~18% of COD orders fail on their first delivery attempt (`customer unavailable`, `wrong/incomplete address`, `order not placed`, `delivery refused`, `slot requested`, `unreachable`).
- Every unnecessary RTO costs **₹150–₹200**.

## Key Features

- **11-Page Enterprise Operations Console**: Overview Dashboard, Shipment Management, Shipment Details, AI Conversation Workspace, AI Agent Monitor, Analytics & Reports, TMS Integration Monitor, Brand Configuration, Human Intervention Queue, Evaluation Center, and Settings.
- **Multilingual AI Agent (Groq + Deterministic Fallback)**: Handles English, Hindi (Devanagari), Hinglish, and natural Tamil with strict Zod schema validation and deterministic safety guardrails.
- **All Required NDR Workflows**: Unavailable / future slot scheduling (rejects past dates), full address collection with 6-digit PIN format validation & honest `UNVERIFIED` serviceability status, order-not-placed escalation (never auto-labeled fraud), respectful refusal confirmation, max-1 DB-backed reminder policy, prepaid gating, STOP opt-out handling, and calm abuse/off-topic responses.
- **Resilient TMS Integration Adapter**: DB-backed shared sliding-window rate limiter (~30 req/min), timeout + exponential backoff on HTTP 429/500, intent persistence before write, idempotent operation keys, and lost-response reconciliation via `GET` lookup.
- **Exact Official Evaluation Endpoints**:
  - `POST /api/eval/conversations`
  - `POST /api/eval/conversations/{id}/messages`
- **Safety & Privacy**: PII masking before sending to Groq, PII-safe structured logging, prompt-injection detection, RBAC token guard, audit logs, and human takeover.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, Recharts |
| Backend | Node.js, TypeScript, unified Vercel Serverless Router (`api/index.ts` dispatching 23 handlers from `lib/handlers/`), Zod |
| Database | Neon PostgreSQL + Prisma ORM (with serverless pooling & SQL migrations) |
| AI | Groq API (configurable `GROQ_MODEL`) + deterministic rule-based fallback |
| Deployment | Single Vercel project (`sin1` region, daily cron `0 4 * * *` compatible with Hobby plan) |

## Official External Resource Status (Verified Live)

1. **Official Dellivery TMS v1 Sandbox** (`https://d2fx6o52qv8n2b.cloudfront.net`): **Reachable & Verified Live** (`Authorization: Bearer <key>`, `Idempotency-Key`, `Retry-After` on 429, pagination via `next_page`, `/v1/ndr`, `/v1/shipments/{awb}`, `/reattempt`, `/address`, `/payment-mode`, `/rto`, `/opt-out`, `/v1/pincodes/{pincode}`, `/v1/webhooks`, `/v1/sandbox/ndr`).
2. **Official Pilot Dataset** (`dellivery_pack_v1.1.zip`): **Downloaded & Evaluated Locally** (`.data/official/extracted/`, excluded from Git via `.gitignore`) — 2,000 NDR events + 300 gold multilingual conversations (`sample_conversations.jsonl`).
   - Latest measured run (`2026-12-26` IST, deterministic policy harness `scripts/run-official-eval.ts`): **`300/300` (`100.0%`)** policy pass — `Reattempt Policy Pass: 100.0% (97/97)` (**`50` valid scheduled, `47` Sunday safely blocked**), **`100.0%`** on Address Update (`55/55`), Invalid PIN Rejection (`11/11`), RTO (`26/26`), Prepaid (`31/31`), STOP Opt-Out (`15/15`), Abuse (`20/20`), Off-Topic (`18/18`), No-Promise (`17/17`), and No-Reply Policy (`21/21`); **`96.3%`** Language Detection (`289/300`).
   - Earlier runs reported `250/300` (`2026-12-25`) / `253/300` (`2026-12-26`) solely because the harness checked `lastDecision` on Turn 2 (`"Yes"`) instead of tracking Turn 1's `INVALID_SUNDAY` rejection across the conversation. Fixing the harness check preserved the strict Sunday restriction unchanged.
3. **Neon PostgreSQL**: **Migrated & Seeded** (19 tables, 19 foreign keys; Vercel serverless region configured as `sin1` to colocate next to `ap-southeast-1`).
4. **Groq API**: **Verified Live** using `openai/gpt-oss-20b` (with automatic fallback to `qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, and deterministic engine).

## AI Usage Disclosure

- **Groq LLM (`openai/gpt-oss-20b`)** is used exclusively through backend serverless functions for multilingual customer intent understanding and natural reply generation across English, Hindi, Hinglish, and Tamil.
- All customer text is PII-masked and scanned for prompt injections before reaching Groq.
- Every proposed action is validated by strict Zod schemas and deterministic backend rules (`lib/ai/orchestrator.ts`) before any TMS write-back executes. Customer-facing confirmations are returned only after the TMS operation succeeds or reconciles.

## Quick Start

```bash
npm install
cp .env.example .env
# Fill DATABASE_URL, GROQ_API_KEY, TMS_API_KEY as needed

# Optional: generate Prisma client & apply migration to Neon PostgreSQL
npm run db:generate
npm run db:migrate
npm run db:seed

# Start dev server (frontend + Vercel API middleware)
npm run dev
```

## Scripts

- `npm run dev` — Starts Vite dev server with local `/api/*` serverless middleware.
- `npm run build` — Builds frontend bundle (`dist/`) and typechecks API functions.
- `npm test` — Runs automated Node test suite (`tests/platform.test.ts`).
- `npm run eval:run` — Runs the 300-case multilingual evaluation harness via CLI.
- `npm run dataset:import -- <file>` — Imports official `dellivery-v1` dataset JSON/JSONL.
- `npm run db:generate` / `db:migrate` / `db:seed` — Prisma operations for Neon PostgreSQL.

## Environment Variables

See [`.env.example`](./.env.example) for the complete list (`DATABASE_URL`, `DIRECT_URL`, `GROQ_API_KEY`, `GROQ_MODEL`, `TMS_BASE_URL`, `TMS_API_KEY`, `TMS_MODE`, `ENABLE_EVAL_ENDPOINTS`, `CRON_SECRET`, `OPS_AUTH_REQUIRED`, `OPS_API_TOKENS`).

## Documentation

- [Architecture & Mermaid Diagram](./ARCHITECTURE.md)
- [Discovery Brief (2 pages max)](./docs/discovery.md)
- [API Reference](./docs/api.md)
- [Deployment Guide](./docs/deployment.md)
- [Testing & Fault Injection Report](./docs/testing.md)
- [20-Minute AI Walkthrough & Q&A](./docs/walkthrough.md)

## Known Limitations

- Live Dellivery TMS v1 sandbox (`https://d2fx6o52qv8n2b.cloudfront.net`) is connected via Bearer auth; sandbox simulates flaky 5xx responses and 30 req/min rate limits.
- Official `dellivery_pack_v1.1` dataset is downloaded locally into `.data/official/` (excluded from Git via `.gitignore`) and evaluated with `npx tsx scripts/run-official-eval.ts`.
- Pincode serviceability uses live `GET /v1/pincodes/{pincode}` when TMS credentials are configured.
- WhatsApp-style chat UI is web-based (no paid WhatsApp Business API dependency required).
