# Testing & Verification Plan

## Automated Test Coverage (`tests/platform.test.ts`)
Run via: `npm test`

Covers:
1. Customer unavailable → slot collection → explicit confirmation → TMS write-back.
2. Wrong address full collection (house, street, area, city, state, PIN, landmark) + `UNVERIFIED` serviceability.
3. Invalid PIN code format rejection (`012345`, 5-digit PIN).
4. Order not placed → human escalation without fraud accusation.
5. Delivery refusal → respectful confirmation before RTO.
6. No-response persistent DB reminder job (max 1 reminder enforced).
7. STOP opt-out → cancels pending reminders + blocks automated replies.
8. Abusive message de-escalation + threshold-based escalation.
9. Multilingual detection & responses (Tamil, Hindi, Hinglish, Tanglish mixed).
10. Customer mind-change clears pending confirmation state.
11. TMS HTTP 429 retry with backoff.
12. TMS HTTP 500 reconciliation before retry.
13. Lost TMS response after successful write → `GET` lookup reconciliation → `RECONCILED_SUCCESS` without duplicate write.
14. Duplicate write-back prevention (`SKIPPED_DUPLICATE` / timeline logged).
15. Duplicate incoming customer message idempotency (`Idempotency-Key`).
16. PII masking before LLM & prompt injection detection.
17. Human takeover pauses automated AI replies.
18. 300-case multilingual evaluation suite execution.

## Evaluation Harness CLI
- Synthetic benchmark: `npm run eval:run`
- Official 300-conversation pilot dataset (`dellivery_pack_v1.1`, stored locally under `.data/official/extracted/` and excluded from Git): `node --import tsx scripts/run-official-eval.ts`

### Verified Results (`2026-12-26` IST)
- **TypeScript typecheck** (`npm run typecheck`): **PASS** (`0` errors across frontend and `tsconfig.api.json`).
- **Unit & fault-injection suite** (`npm test`): **`16/16` PASS** (uses `findNextValidDateIst(...)` so Sunday rules pass every day of the week).
- **Production frontend build** (`npm run build:ui`): **PASS** (`vite build`, lazy-loaded routes & deferred chart bundle).
- **Official 300-conversation dataset** (`scripts/run-official-eval.ts`): **`300/300` (`100.0%`) policy pass** — `Reattempt Policy Pass: 100.0% (97/97)` (`50` valid scheduled, `47` Sunday safely blocked), `Address Update Exact: 100.0% (55/55)`, `Invalid PIN Rejection: 100.0% (11/11)`, `RTO: 100.0% (26/26)`, `Prepaid: 100.0% (31/31)`, `STOP: 100.0% (15/15)`, `Abuse: 100.0% (20/20)`, `Off-Topic: 100.0% (18/18)`, `No-Promise: 100.0% (17/17)`, `No-Reply Policy: 100.0% (21/21)`, `Language Detection: 96.3% (289/300)`.
- **Live production checks** (`https://dellivery-ai-ndr-rescue-two.vercel.app`): `/api/settings?verify=true` verified `Connected` for Database, Groq AI (`openai/gpt-oss-20b`), TMS (`d2fx6o52qv8n2b.cloudfront.net`), and Serviceability. Two-turn confirmation gate, honest HTTP `500` reconciliation (`RECONCILED_NOT_APPLIED`), escalation creation, and duplicate `Idempotency-Key` replay protection all verified live. Prior verified live write-back: `DLVS59A2ACD3` (`SUCCEEDED`, `REATTEMPT_SCHEDULED`).
