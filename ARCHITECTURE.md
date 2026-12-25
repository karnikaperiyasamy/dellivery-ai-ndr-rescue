# Architecture — Dellivery AI NDR Rescue Platform

## System Overview

Dellivery AI is designed as a single Vercel project combining a React/Vite operations console, Vercel serverless API functions (`api/`), a provider-independent AI orchestrator (`lib/ai/`), an isolated TMS integration adapter (`lib/tms/`), and Neon PostgreSQL via Prisma ORM (`prisma/`).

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
    GROQ["Groq API (Configurable Model)"]
    LIVE["Dellivery TMS HTTP API (Pending Reachability)"]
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
