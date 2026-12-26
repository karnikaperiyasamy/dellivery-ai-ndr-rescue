# Deployment Guide — Vercel + Neon PostgreSQL

## 1. Create Neon PostgreSQL Database
1. Sign in to [Neon](https://neon.tech) and create a project (`dellivery-ai-ndr-rescue`).
2. Copy the **pooled** connection string (with `?sslmode=require&pgbouncer=true`) as `DATABASE_URL`.
3. Copy the **direct** (non-pooled) connection string as `DIRECT_URL`.

## 2. Apply Prisma Migrations & Seed
```bash
export DATABASE_URL="postgresql://..."
export DIRECT_URL="postgresql://..."

npm run db:generate
npm run db:migrate
npm run db:seed
```

## 3. Configure Vercel Project
1. Repository `dellivery-ai-ndr-rescue` is hosted on GitHub (`.env`, `.env.local`, `.vercel`, `dist`, `node_modules`, and `.data` are excluded via `.gitignore`).
2. Deploy as a single **Vercel** project (Vite frontend + unified `api/index.ts` serverless router dispatching `lib/handlers/*` + `sin1` region + daily Vercel Cron configured in `vercel.json`).
   - Current live production URL: `https://dellivery-ai-ndr-rescue-two.vercel.app`
   - Optional: install the [Vercel GitHub App](https://github.com/apps/vercel) for automatic deployments on push.
3. Set Environment Variables in Vercel Project Settings:
   - `DATABASE_URL` (Neon pooled)
   - `DIRECT_URL` (Neon direct)
   - `GROQ_API_KEY`
   - `GROQ_MODEL=openai/gpt-oss-20b`
   - `TMS_BASE_URL=https://d2fx6o52qv8n2b.cloudfront.net`
   - `TMS_TENANT_ID=t2d60b888`
   - `TMS_API_KEY`
   - `TMS_MODE=auto`
   - `TMS_NDR_LIST_PATH=/v1/ndr`
   - `TMS_SHIPMENT_LOOKUP_PATH=/v1/shipments/{awb}`
   - `TMS_UPDATE_ACTION_PATH=/v1/shipments/{awb}`
   - `ENABLE_EVAL_ENDPOINTS=true`
   - `CRON_SECRET` (random strong secret for `/api/reminders/process`)
   - `OPS_AUTH_REQUIRED=false` (set to `true` + configure `OPS_API_TOKENS` when enforcing token auth on ops mutations)
   - `APP_BASE_URL=https://dellivery-ai-ndr-rescue-two.vercel.app`
4. Keep the live URL online through January 31.

## 4. Post-Deploy Verification
- `GET https://dellivery-ai-ndr-rescue-two.vercel.app/api/health` → confirm `database.ok === true` and `tms.liveConfigured === true`.
- `GET https://dellivery-ai-ndr-rescue-two.vercel.app/api/settings?verify=true` → confirm Database, Groq AI, TMS, and Serviceability report `Connected`.
- Open **TMS Integration** page to inspect operation logs and run live sync/probe.
- Run `POST /api/eval/conversations` and `POST /api/eval/conversations/{id}/messages` with a live AWB and sandbox API key.
- Verify Vercel Cron executes `/api/reminders/process` daily at `04:00 UTC` (`09:30 AM IST`, `0 4 * * *` — Vercel Hobby plan compatible; Pro plans can tighten to `*/15 * * * *`).
