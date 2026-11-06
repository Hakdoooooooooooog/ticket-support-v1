# TicketSupport Platform

TicketSupport is an enterprise IT service desk and incident triage platform. It provides dedicated, role-scoped workspaces for customer support requests and IT engineering operations—featuring real-time push updates, client-side zero-knowledge encrypted attachments, database-backed ticket deflection, and automated dispatch.

---

## Core Purpose & Architecture

- **End-to-End Incident Lifecycle**: Structured triage from customer ticket submission to automated round-robin assignment, staff resolution notes, internal collaboration, and customer CSAT reviews.
- **Proactive Ticket Deflection**: Reduces support load by matching incoming inquiries against self-service knowledge base articles in real time before submission.
- **Zero-Knowledge Security**: Diagnostic attachments and screenshots are compressed and encrypted client-side (AES-GCM 256-bit) before transmission.
- **Real-Time WebSockets & Collision Avoidance**: Bidirectional Socket.IO events keep ticket queues, notifications, outage banners, typing indicators, and concurrent agent presence synchronized without polling.
- **Database-Level Immutability**: Critical audit records are protected by PostgreSQL triggers that reject unauthorized updates or deletions.
- **Bot Defense & Anti-Abuse**: Cloudflare Turnstile verification with single-use replay protection, remote IP binding, and action context verification across all authentication entry points.
- **Deferred Staged Registration**: 15-minute isolated staging lifecycle (`StagedRegistration`) guaranteeing unverified emails never persist in production user records or leave unverified orphan data.
- **Dual-Engine Outbound Email & Live Customization**: Flexible dispatch through standard SMTP or SendGrid Web API v3, featuring a master delivery toggle, battle-tested Handlebars compilation, `sanitize-html` security, and in-app live Desktop/Mobile previewing.
- **Categorized Operational Management**: Centralized administrative console partitioned into focused category workspaces (Operational Rules, External Integrations, Email Templates & Layouts) with unified dirty tracking and atomic saves.

---

## Key Features

