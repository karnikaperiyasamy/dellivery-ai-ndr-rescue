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
1. Push repository `dellivery-ai-ndr-rescue` to GitHub (ensure `.env` is ignored).
2. Import the GitHub repository into **Vercel** (single project — Vite frontend + `api/` serverless functions + Cron configured in `vercel.json`).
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
   - `OPS_AUTH_REQUIRED=true` (recommended for production)
   - `OPS_API_TOKENS` (`<token>:ADMIN,<token2>:AGENT_OPERATOR`)
   - `APP_BASE_URL=https://<your-vercel-domain>.vercel.app`
4. Deploy and keep the live URL online through January 31.

## 4. Post-Deploy Verification
- `GET https://<domain>/api/health` → confirm `database.ok === true` and `tms.liveConfigured === true`.
- Open **TMS Integration** page and click **Test Live TMS Connection**.
- Run `POST /api/eval/conversations` and `POST /api/eval/conversations/{id}/messages` with a live AWB and sandbox API key.
- Verify Vercel Cron executes `/api/reminders/process` every 15 minutes.
