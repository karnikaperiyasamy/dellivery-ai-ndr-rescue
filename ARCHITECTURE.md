# Architecture — Dellivery AI NDR Rescue Platform

## System Overview

Dellivery AI is designed as a single Vercel project (`sin1` region) combining a React/Vite operations console, a unified Vercel serverless router (`api/index.ts` dispatching all 23 route handlers from `lib/handlers/` — Hobby-plan compatible at 1 serverless function with shared warm DB pools and TTL caches), a provider-independent AI orchestrator (`lib/ai/`), an isolated TMS integration adapter (`lib/tms/`), and Neon PostgreSQL via Prisma ORM (`prisma/`).

```mermaid
flowchart LR
  subgraph Client["Frontend (React + Vite + Tailwind)"]
    UI["11-Page Ops Console & WhatsApp-Style Chat"]
  end

  subgraph Edge["Vercel Serverless Functions (api/)"]
    API["REST API Routes (/api/*)"]
    EVAL["Official Eval Endpoints (/api/eval/conversations/*)"]
    CRON["Reminder Runner (/api/reminders/process)"]
  end

  subgraph Core["Domain Core (lib/)"]
    SEC["PII Masking, Prompt Guard & RBAC"]
    ORCH["17-Step NDR Agent Orchestrator"]
    DET["Deterministic Safety & Fallback Engine"]
    TMS["TMS Service (Rate Limiter, Retry, Reconcile)"]
    SVC["PIN Validator & Serviceability Adapter"]
  end

  subgraph External["External Services"]
    GROQ["Groq API (openai/gpt-oss-20b)"]
    LIVE["Official Dellivery TMS v1 API (CloudFront)"]
    DB[("Neon PostgreSQL (Prisma Pooling)")]
  end

  UI -->|Relative /api/*| API
  API --> SEC --> ORCH
  EVAL --> SEC --> ORCH
  CRON --> DB
  ORCH --> GROQ
  ORCH --> DET
  ORCH --> SVC
  ORCH --> TMS
  TMS -->|Shared Bucket + Intent Log| DB
  TMS --> LIVE
  API --> DB
  ORCH --> DB
```

## Key Architectural Decisions

1. **No Permanent Express Server**: Every route is a stateless Vercel serverless handler (`api/**/*.ts`) compatible with cold starts, scaling, and Vercel Cron. Local `npm run dev` mounts the exact same handlers inside a lightweight Vite dev middleware.
2. **Defense-in-Depth Agent Pipeline**:
   - Customer text is scanned for prompt injections and PII-masked before reaching Groq.
   - Structured JSON output from Groq is validated strictly via Zod (`lib/ai/schemas.ts`).
   - Deterministic backend rules (`lib/ai/orchestrator.ts`) ALWAYS override AI output for STOP opt-outs, past-date rejection, PIN format validation, unverified promises, prepaid gating, and mandatory customer confirmation before TMS writes.
   - If Groq is unconfigured, times out, or fails validation, the system seamlessly falls back to `lib/ai/deterministic-engine.ts`.
3. **Database-Backed Resilience for Serverless**:
   - **Rate Limiting**: `TmsRateLimitBucket` table enforces the ~30 req/min TMS limit across concurrent serverless invocations.
   - **Reminders**: `ReminderJob` table stores scheduled single-reminder jobs executed by Vercel Cron (`/api/reminders/process`) — no fragile in-memory timers.
   - **Idempotency & Lost-Response Reconciliation**: Every TMS write creates a `TMSOperation` row with a stable `operationKey` before making the HTTP call. On timeout or HTTP 5xx, the service queries `GET` shipment state to confirm whether the action already applied before attempting a retry.
4. **Honest Data Source Separation**: Every shipment, conversation, and TMS operation carries a `DataSource` enum (`LIVE_TMS`, `DEMO_SANDBOX`, or `EVAL_API`).
5. **Local Preview Store**: When `DATABASE_URL` is absent (offline dev/tests), `lib/store/index.ts` selects `MemorySandboxStore` and openly labels the backend `LOCAL_SANDBOX_STORE`. Production deployments with `DATABASE_URL` strictly use `PrismaDataStore` against Neon PostgreSQL.
6. **Vercel Region & Serverless Pooling**: `vercel.json` targets **`sin1` (Singapore)** to sit adjacent to Neon `ap-southeast-1`, minimizing cold-start TCP latency and socket resets. `lib/store/prisma-store.ts` normalizes pooled URL parameters (`pgbouncer=true`, `sslmode=require`, `connection_limit`, timeouts) and wraps transient drops (`P1017` / `10054`) with idle-safe reconnects and `P2002` idempotent re-read recovery.
7. **Known Trade-Offs**:
   - Web-based WhatsApp-style chat eliminates paid WhatsApp Business API provisioning while demonstrating the full multi-turn agent workflow.
   - Deterministic backend guardrails override AI outputs for safety (STOP opt-out, IST Sun/+3d rescheduling rule, PIN format check, confirmation gate) — e.g., when `day after tomorrow` falls on Sunday, rescheduling is intentionally blocked (`250/300` on `2026-12-25` IST, `100%` on all other safety/action categories).
   - Shared DB rate limiting (`TmsRateLimitBucket`) adds one lightweight query per TMS call to guarantee the 30 req/min budget holds across concurrent serverless invocations.
