# Deployment & CI/CD Guide

This guide covers continuous integration, CI-gated continuous delivery, Sentry observability, mandatory environment configuration, and hardened production deployment for the **TicketSupport** monorepo.

---

## 1. Architecture Overview

- **Frontend (`apps/web`)**: Next.js 16 web application hosted on **Vercel** (`apps/web/vercel.json`), using a same-origin `/api-proxy/:path*` rewrite in `apps/web/next.config.ts` for REST requests, a same-origin `/monitoring` Sentry envelope tunnel (`apps/web/src/app/monitoring/route.ts`), and strict HTTP security headers (`Strict-Transport-Security`, `X-Frame-Options`, `Content-Security-Policy`, `Permissions-Policy`, `Referrer-Policy`). *(Legacy **Netlify** configuration in `netlify.toml` is preserved for fallback with dashboard builds currently **Stopped**.)*
- **Backend API (`apps/api`)**: NestJS 12 ESM REST API and Socket.IO WebSocket server (`/realtime`) deployed on **Render** (`render.yaml`, Node.js runtime, preloading `./dist/instrument.js` via `--import`).
- **Observability (Sentry)**: Two strictly isolated Sentry projects — **`ticketsupport-api`** (`SENTRY_API_*`) and **`ticketsupport-web`** (`NEXT_PUBLIC_SENTRY_*` / `SENTRY_WEB_DSN`) — capturing errors, traces, source maps, and CI-linked releases with PII scrubbing and health-check span filtering.
- **Data Tier**: Managed PostgreSQL on **Supabase** (configured via `DATABASE_URL`) and Valkey/Redis (`ticketsupport-redis`) inside Render's internal private network (`ipAllowList: []` blocks all public internet connections).
- **Object Storage**: S3-compatible bucket (Cloudflare R2, AWS S3, Backblaze B2, or MinIO) for AES-256-GCM encrypted attachments, with bucket CORS restricted to allowed frontend origins (`CORS_ORIGIN` / `FRONTEND_URL`).
- **Container Registry**: **GitHub Container Registry (GHCR)** at `ghcr.io/<owner>/ticketsupport-api` and `ghcr.io/<owner>/ticketsupport-web`.
- **CI-Gated Delivery**: Direct `main` pushes never bypass CI—`render.yaml` sets `autoDeployTrigger: off` and `apps/web/vercel.json` sets `git.deploymentEnabled.main: false`. Production deploys fire exclusively from `.github/workflows/cd.yml` after `CI Pipeline Status Gate` passes.
- **Local Guardrails**: **Husky v9**, **lint-staged**, and **Commitlint** enforcing Conventional Commits and branch protection.