- **Outbound Email Delivery Master Toggle & Safety Interceptor**: Instant delivery toggle in Admin Settings (`smtpEnabled`). When paused, notifications, verification codes, and password resets safely divert to console fallbacks without failing authentication or accumulating external bounce penalties. Direct diagnostic testing enforces safety checks and requires active delivery.
- **Enterprise Templatable Email Builder & Live Preview**: Complete customizable template engine for all 4 core transactional emails (`TEST_DELIVERY`, `VERIFICATION_CODE`, `PASSWORD_RESET`, `STAFF_INVITE`). Powered by Handlebars, strict HTML sanitization via `sanitize-html`, and CSS inlining via `juice` for bulletproof cross-client rendering. Includes customizable subject lines, headlines, body copy with dynamic variable token chips, brand accent colors, and footer notices with real-time debounced Desktop (580px) and Mobile (360px) preview mockups.
- **Categorized Operational Settings & Unified Save Dock**: Clean tabbed layout separating **Operational Rules** (workload & SLAs), **External Integrations** (SMTP, Turnstile, Discord), and **Email Templates & Layouts**. Features persistent header save status, tab-level dirty badges, an animated floating bottom dock, and a 3-state save confirmation loop (`Settings Saved!`).
- **Cloudflare Turnstile Bot Protection**: Managed invisible and interactive bot challenge gate guarding customer registration, login, and forgot-password endpoints against automated credential stuffing and spam. Employs single-use token replay guards, remote IP binding, action validation, auto-reset on submission errors, and seamless development bypass for local seed accounts (`@ticketsupport.local`).
- **Deferred Staged Registration & OTP Verification**: Staged registration architecture where customer accounts remain in a dedicated `StagedRegistration` table (15-minute TTL) until 6-digit email confirmation codes are verified. Verification codes are secured via keyed HMAC-SHA256 hashes (`${email}:${purpose}:${code}`) to prevent rainbow table attacks, protected by 5-attempt brute-force throttling, 60-second anti-bombing cooldown timers, domain typo assistance (`@gmial.com` -> `@gmail.com`), disposable domain filtering, and smart login redirection.
- **Multi-Provider Email Delivery (SendGrid v3 & Outbound SMTP)**: Robust email delivery service configurable dynamically in Admin Settings. Supports SendGrid Web API v3 (`https://api.sendgrid.com/v3/mail/send`) with SendGrid Dynamic Templates (`template_id: d-...`), automatic Handlebars dynamic data interpolation (`fullName`, `code`, `expiresInMinutes`, `role`, `inviteCode`, `inviteUrl`, `invitedBy`), built-in styled HTML fallbacks, strict RFC-5322 sender validation, write-only credential redaction, and an administrative test email dispatch tester.
- **Real-Time WebSockets & Collision Avoidance**: Bidirectional Socket.IO communication replaces SSE with live queue sync, ticket typing indicators, and concurrent agent viewing alerts to prevent duplicate triage.
- **Operational Settings & Dispatch**: Admin-configurable operating hours, next-window SLA deferrals, and least-loaded agent auto-assignment with workload capacity limits.
- **Discord Webhook Alerts**: Outbound incident notifications and SLA breach warnings dispatched to Discord channels with thread tracking and rate-limit retry backoff.
- **Interactive Lightbox & Debounced Search**: Full-screen attachment viewer with zoom, rotation, pan-drag, and double-click reset, paired with debounced search filters across all views.
- **Logging Privacy Safeguards**: Automatic PII/SPII redaction and encrypted image payload truncation in API logs to eliminate log bloat and protect sensitive data.
- **Role-Based Workspaces**: Customer Portal (`/portal`) for submitting tickets and tracking resolutions; IT Service Desk Console (`/admin`) for queue triage, workload balancing, and SLA tracking.
- **Staff-Only Internal Notes**: Private collaboration notes on tickets exclusively visible to support engineers and administrators. Internal notes are filtered at the database query level for customers and do not reset SLA response timers.
- **Immutable Audit Trail & Retention**: System-wide audit logging tracks ticket lifecycle events, authentication anomalies, and administrative mutations. An explicit PostgreSQL trigger (`protect_audit_logs()`) prevents unauthorized modifications or deletions, with configurable retention policies and sensitive PII/credential sanitization.
- **Configurable SLA Policies & Philippine Calendars**: Tiered SLA targets (First Response & Resolution) configured per priority and department. Business hours are calculated against the Philippine Standard Time calendar (`Asia/Manila`, UTC+8, Mon–Fri 08:00–12:00 & 13:00–17:00) with automatic suspension during official 2026 Philippine public holidays (Proclamation No. 1006). Timers automatically pause when a ticket enters `NEEDS_INFO` and resume when the customer responds.
- **Automated SLA Sweeper & Alerting**: A background cron sweeper evaluates active tickets every minute, triggering warnings at 75% elapsed duration and breach notifications to assignees and administrators via real-time WebSocket events.
- **Automated Routing & Escalation**: Fair round-robin assignment across active engineers and automated urgency escalation for high-severity incidents.
- **Self-Service Knowledge Base**: Full editorial lifecycle (`DRAFT`, `PUBLISHED`, `ARCHIVED`) with customer feedback voting and deflection analytics.
- **Dual-Token Authentication**: In-memory JWT access tokens, rotating HTTP-only refresh cookies with token family reuse detection, and invite-only staff provisioning.
- **Reporting & Analytics**: Real-time KPI dashboards, interactive 5-star customer satisfaction (CSAT) ratings, agent leaderboards, and RFC 4180 CSV exports.
- **Global Incident Banners**: Live broadcast banners for ongoing service disruptions and scheduled maintenance.
- **Canned Responses**: Pre-built troubleshooting templates embedded in the resolution note composer with dynamic placeholder interpolation (`{{customer_name}}`, `{{ticket_id}}`, `{{ticket_title}}`, `{{agent_name}}`).
- **Physics-Based Exit Animations & Cached Transitions**: Framer Motion (`<AnimatePresence>`) exit cycles across all modals, drawers, popovers, accordions, and alerts, combined with cached exit state protocols preventing visual DOM unmount blanking.
- **Session & Notification State Synchronization**: Tab-scoped session isolation, automated unread badge count synchronization, and proactive notification fetching on navigation.
- **Edge Route Protection**: Server-side route guarding with instant redirection for unauthenticated visitors and pre-paint theme hydration.

---

## Technology Stack

| Layer | Technologies |
|:---|:---|
| **Frontend** | Next.js 16 (App Router, Turbopack, React 19), Tailwind CSS v4, Framer Motion 12, TanStack Query v5, Socket.IO Client, `@marsidev/react-turnstile`, Orval, Zustand, Radix UI, Lucide Icons |
| **Backend** | NestJS 12 (Node.js ESM), Socket.IO (@nestjs/websockets), Passport JWT, Prisma ORM 7 (`@prisma/adapter-pg`), Handlebars, `sanitize-html`, `juice`, AWS SDK v3, SendGrid Web API v3, Cloudflare Turnstile API, `@nestjs/throttler`, `@nestjs/schedule`, Zod |
| **Database & Cache** | PostgreSQL 16, Redis 7 (rate limiting & cache) |
| **Object Storage** | S3 / MinIO (`pgsty/silo`) for encrypted diagnostic attachments |
| **Tooling & Monorepo** | Turborepo, Docker Compose, Orval OpenAPI code generator |
| **Testing & Quality** | Vitest 4, Supertest, ESLint 9, Oxlint, strict TypeScript |

---

## Monorepo Structure

```
TicketSupport/
├── apps/
│   ├── web/                 # Next.js frontend (Customer Portal, Admin Console, Edge Proxy)
│   └── api/                 # NestJS backend API (Auth, Tickets, SLA, Audit, WebSockets, KB, Settings, Reports)
├── docker-compose.yml       # Local container services (PostgreSQL 16, Redis 7, MinIO/S3)
├── turbo.json               # Turborepo task pipeline configuration
└── AGENTS.md                # Repository engineering standards & branch protection rules
```

