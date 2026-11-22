# Deployment & CI/CD Guide

This guide covers continuous integration, delivery, mandatory environment configuration, and hardened production deployment for the **TicketSupport** monorepo.

---

## 1. Architecture Overview

- **Frontend (`apps/web`)**: Next.js 16 web application hosted on **Vercel** (`apps/web/vercel.json`), using a same-origin `/api-proxy/:path*` rewrite in `apps/web/next.config.ts` for REST requests and strict HTTP security headers (`Strict-Transport-Security`, `X-Frame-Options`, `Content-Security-Policy`, `Permissions-Policy`, `Referrer-Policy`). *(Legacy **Netlify** configuration in `netlify.toml` is preserved for fallback with dashboard builds currently **Stopped**.)*
- **Backend API (`apps/api`)**: NestJS REST API and Socket.IO WebSocket server (`/realtime`) deployed on **Render** (`render.yaml`, Node.js runtime).
- **Private Data Tier**: Managed PostgreSQL 16 (`ticketsupport-db`) and Valkey/Redis (`ticketsupport-redis`) inside Render's internal private network (`ipAllowList: []` blocks all public internet connections).
- **Object Storage**: S3-compatible bucket (Cloudflare R2, AWS S3, Backblaze B2, or MinIO) for AES-256-GCM encrypted attachments, with bucket CORS restricted to allowed frontend origins (`CORS_ORIGIN` / `FRONTEND_URL`).
- **Container Registry**: **GitHub Container Registry (GHCR)** at `ghcr.io/<owner>/ticketsupport-api` and `ghcr.io/<owner>/ticketsupport-web`.
- **Local Guardrails**: **Husky v9**, **lint-staged**, and **Commitlint** enforcing Conventional Commits and branch protection.

```mermaid
flowchart LR
  Browser["Browser (Vercel Origin)\nIn-Memory Access Token"] -- "REST + SameSite=Lax HttpOnly Cookie" --> Vercel["Vercel Edge Network\n/api-proxy/* + Security Headers"]
  Vercel -- "HTTPS Rewrite" --> RenderAPI["Render Web Service\nticketsupport-api"]
  Browser -- "Direct WSS (Handshake Auth)" --> RenderAPI
  subgraph VPC["Render Private Network (ipAllowList: [])"]
    DB[("PostgreSQL\nticketsupport-db")]
    Redis[("Valkey / Redis\nticketsupport-redis")]
  end
  RenderAPI --> DB
  RenderAPI --> Redis
  Browser -. "Presigned GET/PUT\n(AES-256-GCM)" .-> S3[("S3 Bucket")]
```

---

## 2. Local Quality Gates (Husky)

Husky runs automated checks before commits or pushes leave your machine:

| Hook | Command | Purpose |
| :--- | :--- | :--- |
| `pre-commit` | `npx lint-staged` | Runs `oxlint` on `apps/api` and `eslint` on `apps/web` for staged files. |
| `commit-msg` | `npx --no -- commitlint --edit "$1"` | Validates commit messages follow Conventional Commits (`feat:`, `fix:`, `chore:`, etc.). |
| `pre-push` | `.husky/pre-push` | Blocks direct pushes to `main` and runs `npm run typecheck`. |

### Conventional Commits Format
```bash
<type>(<scope>): <subject>

# Examples:
feat(api): implement audit logging for ticket assignment
fix(web): resolve submit button loading state in ticket view
chore(ci): add docker build validation check
```

Supported scopes: `api`, `web`, `deps`, `db`, `auth`, `ci`, `release`, `repo`, `docs`.

---

## 3. Continuous Integration (CI Pipeline)

Workflow: `.github/workflows/ci.yml`

Runs automatically on every pull request and push to `main`:
1. **Semantic PR Title Check**: Validates the PR title follows Conventional Commits.
2. **Monorepo Code Quality**: Executes Oxlint, ESLint, Next.js typegen, and TypeScript validation (`tsc`).
3. **Backend API Integration**: Spawns PostgreSQL and Redis containers, applies Prisma migrations, verifies OpenAPI contract sync (`apps/web/src/api`), and runs backend unit and E2E tests.
4. **Frontend Web Build & Unit Tests**: Runs frontend unit tests and compiles the Next.js 16 production bundle.
5. **Docker Build Verification**: Builds `apps/api/Dockerfile` and `apps/web/Dockerfile`.
6. **CI Gate**: Enforces passing status across all checks.

