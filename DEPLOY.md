# Deploying GateSave on $0 Free Tiers (Turso + Render + Vercel)

GateSave is designed to deploy cleanly with **$0/month** infrastructure using:
- **Turso** (Starter free tier): managed libSQL/SQLite database
- **Render** (Free Web Service): `apps/proxy` (Hono proxy on Node)
- **Vercel** (Hobby free tier): `apps/web` (Next.js App Router dashboard + marketing)

---

## Step 1: Push to GitHub

```powershell
git remote add origin https://github.com/<your-username>/gatesave.git
git push -u origin main
```

Generate two strong 64-char hex secrets locally (do NOT reuse the dev defaults in `.env.example`):

```powershell
node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('SESSION_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
```

---

## Step 2: Create Free Turso Database, Migrate & Seed

1. Install the Turso CLI (`https://docs.turso.tech/cli/installation`) and authenticate:
   ```powershell
   turso auth login
   ```
2. Create a database and generate an auth token:
   ```powershell
   turso db create gatesave-prod
   turso db show gatesave-prod --url
   turso db tokens create gatesave-prod
   ```
3. Run Drizzle migrations and seed the 7-day Demo Org against Turso from your local machine:
   ```powershell
   $env:DATABASE_URL="libsql://gatesave-prod-<your-org>.turso.io"
   $env:DATABASE_AUTH_TOKEN="<your-turso-token>"
   npm run build:packages
   npm run db:migrate
   npm run db:seed
   ```

---

## Step 3: Deploy `apps/proxy` to Render (Free Tier)

1. In Render, click **New + -> Blueprint** (or **New Web Service**) and connect your GitHub repo. Render automatically detects `render.yaml` at the repo root:
   - **Build Command:** `npm install && npm run build:packages && npm run build --workspace=@gatesave/proxy`
   - **Start Command:** `npm run start --workspace=@gatesave/proxy`
   - **Health Check Path:** `/health`
2. Set these exact environment variables in Render:

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | `libsql://gatesave-prod-<your-org>.turso.io` |
| `DATABASE_AUTH_TOKEN` | `<your-turso-token>` |
| `ENCRYPTION_KEY` | `<your-64-char-hex-encryption-key>` |
| `ENCRYPTION_KEY_VERSION` | `1` |
| `ALLOWED_ORIGIN` | `https://<your-vercel-domain>.vercel.app` |
| `SHADOW_CONCURRENCY` | `4` |
| `ENABLE_SEMANTIC_CACHE` | `false` |

3. Deploy and copy your Render public URL (e.g. `https://gatesave-proxy.onrender.com`).

> [!IMPORTANT]
> **Render Free Tier Cold Starts:** Render free web services spin down after **~15 minutes of inactivity**, causing a ~30–50s cold start on the first request after idle. To keep the proxy warm for $0, point a free uptime monitor (such as UptimeRobot or cron-job.org) at `GET https://<your-render-url>/health` every **10–14 minutes**.

---

## Step 4: Deploy `apps/web` to Vercel (Hobby Free Tier)

1. In Vercel, import your GitHub repo.
2. In **Project Settings -> General -> Root Directory**, set **Root Directory** to `apps/web` (leave **Include source files outside of the Root Directory in the Build Step** enabled — `apps/web/vercel.json` handles monorepo install and package build).
3. Set these exact environment variables in Vercel:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | `libsql://gatesave-prod-<your-org>.turso.io` |
| `DATABASE_AUTH_TOKEN` | `<your-turso-token>` |
| `SESSION_SECRET` | `<your-64-char-hex-session-secret>` |
| `ENCRYPTION_KEY` | `<same-64-char-hex-encryption-key-as-proxy>` |
| `ENCRYPTION_KEY_VERSION` | `1` |
| `PROXY_URL` | `https://gatesave-proxy.onrender.com` |
| `DEMO_VIRTUAL_KEY` | `gs_live_demo000000000000000000000000` |

*(Vercel sets `NODE_ENV=production` automatically; `apps/web/vercel.json` uses `npm install --include=dev` so workspace TypeScript builds succeed even if `NODE_ENV=production` is explicitly configured.)*

4. Deploy and ensure `ALLOWED_ORIGIN` on Render matches your exact final Vercel URL (comma-separated if you also add a custom domain).

---

## Step 5: Verify Production End-to-End

1. Check proxy health and DB connectivity:
   ```powershell
   curl https://gatesave-proxy.onrender.com/health
   # Expected: {"status":"ok","service":"gatesave-proxy","db":"connected"}
   ```
2. Test Mock Provider JSON completion directly against the proxy:
   ```powershell
   curl -X POST https://gatesave-proxy.onrender.com/v1/chat/completions `
     -H "Authorization: Bearer gs_live_demo000000000000000000000000" `
     -H "Content-Type: application/json" `
     -d '{"model":"mock-pro","messages":[{"role":"user","content":"Production smoke test"}]}'
   ```
3. Open `https://<your-vercel-domain>.vercel.app`, click **Try Live Demo**, and verify:
   - Overview charts, 2 prevented loops, and 3 customer budgets load from Turso.
   - `/dashboard/savings` displays 2 ready 1-Click Savings recommendations.
   - `/dashboard/playground` executes a request through Render and displays the live response.
