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
Run via: `npm run eval:run`

Outputs per-metric actual pass/fail counts across:
- Intent accuracy
- NDR reason classification
- Language detection
- Information extraction
- Recovery decision correctness
- Customer confirmation gate
- Refusal handling
- STOP compliance
- Escalation correctness
- Hallucination prevention
- TMS write-back gate

*(Note: Official `dellivery-v1` release returned HTTP 404 at build time; benchmark runs use `SYNTHETIC_BENCHMARK_PENDING_OFFICIAL_V1` until imported with `npm run dataset:import`.)*