---

## 4. Runtime Profiles & Mandatory Environment Variables

Both `apps/api` and `apps/web` fail fast at startup if any required environment variable is missing or invalid—there are no fallback credentials or URLs.

### Runtime Profiles
Only two `NODE_ENV` values are supported (`development` and `production`). Demo sandbox behavior across both `apps/api` and `apps/web` is controlled solely at runtime via `DEMO_MODE` (`GET /auth/security-config` → `demoModeEnabled`):

| Profile | `NODE_ENV` | `DEMO_MODE` | Behavior |
| :--- | :--- | :--- | :--- |
| Local Development | `development` | `false` or `true` | Swagger enabled, verbose logs, optional demo showcase + local dev quick-fill |
| Standard Production | `production` | `false` | `/auth/demo-login` and demo simulation endpoints disabled (`403`); full external SMTP/SendGrid, Discord webhooks, and Turnstile active |
| Production Demo Showcase | `production` | `true` | Showcase persona login, Demo Dock, FIFO ticket cap (`DEMO_MAX_CUSTOM_TICKETS`), auto-sweeper, and isolated Email/Discord sandboxes enabled; external integration secrets locked |

### Backend Mandatory Variables (`apps/api`)

| Variable | Requirement | Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` or `production` | Runtime profile |
| `PORT` | Integer `1..65535` | HTTP/WebSocket listen port (`10000` on Render) |
| `DATABASE_URL` | `postgresql://` or `postgres://` URI | PostgreSQL connection string |
| `REDIS_URL` | `redis://` or `rediss://` URI | BullMQ mail/Discord queue, cache, WebSocket adapter, and rate limiter store |
| `JWT_SECRET` | Minimum 32 characters | JWT access/refresh signing secret |
| `SETTINGS_ENCRYPTION_KEY` | Minimum 32 characters | AES-256-GCM encryption key for SMTP/SendGrid/Discord/Turnstile secrets at rest (and HKDF fallback for v2 attachments) |
| `FRONTEND_URL` | Full `https://` or `http://` origin | Primary frontend origin for email/Discord links, CSRF origin check, and default CORS fallback |
| `DEMO_MODE` | Optional (`true` / `false`, default `false`) | Single runtime toggle controlling API sandbox guardrails and frontend showcase UI |
| `CORS_ORIGIN` | Optional comma-separated origins | Override when multiple frontend origins are allowed (e.g. Vercel + Netlify: `https://<project>.vercel.app,https://<site>.netlify.app`) |
| `ATTACHMENT_MASTER_KEY` | Optional (falls back to `SETTINGS_ENCRYPTION_KEY`) | Dedicated server-only HKDF-SHA256 master key for per-object attachment sealing |
| `S3_ENDPOINT` | Optional (all-or-nothing group) | S3 / R2 / MinIO endpoint (leave all `S3_*` unset to disable uploads) |
| `S3_ACCESS_KEY` | Optional (or `S3_ACCESS_KEY_ID`, all-or-nothing) | Object storage access key |
| `S3_SECRET_KEY` | Optional (or `S3_SECRET_ACCESS_KEY`, all-or-nothing) | Object storage secret key |
| `S3_BUCKET_NAME` | Optional (all-or-nothing group) | Target S3 bucket name |
| `S3_REGION` | Optional (all-or-nothing group) | S3 region (e.g. `auto` for Cloudflare R2, `us-east-1`) |

External integration credentials (**SMTP**, **SendGrid**, **Discord Webhook**, and **Cloudflare Turnstile** Site/Secret Keys) are configured dynamically in **Admin > Operational Settings** and encrypted at rest in PostgreSQL (`system_settings`). Environment variables (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `SENDGRID_API_KEY`, `DISCORD_WEBHOOK_URL`) serve as fallback defaults when no database value is saved.

### Frontend Mandatory Variables (`apps/web`)