---

## Role Permissions Matrix

| Capability | Customer | Agent | Admin |
|:---|:---:|:---:|:---:|
| Submit support tickets & attach encrypted files | ✓ | ✓ | ✓ |
| View & manage own submitted tickets | ✓ | ✓ | ✓ |
| Submit ticket follow-up replies & extra files | ✓ | — | — |
| Rate resolved tickets (1–5 Star CSAT) | ✓ | — | — |
| Access IT Service Desk Console (`/admin`) | — | ✓ | ✓ |
| Claim unassigned tickets & update statuses | — | ✓ | ✓ |
| Trigger automated round-robin assignment | — | ✓ | ✓ |
| Post public resolution notes with canned responses | — | ✓ | ✓ |
| Post staff-only internal notes | — | ✓ | ✓ |
| Reassign tickets across engineers | — | — | ✓ |
| Publish, archive, or delete Knowledge Base articles | — | — | ✓ |
| Generate staff invitations (Agent / Admin) | — | — | ✓ |
| Manage global incident & outage banners | — | — | ✓ |
| View & filter security audit logs | — | — | ✓ |
| Configure audit log retention policies | — | — | ✓ |
| Configure operational settings, email delivery & Turnstile bot defense | — | — | ✓ |
| View & configure SLA policies & business calendars | — | View | ✓ |
| Access executive reports & export CSV data | — | ✓ | ✓ |

---

## Environment Configuration

Copy the sample environment file to `.env`:

```bash
cp .env.example .env
```

Key environment configurations include:

| Variable | Description | Default / Example |
|:---|:---|:---|
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://postgres:postgres@localhost:5432/ticketsupport?schema=public` |
| `REDIS_URL` | Redis instance for rate limiting | `redis://localhost:6379` |
| `JWT_SECRET` | Secret key for signing access tokens (min 32 chars) | Random 32+ character string |
| `S3_ENDPOINT` | Object storage endpoint for attachments | `http://localhost:9000` (MinIO) |
| `NEXT_PUBLIC_API_URL` | Backend API URL for frontend client | `http://localhost:3001` |
| `NEXT_PUBLIC_ATTACHMENT_KEY` | Client transit encryption key for files | 32-character AES key |
| `DISCORD_WEBHOOK_URL` | Optional fallback webhook URL for outbound alerts | `https://discord.com/api/webhooks/...` |
| `TURNSTILE_SITE_KEY` | Public Cloudflare Turnstile site key | `1x00000000000000000000AA` (test key) |
| `TURNSTILE_SECRET_KEY` | Secret Cloudflare Turnstile key for server validation | `1x0000000000000000000000000000000AA` (test key) |
| `SENDGRID_API_KEY` | SendGrid Web API v3 key (`SG.xxx`) for transactional emails | `SG.your_api_key_here` |
| `SMTP_HOST` | Fallback outbound SMTP server host | `smtp.sendgrid.net` / `smtp.mailgun.org` |
| `SMTP_PORT` | Outbound SMTP server port | `587` |
| `SMTP_USER` | Outbound SMTP authentication username | `apikey` / `postmaster@domain.com` |
| `SMTP_PASS` | Outbound SMTP authentication password | Password or SendGrid API token |
| `SMTP_FROM` | Sender display name and address | `TicketSupport <no-reply@domain.com>` |

---

## API Documentation (Swagger)

All REST API endpoints, request schemas, DTOs, and error responses are documented interactively:

- **Swagger UI**: [http://localhost:3001/api/docs](http://localhost:3001/api/docs)
- **OpenAPI 3.1 Spec**: [http://localhost:3001/api-json](http://localhost:3001/api-json)

---

## Quick Start

### 1. Prerequisites
- **Node.js**: v20+ & **npm**: v10+
- **Docker Desktop**: for PostgreSQL 16, Redis 7, and MinIO/S3

### 2. Environment & Services
```bash
# Copy environment configuration
cp .env.example .env

# Start database, cache, and object storage containers
docker compose up -d
```

### 3. Setup & Database Seeding
```bash
# Install dependencies across monorepo
npm install

# Run database migrations and seed default dev accounts, Philippine calendar, and default SLAs
npm run db:setup

# (Optional) Standalone database commands:
# npm run db:migrate       # Apply pending migrations (prisma migrate deploy)
# npm run db:migrate:dev   # Create and apply migrations in development (prisma migrate dev)
# npm run db:seed          # Seed/upsert dev accounts, Philippine calendar, and SLA policies

# Generate typed API client hooks (Orval + TanStack Query v5)
npm run codegen
```

### 4. Run Development Servers
```bash
npm run dev
```

- **Frontend Web App**: [http://localhost:3000](http://localhost:3000)
- **Backend API**: [http://localhost:3001](http://localhost:3001)
- **Swagger OpenAPI Docs**: [http://localhost:3001/api/docs](http://localhost:3001/api/docs)

### 5. Running Tests
```bash
# Run all unit and integration test suites across monorepo
npm test

# Typecheck and lint validation
npm run typecheck
npm run lint
```
