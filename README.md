# TicketSupport

*Built by Darenz Jasper Hicap, 2026*

TicketSupport is a helpdesk platform that connects customers with IT support teams. It organizes incoming requests into trackable tickets with clear ownership, automated assignment, and transparent status updates.

![TicketSupport IT Service Desk Queue](docs/assets/it-service-desk-queue.jpg)

---

## Key Features

- **Live Ticket Queue**: View and filter active tickets by status, priority, and department. Support agents can claim open tickets with one click.
- **Fair Auto-Assignment**: Automatically assigns new tickets to available department specialists using round-robin distribution.
- **Real-Time Updates & Collision Detection**: Shows queue changes instantly and alerts agents when someone else is already viewing or typing on a ticket.
- **Philippine SLA Tracking**: Calculates response and resolution deadlines against Philippine working hours (`Asia/Manila`, Mon–Fri 8am–5pm), pausing on holidays, off-hours, and when waiting on customer info.
- **Profile Security & Verification**: Change email addresses or passwords safely using a 6-digit code sent to your inbox. Demo accounts are locked to prevent accidental changes.
- **Unified System Logs**: Central hub for administrators combining security audit trails, outbound email logs, and bounce reports in one place.
- **Smart Email Delivery, Debouncing & Online Suppression**: Coalesces rapid ticket updates over a 45-second BullMQ debounce window into multi-message digests, threads replies via `In-Reply-To`/`References` headers, suppresses redundant ticket-update emails when the recipient is already active online via WebSocket (logging them as `SUPPRESSED`), and retries transient failures up to 5 times while flagging hard bounces immediately.
- **Discord Webhook Notifications**: Sends ticket lifecycle alerts to Discord with thread-per-ticket routing, 10-second burst coalescing into digest embeds, optional PII redaction, and rate-limit retries.
- **Grouped In-App Notifications**: Coalesces rapid ticket messages into grouped notifications with live unread counts.
- **Smooth Layouts & Clean Scrollbars**: Floating scrollbars that don't shift content or stutter the screen when opening modals or drawers.
- **Server-Only Per-Object Attachment Sealing**: Downscales diagnostic screenshots on the client and seals/unseals objects server-side on S3/MinIO via HKDF-SHA256 (`TSENC2`) over authenticated TLS endpoints without shipping encryption keys in browser bundles.
- **Resilient Data Hydration & Connectivity Bar**: Splits workspace loading into fail-fast critical dependencies (`Promise.all`) and gracefully degraded auxiliary modules (`Promise.allSettled`) with `AbortController` cleanup, concurrency-limited attachment pools, standardized `http-status-codes` errors, and a live offline/slow-network banner with one-click reload.
- **Scalable Real-Time Sync, Caching & Health Probes**: Uses `@socket.io/redis-adapter` for multi-instance WebSocket scaling, fail-open Redis caching with event-driven eviction, DB-level ticket pagination and SQL aggregations, `X-Request-Id`/`X-Trace-Id` correlation, and `/health/live` + `/health/ready` probes.
- **Self-Service Deflection**: Recommends troubleshooting articles as customers type their ticket title to answer common questions before submission.
- **Customer Feedback (CSAT)**: Collects 1–5 star ratings on resolved tickets. Rated tickets are locked from reopening to maintain accurate records.
- **Customer Ticket Cancellation**: Customers can cancel open tickets anytime before work starts, closing the ticket cleanly and skipping surveys.
- **Bot Defense & Data Protection**: Protects sign-up and login forms with Cloudflare Turnstile challenges and prevents tampering with security logs at the database level.

---

## How It Works

```
Customer drafts ticket
   │
   ├─► Suggested KB articles solve issue? ──► Done (No ticket needed)
   │
   ▼
Ticket created & auto-assigned to specialist
   │
   ├─► SLA countdown starts (business hours only)
   ├─► BullMQ queues email notifications to staff
   │
   ▼
Agent investigates & resolves
   │
   ├─► Private internal notes for staff collaboration
   ├─► Reusable canned responses for quick customer replies
   │
   ▼
Resolution confirmed & CSAT rated
   │
   └─► Customer rates 1–5 stars ──► Ticket locked & archived
```