```mermaid
flowchart TD
  Push["PR or Merge to main"] --> CI["GitHub Actions CI (ci.yml)"]
  Push -. "PR branches only" .-> Preview["Vercel PR Preview"]
  CI --> Gate{"CI Pipeline Status Gate"}
  Gate -- "Fail" --> Block["Block Production Deploy"]
  Gate -- "Pass on main" --> CD["GitHub Actions CD (cd.yml)"]
  CD --> RenderHook["Trigger Render Deploy Hook"]
  CD --> VercelHook["Trigger Vercel Deploy Hook"]
  RenderHook --> Health["Health Polling (/health/ready & /api/health)"]
  VercelHook --> Health
  Health --> SentryRel["Sentry Release + Commits (API & Web)"]

  subgraph Prod["Production Runtime"]
    Browser["Browser (Vercel Origin)"] -- "REST (/api-proxy/*)" --> Vercel["Vercel Next.js 16"]
    Browser -- "Sentry Envelopes (/monitoring)" --> Vercel
    Vercel -- "HTTPS Rewrite" --> RenderAPI["Render NestJS 12 API"]
    Browser -- "Direct WSS (/realtime)" --> RenderAPI
    RenderAPI --> DB[("Supabase PostgreSQL")]
    RenderAPI --> Redis[("Valkey / Redis (Private VPC)")]
    RenderAPI -. "Errors & Traces (SENTRY_API_DSN)" .-> SentryAPI["Sentry: ticketsupport-api"]
    Vercel -. "Errors & Traces (NEXT_PUBLIC_SENTRY_DSN)" .-> SentryWeb["Sentry: ticketsupport-web"]
  end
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

Workflow: `.github/workflows/ci.yml` (`name: CI`)

Runs automatically on every pull request and push to `main`:
1. **Semantic PR Title Check**: Validates the PR title follows Conventional Commits.
2. **Monorepo Code Quality**: Executes Oxlint, ESLint, Next.js typegen, and TypeScript validation (`tsc`).
3. **Backend API Integration**: Spawns PostgreSQL and Redis containers, applies Prisma migrations, verifies OpenAPI contract sync (`apps/web/src/api`), and runs backend unit and E2E tests.
4. **Frontend Web Build & Unit Tests**: Runs frontend unit tests and compiles the Next.js 16 production bundle.
5. **Docker Build Verification**: Builds `apps/api/Dockerfile` and `apps/web/Dockerfile`.
6. **CI Gate (`CI Pipeline Status Gate`)**: Enforces passing status across all checks and acts as the required upstream trigger for production CD.

---

## 4. Runtime Profiles & Mandatory Environment Variables

Both `apps/api` and `apps/web` fail fast at startup if any required environment variable is missing or invalid—there are no fallback credentials or URLs.

Because local development uses a single root `.env` file, **backend and frontend Sentry settings use strictly separate variable names** (`SENTRY_API_*` vs `NEXT_PUBLIC_SENTRY_*` / `SENTRY_WEB_DSN`) so frontend and backend logs never cross over into the wrong Sentry project.

### Runtime Profiles
Only two `NODE_ENV` values are supported (`development` and `production`). Demo sandbox behavior across both `apps/api` and `apps/web` is controlled solely at runtime via `DEMO_MODE` (`GET /auth/security-config` → `demoModeEnabled`):

| Profile | `NODE_ENV` | `DEMO_MODE` | Behavior |
| :--- | :--- | :--- | :--- |
| Local Development | `development` | `false` or `true` | Swagger enabled, verbose logs, optional demo showcase + local dev quick-fill |
| Standard Production | `production` | `false` | `/auth/demo-login` and demo simulation endpoints disabled (`403`); full external SMTP/SendGrid, Discord webhooks, and Turnstile active |
| Production Demo Showcase | `production` | `true` | Showcase persona login, Demo Dock, FIFO ticket cap (`DEMO_MAX_CUSTOM_TICKETS`), auto-sweeper, and isolated Email/Discord sandboxes enabled; external integration secrets locked |

### Backend Mandatory & Optional Variables (`apps/api`)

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
| `SENTRY_API_DSN` | Optional (`https://` URL) | Isolated Sentry DSN for `ticketsupport-api` (leave empty to disable backend Sentry) |
| `SENTRY_API_ENVIRONMENT` | Optional (defaults to `NODE_ENV`) | Sentry environment tag for backend events |
| `SENTRY_API_RELEASE` | Optional (defaults to `RENDER_GIT_COMMIT`) | Backend release tag override (canonical 40-char Git SHA) |
| `SENTRY_API_TRACES_SAMPLE_RATE` | Optional (`0`..`1`, defaults to `0.2` prod / `1.0` dev) | Backend performance trace sample rate |

External integration credentials (**SMTP**, **SendGrid**, **Discord Webhook**, and **Cloudflare Turnstile** Site/Secret Keys) are configured dynamically in **Admin > Operational Settings** and encrypted at rest in PostgreSQL (`system_settings`). Environment variables (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `SENDGRID_API_KEY`, `DISCORD_WEBHOOK_URL`) serve as fallback defaults when no database value is saved.

