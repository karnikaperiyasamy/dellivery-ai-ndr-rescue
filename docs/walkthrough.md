# 20-Minute AI Walkthrough & Judge Q&A

## End-to-End Demo Flow
`Failed COD shipment` → `NDR received` → `AI initiates outreach` → `Customer replies in Tamil / Hindi / Hinglish / English` → `Agent extracts & validates missing fields` → `Explicit confirmation` → `Idempotent TMS write-back + verification` → `Chronological timeline updates` → `Operations dashboard reflects rescue outcome`.

## Presentation Timing (20 Minutes)

| Time | Section | What to Show |
|---|---|---|
| **0–2 min** | Problem & Solution | ~18% COD first-attempt failures across ~2,000 D2C brands; ₹150–₹200 lost per RTO; multilingual AI recovery console. |
| **2–5 min** | Architecture & Dashboard | Overview Dashboard with clear metric definitions, denominators, and `DEMO` vs `LIVE TMS` separation. Show `ARCHITECTURE.md` Mermaid diagram. |
| **5–11 min** | Live AI Customer Conversation | Open **AI Conversations**, start a Tamil or Hinglish NDR chat, show missing-field clarification, invalid PIN/past-date rejection, STOP opt-out, and explicit YES confirmation. |
| **11–14 min** | TMS Write-Back & Timeline | Open **Shipment Details** and **TMS Integration Monitor** — show stable `operationKey`, idempotency, rate limiter, and lost-response reconciliation flow. |
| **14–17 min** | Safety, Evaluation & Analytics | Show **Evaluation Center** (300-case multilingual run with real scores), **Human Intervention Queue** (order-not-placed escalation), **Brand Configuration** (global safety override), and **Analytics**. |
| **17–20 min** | Technical Decisions & Q&A | Honest discussion of external blockers, Neon PostgreSQL serverless scaling, Groq fallback, and roadmap. |

## Anticipated Judge Questions & Crisp Answers

1. **Why this architecture (Vercel + Neon + Prisma)?**
   Zero always-on server management, native serverless API routes under `/api/*`, pooled PostgreSQL for bursty traffic, and Vercel Cron for persistent reminders.
2. **Why Groq?**
   Sub-second inference latency enables natural conversational turns, while our provider-independent interface (`lib/ai/groq-provider.ts`) and deterministic fallback guarantee uptime even when Groq is unreachable.
3. **How does the agent make decisions?**
   PII-masked history → prompt injection check → Groq structured JSON (validated by Zod) → deterministic backend safety rules → explicit confirmation gate → idempotent TMS service.
4. **How do you prevent hallucinated actions?**
   The AI never has direct TMS or DB write access. Every executable action must pass deterministic validation (valid future date, 6-digit PIN format, brand policy, and `customerConfirmed=true`).
5. **How do you prevent duplicate TMS updates?**
   Each action generates a deterministic `operationKey` persisted in `TMSOperation` (`@unique`) before sending. Re-running skips any key already in `SUCCEEDED` or `RECONCILED_SUCCESS`.
6. **What happens when a write succeeds but its response is lost?**
   The op enters `RECONCILE_REQUIRED`. Before retrying, `TmsService.reconcileOperation()` performs a `GET` lookup to inspect `lastActionApplied` and marks it `RECONCILED_SUCCESS` instead of writing twice.
7. **How does Tamil support work?**
   Unicode script detection (`[\u0B80-\u0BFF]`) plus Tanglish keyword scoring, native Noto Sans Tamil typography in the UI, and polite, natural Tamil prompts/templates rather than literal machine translations.
8. **How do you protect PII?**
   Names are masked (`R*** S****`), phones/emails/IDs are redacted via `maskPiiForLlm()` before any LLM call, and logs strip API keys/tokens automatically.
9. **How does STOP work?**
   Deterministic regex check runs even if the LLM misses it; sets `optedOut=true` on conversation and shipment, cancels all pending `ReminderJob` rows (`CANCELLED_OPT_OUT`), and blocks future outreach.
10. **How can this scale to 2,000 brands?**
    Multi-tenant `Brand` + `BrandConfiguration` tables indexed by `brandId`, stateless Vercel functions, Neon connection pooling, and a DB-backed rate limiter safe across concurrent invocations.
11. **What are the current limitations?**
    The current deployment uses a web-based WhatsApp-style chat channel (no paid WhatsApp Business API dependency) and no PSTN voice calling. The evaluation benchmark runs deterministically against `dellivery_pack_v1.1` (`300/300` outcome pass, `96.3%` language detection on short ambiguous turns), while production turns use live Groq (`openai/gpt-oss-20b`) with deterministic guardrails and fallback.