---

## Role Permissions

| Capability | Customer | Support Agent | Administrator |
|:---|:---:|:---:|:---:|
| Submit tickets & upload encrypted attachments | Yes | Yes | Yes |
| View & manage own submitted tickets | Yes | Yes | Yes |
| Cancel own open tickets | Yes | No | No |
| Reopen unrated resolved/closed tickets | Yes | No | No |
| Rate completed tickets (1–5 CSAT) | Yes | No | No |
| Access staff console (`/admin`) | No | Yes | Yes |
| Claim unassigned tickets & change status | No | Yes | Yes |
| Use canned responses in replies | No | Yes | Yes |
| Post private internal staff notes | No | Yes | Yes |
| View per-ticket email delivery status & retry | No | Yes | Yes |
| Manage canned response templates | No | No | Yes |
| View system logs (audit trail & email outbox) | No | No | Yes |
| Reassign tickets across agents | No | No | Yes |
| Manage knowledge base articles | No | No | Yes |
| Invite team members | No | No | Yes |
| Manage incident banners | No | No | Yes |
| Configure operational settings (SMTP, Discord, Turnstile) | No | No | Yes |
| Configure SLA policies & calendars | No | View Only | Yes |
| View reports & export ticket CSV | No | Yes | Yes |
| Set notification preferences (In-app / Email) | Yes | Yes | Yes |
| Update profile email & password via code | Yes | Yes | Yes |

---

## Tech Stack

This project is a monorepo managed with **Turborepo**:

- **Frontend (`apps/web`)**: Next.js 16 (React 19), Tailwind CSS v4, Framer Motion 12, TanStack Query v5, Zustand 5, Socket.IO Client, Orval, `http-status-codes`.
- **Backend (`apps/api`)**: NestJS 12 (Node ESM), Prisma ORM 7, PostgreSQL 16, BullMQ 5, Redis 7, Socket.IO (`@socket.io/redis-adapter`), Nodemailer, Cloudflare Turnstile, Zod, `http-status-codes`.
- **Storage**: MinIO / S3-compatible storage for encrypted attachments.
- **Testing**: Vitest 4, Supertest, Playwright MCP end-to-end stress testing.

---

## Quick Start

### 1. Prerequisites
- **Node.js**: v20 or higher
- **npm**: v10 or higher
- **Docker Desktop**: for PostgreSQL, Redis, and MinIO

### 2. Setup Environment
```bash
cp .env.example .env
```

### 3. Start Database, Redis & Storage
```bash
docker compose up -d
```

### 4. Install Dependencies & Seed
```bash
npm install
npm run db:setup
npm run codegen
```

### 5. Start Development Servers
```bash
npm run dev
```

- **Web App**: [http://localhost:3000](http://localhost:3000)
- **API Server**: [http://localhost:3001](http://localhost:3001)
- **Health Probes**: [http://localhost:3001/health/live](http://localhost:3001/health/live) & [http://localhost:3001/health/ready](http://localhost:3001/health/ready)
- **Swagger Docs**: [http://localhost:3001/api/docs](http://localhost:3001/api/docs)

### Default Test Accounts

| Role | Email | Password | URL |
|:---|:---|:---|:---|
| **Administrator** | `admin@ticketsupport.local` | `LocalDevAdminPassword123!` | `/admin` |
| **Support Agent** | `agent@ticketsupport.local` | `LocalDevAgentPassword123!` | `/admin` |
| **Customer** | `customer@ticketsupport.local` | `LocalDevCustomerPassword123!` | `/portal` |

### 6. Run Tests
```bash
# Unit & integration tests
npm test

# TypeScript checks
npm run typecheck

# Linting
npm run lint
```

---

## License

Proprietary, source-available license. The codebase is publicly viewable for portfolio demonstration and architectural review only. Commercial deployment, redistribution, or offering this software as a service is strictly reserved by the copyright holder (**Darenz Jasper Hicap**). See [LICENSE](LICENSE) for details.