### Frontend Mandatory & Optional Variables (`apps/web`)

| Variable | Requirement | Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` or `production` | Build/runtime mode (set automatically by Vercel/Netlify) |
| `NEXT_PUBLIC_API_URL` | `/api-proxy` (Vercel/Netlify) or full `https://` URL | REST API base URL |
| `NEXT_PUBLIC_WS_URL` | Full `https://` Render URL (required when using `/api-proxy`) | Direct WSS origin for Socket.IO `/realtime` and default `/api-proxy` rewrite target |
| `API_PROXY_TARGET` | Optional full `https://` URL | Explicit override for the Next.js `/api-proxy/:path*` rewrite target (defaults to `NEXT_PUBLIC_WS_URL`) |
| `NEXT_PUBLIC_SITE_URL` | Optional full `https://` origin | Canonical SEO origin override for `robots.txt`, `sitemap.xml`, and OpenGraph tags (auto-resolved from `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` on Vercel or `URL` on Netlify) |
| `NEXT_PUBLIC_DEMO_MODE` | Optional (`true` / `false`) | First-paint demo UI hint until `GET /auth/security-config` resolves |
| `NEXT_PUBLIC_UPLOADS_ENABLED` | Optional (`true` / `false`) | First-paint attachment upload UI hint until `GET /auth/security-config` resolves |
| `NEXT_PUBLIC_SENTRY_DSN` | Optional (`https://` URL) | Isolated Sentry DSN for `ticketsupport-web` (leave empty to disable frontend Sentry) |
| `SENTRY_WEB_DSN` | Optional server-only (`https://` URL) | Optional Next.js SSR/Edge DSN override (defaults to `NEXT_PUBLIC_SENTRY_DSN`; never exposed to browser) |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | Optional (defaults to `VERCEL_ENV` → `NODE_ENV`) | Sentry environment tag for frontend events |
| `NEXT_PUBLIC_SENTRY_RELEASE` | Optional (defaults to `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA` → `VERCEL_GIT_COMMIT_SHA`) | Frontend release tag override (canonical 40-char Git SHA) |
| `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` | Optional (`0`..`1`, defaults to `0.2` prod / `1.0` dev) | Frontend performance trace sample rate |
| `SENTRY_ORG` / `SENTRY_PROJECT_WEB` / `SENTRY_AUTH_TOKEN` | Optional (build-time only on Vercel) | Enables build-time source map upload to Sentry (`sourcemaps.deleteSourcemapsAfterUpload: true`) |

Never place `JWT_SECRET`, `DATABASE_URL`, `REDIS_URL`, `SETTINGS_ENCRYPTION_KEY`, `ATTACHMENT_MASTER_KEY`, `S3_SECRET_KEY`, `SENTRY_API_DSN`, or `NEXT_PUBLIC_*`-prefixed secrets on Vercel or Netlify.

---

## 5. Step-by-Step Deployment: Render (Backend + Redis)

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
3. Render detects `render.yaml` and creates 2 resources in the same private network:
   - `ticketsupport-redis` (Key-Value/Redis, `ipAllowList: []` — internal VPC access only)
   - `ticketsupport-api` (Node.js Web Service with `branch: main`, `autoDeployTrigger: off`, running migrations, seeding, and `node --import ./dist/instrument.js dist/main.js`)
4. Click **Apply**.

