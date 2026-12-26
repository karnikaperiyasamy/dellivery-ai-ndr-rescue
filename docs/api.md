# API Reference — Dellivery AI

All 23 routes are served through a single unified Vercel serverless router (`api/index.ts` dispatching handlers from `lib/handlers/` in the `sin1` region). Production base URL: `https://dellivery-ai-ndr-rescue-two.vercel.app`. Responses are JSON with `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`.

## Official Evaluation Endpoints (Gated by `ENABLE_EVAL_ENDPOINTS=true`)

### `POST /api/eval/conversations`
Initiates an evaluation conversation using the supplied TMS API key.

**Request**
```json
{
  "awb": "SHIPMENT_AWB",
  "tms_api_key": "TMS_SANDBOX_API_KEY"
}
```

**Response (`200 OK`)**
```json
{
  "conversation_id": "cnv_...",
  "messages": [
    { "text": "Initial customer message" }
  ]
}
```

**Error Codes**: `400` validation error, `401` invalid TMS API key, `403` eval disabled, `404` AWB not found, `429` TMS rate limited, `502` TMS unreachable.

### `POST /api/eval/conversations/{id}/messages`
Processes a customer turn, runs guardrails, waits for any required TMS write-back + reconciliation to complete, and returns the customer-facing reply.

**Request**
```json
{ "text": "Customer reply" }
```

**Response (`200 OK`)**
```json
{
  "messages": [
    { "text": "Agent response" }
  ]
}
```

Supports optional `Idempotency-Key` header for duplicate-message protection.

---

## Operations Console Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health check for DB backend, Groq, TMS, and eval flag |
| `GET` | `/api/dashboard?dataSource=ALL\|DEMO_SANDBOX\|LIVE_TMS` | Database-derived KPIs, trends, distributions, recent activity |
| `GET` | `/api/analytics` | Extended analytics incl. response rate, TMS failure rate, cost/rescued |
| `GET` | `/api/shipments` | Search, filter, sort, paginate shipments |
| `POST` | `/api/shipments` | Add a `DEMO_SANDBOX` NDR shipment |
| `GET` | `/api/shipments/{id}` | Shipment details, timeline, NDR records, TMS ops |
| `GET` | `/api/conversations` | List conversations |
| `POST` | `/api/conversations` | Start AI outreach conversation for a shipment |
| `GET` | `/api/conversations/{id}` | Full conversation transcript, decisions, TMS ops |
| `PATCH` | `/api/conversations/{id}` | `TAKEOVER`, `RESUME_AI`, `ESCALATE`, `APPROVE_PENDING`, `REJECT_PENDING`, `CLOSE` |
| `POST` | `/api/conversations/{id}/messages` | Submit `CUSTOMER` or `HUMAN_OPERATOR` message |
| `GET` | `/api/agent-monitor` | Provider status, decision logs, latency, reminder jobs |
| `GET` / `POST` | `/api/tms/status` | View TMS op logs & accurate failure/reconciled counts; `POST` probes live TMS endpoint |
| `POST` | `/api/tms/sync` | Sync paginated live NDRs from Dellivery TMS into PostgreSQL |
| `POST` | `/api/tms/reconcile` | Reconcile all `RECONCILE_REQUIRED` operations |
| `POST` | `/api/webhooks/tms` | Receive Dellivery TMS `ndr.created` webhook events |
| `GET` / `POST` | `/api/brands` | List or create D2C brands |
| `PATCH` | `/api/brands/{id}` | Update brand policy (constrained by global safety) |
| `GET` / `PATCH` | `/api/escalations` | View or resolve human intervention queue |
| `GET` | `/api/evaluation` | Fetch evaluation runs & failure samples |
| `POST` | `/api/evaluation/run` | Execute 300-case multilingual evaluation suite |
| `POST` / `GET` | `/api/reminders/process` | Vercel Cron DB-backed reminder runner (`CRON_SECRET`, daily `0 4 * * *`) |
| `GET` | `/api/settings?verify=true` | Non-secret environment status; `verify=true` runs live DB, Groq, and TMS probes |
| `GET` | `/api/audit` | PII-safe audit log entries |
