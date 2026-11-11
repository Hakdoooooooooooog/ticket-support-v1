# Deployment & CI/CD Guide

This guide details the continuous integration, continuous delivery, and production deployment architecture for the **TicketSupport** monorepo.

---

## 1. Architecture Overview

- **Frontend (`apps/web`)**: Next.js 16 standalone web application hosted on **Netlify**.
- **Backend API (`apps/api`)**: NestJS backend running in Docker on **Render**.
- **Database & Queue**: Managed PostgreSQL 16 and Redis on Render (declared in `render.yaml`).
- **Container Registry**: **GitHub Container Registry (GHCR)** at `ghcr.io/<owner>/ticketsupport-api` and `ghcr.io/<owner>/ticketsupport-web`.
- **Local Guardrails**: **Husky v9**, **lint-staged**, and **Commitlint** enforcing Conventional Commits and branch protection.

---

## 2. Local Quality Gates (Husky)

Husky automates checks before code leaves your machine:

| Hook | Command | Purpose |
| :--- | :--- | :--- |
| `pre-commit` | `npx lint-staged` | Runs `oxlint` on `apps/api` and `eslint` on `apps/web` for staged files only. |
| `commit-msg` | `npx --no -- commitlint --edit "$1"` | Validates commit message matches Conventional Commits (`feat:`, `fix:`, `chore:`, etc.). |
| `pre-push` | `.husky/pre-push` | Blocks direct pushes to `main` and verifies `npm run typecheck`. |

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
3. **Backend API Integration**: Spawns isolated PostgreSQL and Redis service containers, deploys Prisma migrations, verifies OpenAPI drift (`apps/web/src/api`), and runs backend unit and E2E tests.
4. **Frontend Web Build & Unit Tests**: Executes frontend unit tests and builds the Next.js production bundle.
5. **Docker Build Verification**: Runs `docker build` on `apps/api/Dockerfile` and `apps/web/Dockerfile` to guarantee images remain valid.
6. **CI Gate**: Aggregates all results and enforces passing status.

---

## 4. Continuous Deployment (CD Pipeline)

Workflow: `.github/workflows/cd.yml`

### Triggers
- **Release Tags**: Pushing a tag matching `v*.*.*` (e.g., `git tag v1.0.0 && git push origin v1.0.0`).
- **Manual Trigger**: Via the **Actions** tab on GitHub (`workflow_dispatch`).

### Workflow Steps
1. **Build & Push to GHCR**:
   - Builds production Docker images for both `api` and `web`.
   - Tags with the release version, `latest`, and Git commit SHA.
   - Pushes to GitHub Packages (`ghcr.io`) with Docker Buildx layer caching.
2. **Deploy to Render (Backend)**:
   - If `RENDER_DEPLOY_HOOK_URL` secret is defined, triggers Render's instant deployment webhook.
   - If unconfigured, logs a clear step summary and completes without failure.
3. **Deploy to Netlify (Frontend)**:
   - If `NETLIFY_DEPLOY_HOOK_URL` secret is defined, triggers Netlify's build webhook.
   - If unconfigured, logs a clear step summary and completes without failure.

---

## 5. Setting up Render (Backend)

Render hosts the NestJS API with managed PostgreSQL and Redis via the included `render.yaml` Blueprint.

### Step 1: Create Blueprint on Render
1. Go to [dashboard.render.com](https://dashboard.render.com) and click **New +** > **Blueprint**.
2. Connect your `TicketSupport` GitHub repository.
3. Render detects `render.yaml` and lists the 3 resources:
   - Web service: `ticketsupport-api` (Docker runtime)
   - PostgreSQL: `ticketsupport-db`
   - Redis: `ticketsupport-redis`
4. Click **Apply**.

### Step 2: Configure Environment Variables in Render
In the `ticketsupport-api` service settings:
- `CORS_ORIGIN`: Your Netlify URL (e.g. `https://ticketsupport.netlify.app`).
- `S3_BUCKET_NAME`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`: S3 storage credentials.

### Step 3: Get Render Deploy Hook URL
1. In your Render service, go to **Settings** > **Deploy Hook**.
2. Copy the URL (format: `https://api.render.com/deploy/srv-xxxx?key=yyyy`).
3. Add this secret in your GitHub repository:
   - **Settings** > **Secrets and variables** > **Actions** > **New repository secret**
   - Name: `RENDER_DEPLOY_HOOK_URL`
   - Value: `https://api.render.com/deploy/srv-xxxx?key=yyyy`

---

## 6. Setting up Netlify (Frontend)

Netlify hosts the Next.js 16 frontend configured via `netlify.toml`.

### Step 1: Import Project to Netlify
1. Go to [app.netlify.com](https://app.netlify.com) and click **Add new site** > **Import an existing project**.
2. Select your GitHub repository.
3. Netlify will auto-detect settings from `netlify.toml`:
   - Base directory: `apps/web`
   - Build command: `npm run build`
   - Publish directory: `apps/web/.next`
4. Add the build environment variables:
   - `NEXT_PUBLIC_API_URL`: Your Render backend URL (e.g. `https://ticketsupport-api.onrender.com`).
   - `NEXT_PUBLIC_ATTACHMENT_KEY`: Transit encryption key (32 characters).
   - `JWT_SECRET`: Same secret configured in your backend.

### Step 2: Get Netlify Build Hook URL
1. In your Netlify site, go to **Site configuration** > **Build & deploy** > **Continuous deployment** > **Build hooks**.
2. Click **Add build hook**, give it a name (e.g., `GitHub Actions CD Release`), and select the `main` branch.
3. Copy the generated Webhook URL.
4. Add this secret in your GitHub repository:
   - **Settings** > **Secrets and variables** > **Actions** > **New repository secret**
   - Name: `NETLIFY_DEPLOY_HOOK_URL`
   - Value: `https://api.netlify.com/build_hooks/xxxx`

---

## 7. Alternative: Self-Hosted VPS Deployment

If you ever wish to host on an Ubuntu VPS (DigitalOcean, Hetzner, AWS EC2):
1. Clone the repository on the server.
2. Create `.env` based on `.env.example`.
3. Run the production compose stack:
   ```bash
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d
   ```