| Variable | Requirement | Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` or `production` | Build/runtime mode (set automatically by Vercel/Netlify) |
| `NEXT_PUBLIC_API_URL` | `/api-proxy` (Vercel/Netlify) or full `https://` URL | REST API base URL |
| `NEXT_PUBLIC_WS_URL` | Full `https://` Render URL (required when using `/api-proxy`) | Direct WSS origin for Socket.IO `/realtime` and default `/api-proxy` rewrite target |
| `API_PROXY_TARGET` | Optional full `https://` URL | Explicit override for the Next.js `/api-proxy/:path*` rewrite target (defaults to `NEXT_PUBLIC_WS_URL`) |
| `NEXT_PUBLIC_SITE_URL` | Optional full `https://` origin | Canonical SEO origin override for `robots.txt`, `sitemap.xml`, and OpenGraph tags (auto-resolved from `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` on Vercel or `URL` on Netlify) |
| `NEXT_PUBLIC_DEMO_MODE` | Optional (`true` / `false`) | First-paint demo UI hint until `GET /auth/security-config` resolves |
| `NEXT_PUBLIC_UPLOADS_ENABLED` | Optional (`true` / `false`) | First-paint attachment upload UI hint until `GET /auth/security-config` resolves |

Never place `JWT_SECRET`, `DATABASE_URL`, `REDIS_URL`, `SETTINGS_ENCRYPTION_KEY`, `ATTACHMENT_MASTER_KEY`, or `S3_SECRET_KEY` on Vercel or Netlify.

---

## 5. Step-by-Step Deployment: Render (Backend + Private Data Tier)

### Step 1: Provision External S3 Object Storage (Optional)
Render does not persist local disk across deploys. If you want encrypted file/screenshot uploads enabled, create a bucket on **Cloudflare R2**, **AWS S3**, or **Backblaze B2** and collect:
- `S3_ENDPOINT`
- `S3_REGION`
- `S3_BUCKET_NAME`
- `S3_ACCESS_KEY`
- `S3_SECRET_KEY`

If you leave all five `S3_*` variables unset, the API and UI start normally with attachment uploads disabled (partial configuration fails startup validation). On startup when configured, `StorageService` automatically configures bucket CORS to allow `['GET', 'PUT', 'HEAD']` strictly from your configured CORS origins (`CORS_ORIGIN` or `FRONTEND_URL`).