### Step 3: Review Blueprint Prompt & Optional Environment Overrides in `ticketsupport-api`
When applying the Blueprint, Render prompts for **`DATABASE_URL`** and **`FRONTEND_URL`** (`sync: false`) and auto-generates `JWT_SECRET`, `SETTINGS_ENCRYPTION_KEY`, and `ATTACHMENT_MASTER_KEY`:
- `DATABASE_URL`: Your **Supabase** PostgreSQL Session Pooler URI (`postgresql://postgres.<project-ref>:<password>@aws-1-<region>.pooler.supabase.com:5432/postgres?sslmode=require`)
- `FRONTEND_URL`: `https://<your-project>.vercel.app` (no trailing slash)
- `CORS_ORIGIN`: Optional comma-separated list when supporting multiple frontend origins simultaneously (for example `https://<your-project>.vercel.app,https://<your-site>.netlify.app`). Note that `AuthController.validateCsrfOrigin()` checks exact origins forwarded through `/api-proxy`, so include any active Vercel production or preview origin that calls `/auth/refresh` or `/auth/logout`.
- Optional `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET_NAME`, `S3_REGION`: Default to `""` (uploads disabled); fill all five in `ticketsupport-api` > **Environment** whenever connecting Cloudflare R2 or S3 (Step 1).
- Optional Sentry observability: Set `SENTRY_API_DSN` to your **`ticketsupport-api`** Sentry DSN (`SENTRY_API_ENVIRONMENT=production`, `SENTRY_API_TRACES_SAMPLE_RATE=0.2`). Render automatically injects `RENDER_GIT_COMMIT` so backend events match the exact SHA release created by CD.
- `DEMO_MODE`: `"false"` for real production, or `"true"` for public portfolio showcase (automatically controls both API guardrails and frontend Demo UI—when `"true"`, external SMTP/SendGrid/Discord/Turnstile credentials are locked and deliveries route to the built-in Email & Discord Webhook sandboxes).
- `DEMO_MAX_CUSTOM_TICKETS` / `DEMO_SWEEP_TTL_MINUTES`: Showcase FIFO cap (default `25`) and stale record sweeper TTL in minutes (default `30`).
- `COOKIE_SAME_SITE`: `"lax"` (when using Vercel or Netlify `/api-proxy/*` rewrites; set `"none"` only if calling Render directly without `/api-proxy`).
- `COOKIE_SECURE`: `"true"`
- Optional outbound email & bot defense (`DEMO_MODE="false"`): Configure SMTP/SendGrid, Discord webhook URL, and production Cloudflare Turnstile keys (`0x4AAAAAAA...`, not Cloudflare's `1x...` test keys) in **Admin > Operational Settings** (encrypted at rest in PostgreSQL via `SETTINGS_ENCRYPTION_KEY`) or via env fallback (`SENDGRID_API_KEY`, `DISCORD_WEBHOOK_URL`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`). Note that Render free tier blocks outbound SMTP ports 465/587, so use HTTPS Web API integrations like SendGrid when hosting on Render free tier.

### Step 4: Configure Render Deploy Hook & Ensure Auto-Deploy is Off
1. Because `render.yaml` sets `autoDeployTrigger: off`, Render will **not** deploy directly on raw `main` pushes before CI finishes. For existing Render services provisioned before this change, verify in `ticketsupport-api` > **Settings** > **Build & Deploy** that **Auto-Deploy** is set to **Off** (or sync the Blueprint).
2. In Render `ticketsupport-api`, go to **Settings** > **Deploy Hook**.
3. Copy the URL (`https://api.render.com/deploy/srv-xxxx?key=yyyy`) and save it as GitHub Actions secret `RENDER_DEPLOY_HOOK_URL`.

---

## 6. Step-by-Step Deployment: Vercel (Primary Frontend)

### Step 1: Import Project & Configure Monorepo Root
1. Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repository.
2. In **Configure Project**:
   - **Root Directory**: `apps/web`
   - **Framework Preset**: `Next.js`
   - **Node.js Version** (Project Settings > **Build and Deployment**): `22.x`
3. Vercel automatically reads [`apps/web/vercel.json`](../apps/web/vercel.json), which:
   - Sets `"git": { "deploymentEnabled": { "main": false } }` so raw merges/pushes to `main` wait for CI and deploy via `VERCEL_DEPLOY_HOOK_URL`, while **PR Preview deployments** remain active for feature branches.
   - Installs dependencies from the monorepo root lockfile (`cd ../.. && npm ci`) so root workspace overrides stay intact.
   - Runs `npm run build` inside `apps/web`, where `next.config.ts` detects `VERCEL === "1"`, skips `output: "standalone"`, compiles the `/api-proxy/:path*` → `${NEXT_PUBLIC_WS_URL}/:path*` edge rewrite, and uploads source maps when `SENTRY_AUTH_TOKEN` is present.
   - Attaches strict `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy` headers alongside the dynamic `Content-Security-Policy` generated in `apps/web/src/proxy.ts`.

### Step 2: Set Vercel Environment Variables
In Vercel **Project Settings** > **Environment Variables**:
- **Required (Production & Preview)**:
  - `NEXT_PUBLIC_API_URL`: `/api-proxy`
  - `NEXT_PUBLIC_WS_URL`: `https://<your-render-service>.onrender.com` (no trailing slash)
  - `NEXT_PUBLIC_DEMO_MODE`: `true` (or `false`, first-paint UI hint only; `GET /auth/security-config` remains authoritative)
  - `NEXT_PUBLIC_UPLOADS_ENABLED`: `false` (or `true` if `S3_*` is configured on Render)
- **System Environment Variables**: Ensure **Automatically expose System Environment Variables** is enabled in Vercel **Project Settings > Environment Variables** so `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA` and `VERCEL_GIT_COMMIT_SHA` match the CI Sentry release SHA.
- **Optional Sentry Observability (`ticketsupport-web`)**:
  - `NEXT_PUBLIC_SENTRY_DSN`: DSN for the **`ticketsupport-web`** Sentry project
  - `NEXT_PUBLIC_SENTRY_ENVIRONMENT`: `production` (for Production scope) or omit to auto-use `VERCEL_ENV`
  - `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE`: `0.2`
  - `SENTRY_ORG`, `SENTRY_PROJECT_WEB`, `SENTRY_AUTH_TOKEN` *(optional build-time secrets to upload & delete private Next.js source maps)*
- *(Optional)* `NEXT_PUBLIC_SITE_URL`: Custom production domain (only needed if using a custom domain not already reflected in `VERCEL_PROJECT_PRODUCTION_URL`).

Routing REST traffic through `/api-proxy/*` makes auth cookies first-party (`SameSite=Lax; HttpOnly; Secure`) and ensures Safari, Brave, and incognito browsers do not drop refresh tokens.

### Step 3: Update Render Backend Origins
In Render `ticketsupport-api` > **Environment**:
1. Set `FRONTEND_URL` to `https://<your-project>.vercel.app` (or your custom domain).
2. If keeping the legacy Netlify site accessible, set `CORS_ORIGIN` to `https://<your-project>.vercel.app,https://<your-site>.netlify.app`.
3. Trigger a backend deploy so `resolveCorsOrigins()` and `AuthController.validateCsrfOrigin()` accept requests from Vercel.

### Step 4: Copy Vercel Deploy Hook for CD
1. In Vercel **Project Settings** > **Git** > **Deploy Hooks**, create a hook targeting `main`.
2. Copy the generated URL and save it as GitHub Actions secret `VERCEL_DEPLOY_HOOK_URL`.
3. Note: Vercel Deploy Hooks work even when `git.deploymentEnabled.main` is `false`.

### Step 5: Post-Deployment Verification Checklist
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

---

## 7. Sentry Observability (Isolated Two-Project Setup)

TicketSupport uses two separate Sentry projects so backend NestJS logs/errors and frontend Next.js logs/errors remain cleanly isolated even when sharing one root `.env` locally:

| Aspect | Backend (`apps/api`) | Frontend (`apps/web`) |
| :--- | :--- | :--- |
| **Sentry Project** | `ticketsupport-api` (Node.js / NestJS) | `ticketsupport-web` (Next.js) |
| **Initialization** | `apps/api/src/instrument.ts` (`--import ./dist/instrument.js`) + `SentryModule.forRoot()` | `src/instrumentation.ts`, `src/instrumentation-client.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts` |
| **Service Tag** | `service: ticketsupport-api` | `service: ticketsupport-web` + `runtime: client \| server \| edge` |
| **Release Scheme** | 40-char Git SHA (`SENTRY_API_RELEASE` or `RENDER_GIT_COMMIT`) | 40-char Git SHA (`NEXT_PUBLIC_SENTRY_RELEASE` or `VERCEL_GIT_COMMIT_SHA`) |
| **Error Scope** | 5xx `ApiExceptionFilter` exceptions + fatal bootstrap errors (4xx client errors suppressed); tagged with `traceId` & `requestId` | `error.tsx`, `global-error.tsx`, `onRequestError`, `onRouterTransitionStart` |
| **Tunnel / CSP** | Direct server-to-Sentry HTTPS | First-party `POST /monitoring` (`src/app/monitoring/route.ts` + `serveTunnelIntegration`) keeps `connect-src` strict without ad-blocker drops |
| **Span Filtering** | Drops `/health/live` and `/health/ready` | Drops `/api/health` |
| **Privacy & PII** | `dataCollection` flags disabled + `redactPii()` / `scrubInlinePii()` + opaque user `{ id }` & `user.role` only | `dataCollection` flags disabled + header/JWT/email scrubbing + opaque user `{ id }` & `user.role` only |

### Enabling GitHub Suspect Commits in Sentry
To let Sentry link regressions to the exact commit/PR that introduced them:
1. In Sentry, go to **Settings** > **Integrations** > **GitHub** and authorize access to your repository.
2. Ensure `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT_API`, and `SENTRY_PROJECT_WEB` are set in GitHub Actions so `.github/workflows/cd.yml` runs `getsentry/action-release@v3` with `fetch-depth: 0` after production health checks pass.

---

## 8. CI-Gated Continuous Deployment (CD Pipeline)

Workflow: `.github/workflows/cd.yml`

Production deployments on `main` are **strictly gated on CI success**—pushing or merging to `main` never triggers Render or Vercel directly:

1. **Pull Requests to `main`**:
   - `.github/workflows/ci.yml` runs lint, typecheck, OpenAPI/Orval contract sync, unit/E2E tests, Next.js build, and Docker checks.
   - Vercel creates a **Preview** deployment automatically for PR verification.
   - Render and Vercel production environments are untouched.
2. **Merge / Push to `main` (`workflow_run`)**:
   - `CI` runs on `main` and concludes with `CI Pipeline Status Gate`.
   - Only when `CI` finishes with `conclusion == 'success'` and `event == 'push'` on `main` does `.github/workflows/cd.yml` start.
   - `cd.yml` triggers `RENDER_DEPLOY_HOOK_URL` and `VERCEL_DEPLOY_HOOK_URL` in parallel (GHCR image builds are skipped on routine `main` merges for speed), waits 20s for propagation, polls `API_HEALTH_URL` and `WEB_HEALTH_URL`, and publishes the canonical SHA release to both Sentry projects.
3. **Versioned Release Tags (`v*.*.*`)**:
   - `git tag v1.0.0 && git push origin v1.0.0` verifies that `CI Pipeline Status Gate` already passed for that exact commit SHA, builds/pushes GHCR Docker images (`ticketsupport-api` and `ticketsupport-web`), triggers Render and Vercel deploy hooks, verifies health, and marks the Sentry release.
4. **Manual Trigger (`workflow_dispatch`)**:
   - Run via GitHub **Actions** > **CD** with toggles for `deploy_render`, `deploy_vercel`, `deploy_netlify` (default `false`), `publish_ghcr` (default `false`), and `dry_run`.

### One-Time Dashboard & Repository Setup Checklist
Complete these steps once in your provider dashboards and GitHub repository settings:

1. **GitHub Branch Protection (`main`)**: Require status check **`CI Pipeline Status Gate`** before merging PRs.
2. **GitHub `production` Environment (**Settings > Environments > New environment**)**:
   - Name it **`production`** (matches `environment: production` on the deploy, health-check, and Sentry release jobs in `.github/workflows/cd.yml`).
   - Restrict deployment branches and tags to **`main`** and **`v*.*.*`** (plus optional **Required reviewers** for manual promotion gates).
   - Store the CD secrets/variables below inside the **`production`** environment (or at the Repository level, which `production` inherits automatically).
   - *Note on Render-created environments*: Render's GitHub integration automatically creates `main - ticketsupport-api` and `main - ticketsupport-db` as deployment status markers. Do **not** store CD secrets inside them; you can safely delete `main - ticketsupport-db` (`main - ticketsupport-api` is recreated by Render whenever it posts a deployment status).
3. **Render (`ticketsupport-api`)**: Confirm **Auto-Deploy** is **Off** and copy the Deploy Hook URL.
4. **Vercel (`apps/web`)**: Confirm **System Environment Variables** are exposed and copy the `main` Deploy Hook URL (`git.deploymentEnabled.main: false` in `apps/web/vercel.json` handles the Git block automatically).
5. **GitHub Actions Secrets** (**`production` environment** or **Repository Secrets**):
   - `RENDER_DEPLOY_HOOK_URL`: Render backend deploy hook URL
   - `VERCEL_DEPLOY_HOOK_URL`: Vercel production deploy hook URL
   - `SENTRY_AUTH_TOKEN`: *(Optional)* Sentry Auth Token (`project:releases`, `org:read`) for CI release tracking & source maps
   - `NETLIFY_DEPLOY_HOOK_URL`: *(Optional)* Legacy paused Netlify build hook
6. **GitHub Actions Variables** (**`production` environment** or **Repository Variables**):
   - `API_HEALTH_URL`: `https://<your-render-service>.onrender.com/health/ready`
   - `WEB_HEALTH_URL`: `https://<your-project>.vercel.app/api/health`
   - `SENTRY_ORG`: *(Optional)* Your Sentry organization slug
   - `SENTRY_PROJECT_API`: *(Optional)* `ticketsupport-api`
   - `SENTRY_PROJECT_WEB`: *(Optional)* `ticketsupport-web`

---

## 9. Netlify (Fallback Frontend — Currently Paused)

Netlify (`ticketsupport-helpdesk`) is currently **Paused** (`Build status: Stopped` in Netlify **Project configuration > Developer settings > Build settings**), and `deploy-netlify` in `.github/workflows/cd.yml` is disabled on automatic `main` and tag pipelines (`deploy_netlify` defaults to `false` in `workflow_dispatch`).

[`netlify.toml`](../netlify.toml) remains preserved in the repository if you ever want to resume Netlify deploys:
1. Verify `netlify.toml` `[[redirects]]` points `/api-proxy/*` to your active Render service URL.
2. In Netlify **Developer settings > Build settings**, click **Start builds** to resume Git-triggered deploys.
3. Ensure `CORS_ORIGIN` on Render includes `https://<your-site>.netlify.app`.
4. Trigger a manual deploy from Netlify or GitHub **Actions > CD** with `deploy_netlify = true`.

---

## 10. Alternative: Self-Hosted VPS Deployment

For Ubuntu VPS hosts (DigitalOcean, Hetzner, AWS EC2):
1. Clone the repository onto the server.
2. Create a root `.env` from `.env.example` with all mandatory variables populated (including strong secrets for PostgreSQL, JWT, S3, `FRONTEND_URL`, and optional `SENTRY_API_DSN` / `NEXT_PUBLIC_SENTRY_DSN`).
3. Start the production stack:
   ```bash
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d
   ```
