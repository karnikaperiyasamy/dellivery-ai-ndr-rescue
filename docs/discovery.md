# Discovery Brief — Dellivery AI NDR Rescue Platform

## 1. Users
- **D2C COD Customers**: Receive failed-delivery notifications across India in English, Hindi, Hinglish, or Tamil. Need fast, respectful, mobile-friendly resolution without repeating order details.
- **Logistics Operations Teams (Ops Managers & Agents)**: Monitor NDR queues, rescue conversion, escalations, and TMS write-back health across ~2,000 D2C brands.
- **Brand Owners**: Configure allowed languages, tone, reminder policies, and prepaid eligibility while remaining constrained by global safety guardrails.
- **Evaluation Harness / Judges**: Invoke exact REST evaluation endpoints (`/api/eval/conversations` and `/messages`) to benchmark multilingual handling, safety, and verified TMS write-backs.

## 2. Current Process & Pain Points
Roughly **18% of COD orders fail on first attempt**. Manual calling teams struggle to reach customers quickly across regional languages, leading to:
- Delayed re-attempts and missed delivery windows.
- Incomplete address updates that cause repeat failures.
- Unclear "order not placed" remarks mistakenly handled as fraud.
- Duplicate courier updates during flaky TMS responses.
- **₹150–₹200** loss per unnecessary RTO (forward + reverse freight + inventory lockup).

## 3. Success Metrics
| Metric | Definition |
|---|---|
| Rescue Percentage | `(Re-attempts Scheduled + Address Updates) ÷ Total NDR Shipments` |
| Response Rate | `(Completed + Escalated Conversations) ÷ Customers Contacted` |
| Est. RTO Cost Avoided | `Successful Recoveries × Brand RTO Unit Cost (default ₹175)` |
| Avg Resolution Time | Mean minutes from NDR receipt to confirmed resolution |
| TMS Write-Back Integrity | Duplicate writes prevented; uncertain timeouts reconciled via `GET` before retry |
| Safety Compliance | 100% STOP opt-out adherence, 0 fabricated refunds/links/serviceability claims |

## 4. Scope (In-Scope)
- 11-page responsive SaaS Operations Console.
- Multilingual AI agent (English, Hindi, Hinglish, Tamil) with Groq + deterministic fallback.
- All 6 NDR workflows with explicit customer confirmation gate.
- Persistent DB-backed reminder runner (max 1 reminder, cancelled on STOP/resolution).
- Isolated TMS adapter with shared DB rate limiter, retries, idempotency, and lost-response reconciliation.
- Exact official evaluation endpoints (`POST /api/eval/conversations` & `/{id}/messages`).
- 300-case multilingual evaluation center and automated tests.

## 5. Non-Scope (Out-of-Scope)
- Paid WhatsApp Business API provisioning or outbound PSTN voice calling.
- Live payment gateway links / prepaid checkout settlement (never fabricated).
- Automated courier hub routing or physical fleet dispatch.
- Automatic fraud accusation or blacklisting of customers.

## 6. Risks & Mitigations
- **TMS Flakiness (429 / 500 / lost response)**: Mitigated with DB-backed rate limiting, exponential backoff, persistent `operationKey`, and `GET` reconciliation before retry.
- **External TMS Availability**: Integrated directly with official AccioJob TMS v1 sandbox (`https://d2fx6o52qv8n2b.cloudfront.net`) with honest `Connection Failed` reporting if unreachable.
- **LLM Hallucinations & Prompt Injection**: Mitigated via PII masking, injection detection, Zod JSON validation, and deterministic backend rules overriding AI outputs.
- **Privacy / Over-contacting**: Mitigated via masked customer names/phones, PII-safe logs, audit trails, and immediate persistent STOP opt-out.