### Step 2: Apply the Render Blueprint
1. Go to [dashboard.render.com](https://dashboard.render.com) and click **New +** > **Blueprint**.
2. Connect your GitHub repository.
3. Render detects `render.yaml` and creates 3 resources in the same private network:
   - `ticketsupport-db` (PostgreSQL, `ipAllowList: []` — internal VPC access only)
   - `ticketsupport-redis` (Key-Value/Redis, `ipAllowList: []` — internal VPC access only)
   - `ticketsupport-api` (Node.js Web Service running migrations, seeding, and `dist/main`)
4. Click **Apply**.

### Step 3: Review Blueprint Prompt & Optional Environment Overrides in `ticketsupport-api`
When applying the Blueprint, Render prompts for **`FRONTEND_URL`** (`sync: false`) and auto-generates `JWT_SECRET`, `SETTINGS_ENCRYPTION_KEY`, and `ATTACHMENT_MASTER_KEY`:
- `FRONTEND_URL`: `https://<your-project>.vercel.app` (no trailing slash)
- `CORS_ORIGIN`: Optional comma-separated list when supporting multiple frontend origins simultaneously (for example `https://<your-project>.vercel.app,https://<your-site>.netlify.app`). Note that `AuthController.validateCsrfOrigin()` checks exact origins forwarded through `/api-proxy`, so include any active Vercel production or preview origin that calls `/auth/refresh` or `/auth/logout`.
- Optional `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET_NAME`, `S3_REGION`: Default to `""` (uploads disabled); fill all five in `ticketsupport-api` > **Environment** whenever connecting Cloudflare R2 or S3 (Step 1)
- `DEMO_MODE`: `"false"` for real production, or `"true"` for public portfolio showcase (automatically controls both API guardrails and frontend Demo UI—when `"true"`, external SMTP/SendGrid/Discord/Turnstile credentials are locked and deliveries route to the built-in Email & Discord Webhook sandboxes)
- `DEMO_MAX_CUSTOM_TICKETS` / `DEMO_SWEEP_TTL_MINUTES`: Showcase FIFO cap (default `25`) and stale record sweeper TTL in minutes (default `30`)
- `COOKIE_SAME_SITE`: `"lax"` (when using Vercel or Netlify `/api-proxy/*` rewrites; set `"none"` only if calling Render directly without `/api-proxy`)
- `COOKIE_SECURE`: `"true"`
- Optional outbound email & bot defense (`DEMO_MODE="false"`): Configure SMTP/SendGrid, Discord webhook URL, and production Cloudflare Turnstile keys (`0x4AAAAAAA...`, not Cloudflare's `1x...` test keys) in **Admin > Operational Settings** (encrypted at rest in PostgreSQL via `SETTINGS_ENCRYPTION_KEY`) or via env fallback (`SENDGRID_API_KEY`, `DISCORD_WEBHOOK_URL`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`). Note that Render free tier blocks outbound SMTP ports 465/587, so use HTTPS Web API integrations like SendGrid when hosting on Render free tier.

### Step 4: Copy Render Deploy Hook for CD (Optional)
1. In Render `ticketsupport-api`, go to **Settings** > **Deploy Hook**.
2. Copy the URL (`https://api.render.com/deploy/srv-xxxx?key=yyyy`) and save it as GitHub Actions secret `RENDER_DEPLOY_HOOK_URL`.

---

## 6. Step-by-Step Deployment: Vercel (Primary Frontend)

### Step 1: Import Project & Configure Monorepo Root
1. Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repository.
2. In **Configure Project**:
   - **Root Directory**: `apps/web`
   - **Framework Preset**: `Next.js`
   - **Node.js Version** (Project Settings > **Build and Deployment**): `22.x`
3. Vercel automatically reads [`apps/web/vercel.json`](../apps/web/vercel.json), which:
   - Installs dependencies from the monorepo root lockfile (`cd ../.. && npm ci`) so root workspace overrides stay intact.
   - Runs `npm run build` inside `apps/web`, where `next.config.ts` detects `VERCEL === "1"`, skips `output: "standalone"`, and compiles the `/api-proxy/:path*` → `${NEXT_PUBLIC_WS_URL}/:path*` edge rewrite.
   - Attaches strict `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy` headers alongside the dynamic `Content-Security-Policy` generated in `apps/web/src/proxy.ts`.

### Step 2: Set Vercel Environment Variables
In Vercel **Project Settings** > **Environment Variables** (Production, and Preview if using a separate staging API):
- `NEXT_PUBLIC_API_URL`: `/api-proxy`
- `NEXT_PUBLIC_WS_URL`: `https://<your-render-service>.onrender.com` (no trailing slash)
- `NEXT_PUBLIC_DEMO_MODE`: `true` (or `false`, first-paint UI hint only; `GET /api-proxy/auth/security-config` remains authoritative)
- `NEXT_PUBLIC_UPLOADS_ENABLED`: `false` (or `true` if `S3_*` is configured on Render)
- *(Optional)* `NEXT_PUBLIC_SITE_URL`: Custom production domain (only needed if using a custom domain not already reflected in `VERCEL_PROJECT_PRODUCTION_URL`)

Routing REST traffic through `/api-proxy/*` makes auth cookies first-party (`SameSite=Lax; HttpOnly; Secure`) and ensures Safari, Brave, and incognito browsers do not drop refresh tokens.

### Step 3: Update Render Backend Origins
In Render `ticketsupport-api` > **Environment**:
1. Set `FRONTEND_URL` to `https://<your-project>.vercel.app` (or your custom domain).
2. If keeping the legacy Netlify site accessible, set `CORS_ORIGIN` to `https://<your-project>.vercel.app,https://<your-site>.netlify.app`.
3. Trigger a backend deploy so `resolveCorsOrigins()` and `AuthController.validateCsrfOrigin()` accept requests from Vercel.

### Step 4: Post-Deployment Verification Checklist
1. Check live service health probes directly:
   - **Backend API**: `GET https://<your-render-service>.onrender.com/health/ready` (returns `200 OK` when PostgreSQL/Redis are up; `/health/live` for process liveness)
   - **Frontend Web**: `GET https://<your-project>.vercel.app/api/health` (returns `200 OK` with `status: "ok"`)
2. Verify canonical metadata & crawler routes:
   - `GET https://<your-project>.vercel.app/robots.txt` and `/sitemap.xml` reference `https://<your-project>.vercel.app` (not the fallback Netlify host).
3. Open `https://<your-project>.vercel.app` and check DevTools **Network** & **Console**:
   - Confirm `Strict-Transport-Security`, `X-Frame-Options: DENY`, `Permissions-Policy`, and `Content-Security-Policy` headers are present on document responses.
   - Sign in (or switch demo persona if `DEMO_MODE=true`), then perform a hard reload (`Ctrl+Shift+R`).
   - Confirm `/api-proxy/auth/refresh` returns `200 OK` via the `HttpOnly` cookie and zero 401/403 CSRF errors appear.
   - Check DevTools **Application** > **Local Storage** and **Session Storage**: verify zero `accessToken`, zero `ts_auth_s`, and zero user PII (`email`, `fullName`) exist in browser storage.
   - Verify WebSocket connects cleanly to `wss://<your-render-service>.onrender.com/realtime` without `?token=` in query parameters.

### Step 5: Copy Vercel Deploy Hook for CD (Optional)
1. In Vercel **Project Settings** > **Git** > **Deploy Hooks**, create a hook targeting your production branch (e.g. `main`).
2. Copy the generated URL and save it as GitHub Actions secret `VERCEL_DEPLOY_HOOK_URL`.
3. Optionally set GitHub repository variables `API_HEALTH_URL` (`https://<your-render-service>.onrender.com/health/ready`) and `WEB_HEALTH_URL` (`https://<your-project>.vercel.app/api/health`) for post-deploy health polling in `.github/workflows/cd.yml`.

---

## 7. Netlify (Fallback Frontend — Currently Paused)

Netlify (`ticketsupport-helpdesk`) is currently **Paused** (`Build status: Stopped` in Netlify **Project configuration > Developer settings > Build settings**), and `deploy-netlify` in `.github/workflows/cd.yml` is disabled on automatic tag pushes (`deploy_netlify` defaults to `false` in `workflow_dispatch`).

[`netlify.toml`](../netlify.toml) remains preserved in the repository if you ever want to resume Netlify deploys:
1. Verify `netlify.toml` `[[redirects]]` points `/api-proxy/*` to your active Render service URL.
2. In Netlify **Developer settings > Build settings**, click **Start builds** to resume Git-triggered deploys.
3. Ensure `CORS_ORIGIN` on Render includes `https://<your-site>.netlify.app`.
4. Trigger a manual deploy from Netlify or GitHub **Actions > CD** with `deploy_netlify = true`.

---

## 8. Continuous Deployment (CD Pipeline)

Workflow: `.github/workflows/cd.yml`

- **Release Tags**: Pushing a tag matching `v*.*.*` (`git tag v1.0.0 && git push origin v1.0.0`) builds/pushes GHCR Docker images, triggers `RENDER_DEPLOY_HOOK_URL` and `VERCEL_DEPLOY_HOOK_URL` (skipping paused `deploy-netlify`), and polls optional GitHub repository variables `API_HEALTH_URL` (`.../health/ready`) and `WEB_HEALTH_URL` (`.../api/health`) to confirm deployed service health.
- **Manual Trigger**: Run via GitHub **Actions** > **CD** (`workflow_dispatch`) with toggles for `deploy_render`, `deploy_vercel`, `deploy_netlify` (default `false`), and `dry_run`.

---

## 9. Alternative: Self-Hosted VPS Deployment

For Ubuntu VPS hosts (DigitalOcean, Hetzner, AWS EC2):
1. Clone the repository onto the server.
2. Create a root `.env` from `.env.example` with all mandatory variables populated (including strong secrets for PostgreSQL, JWT, S3, and `FRONTEND_URL`).
3. Start the production stack:
   ```bash
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d
   ```
