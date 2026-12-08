# TicketSupport

_Built by Darenz Jasper Hicap, 2026_

TicketSupport is a helpdesk platform that connects customers with IT support teams. It organizes incoming requests into trackable tickets with clear ownership, automated assignment, and transparent status updates.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/it-service-desk-queue-dark.jpg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/it-service-desk-queue-light.jpg">
  <img alt="TicketSupport IT Service Desk Queue" src="docs/assets/it-service-desk-queue.jpg">
</picture>

---

## Key Features

- **Live Ticket Queue & Triage**: Filter a unified paginated `Tickets` queue by status, priority, assignment scope (`All`, `Unassigned`, `Assigned to me`, `All assigned`), SLA risk (`At risk / Breached SLA`), or search terms, paired with a compact top-5 Dashboard `Needs attention` view, saved row counts, and a quick back-to-top jump. Color-coded ticket cards show 8-character short IDs, unread dots, collapsible long text, and recent replies before opening the detail drawer.
- **Fair Auto-Assignment & Workload Tracking**: Assigns new tickets to available department specialists via round-robin routing while keeping active agent workload counts and manual workspace sync timestamps updated across the dashboard and team view.
- **Real-Time Updates & Collision Detection**: Streams queue changes, status updates, and viewer or typing alerts live so agents avoid duplicate replies, while pausing background polling while the live connection is active.
- **Unified Lifecycle & SLA Progress**: Tracks first-response and resolution deadlines against business hours (`Asia/Manila` by default, pausing on holidays, off-hours, and customer wait states) inside a unified 4-stage lifecycle and SLA progress tracker with accurate outcome tags (`Resolved late`, `Cancelled by customer`), one-click schedule presets or JSON workflow import/export, and automatic browser timezone detection.
- **Self-Service Deflection & Workflow Safeguards**: Recommends ranked troubleshooting articles as customers type their ticket title, enforces active/burst/duplicate ticket caps, locks customer ticket priority post-submission, limits customer cancellation to pre-response open tickets and reopens to bounded 7-day windows (max 2, with a reason), and enforces staff resolution notes, handoff reasons, max 2 `NEEDS_INFO` pauses, and audited admin escalation overrides or force-closures.
- **Multi-Dimensional CSAT & Composite Agent Scoring**: Collects immutable 1–5 star ratings (`Overall` plus optional `Responsiveness`, `Communication`, and `Resolution quality` dimensions) on staff-assisted resolved tickets with mandatory written feedback on 1–2★ ratings, powering Bayesian CSAT, SLA adherence, first-pass resolution rate, composite agent scores, and role-scoped analytics reports.
- **Smart Email Delivery & Per-Ticket Logs**: Combines rapid ticket updates over a 45-second window into threaded digest emails, skips redundant emails when the recipient is already viewing the ticket online, flags hard bounces immediately while retrying temporary failures, and lets staff inspect or retry delivery from the ticket drawer.
- **Discord Thread Alerts**: Posts ticket updates into per-ticket Discord threads, grouping rapid messages into summary cards with optional personal data masking and automatic rate-limit retries.
- **Interactive Demo Sandbox**: Lets visitors switch between Customer, Support Agent, and Admin roles from a floating guide dock, follow an interactive walkthrough checklist, trigger simulated incidents or bounces, and inspect virtual email and webhook feeds without external accounts.
- **Protected Attachments**: Resizes diagnostic screenshots in the browser before upload and seals files on the server before storing them in S3/MinIO, keeping encryption keys off the client.
- **Unified System Logs & Operational Controls**: Brings immutable security audit trails, outbound email outbox logs, and template customization with live single- and multi-message previews into one admin view.
- **Profile Security & Bot Defense**: Protects sign-in and registration with Cloudflare Turnstile and email verification codes, requires a 6-digit inbox code for email or password changes, and locks demo accounts against credential edits.
- **Resilient Workspace & Layout Comfort**: Loads core queues first so slow secondary widgets never block the screen, surfaces a connection banner with one-click recovery on unstable networks, and uses floating scrollbars with flicker-free theme loading.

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
   └─► Customer submits 1–5 star CSAT ──► Rating locked & archived
```

---

## Role Permissions

| Capability                                                     | Customer | Support Agent | Administrator |
| :------------------------------------------------------------- | :------: | :-----------: | :-----------: |
| Submit tickets & upload protected attachments                  |    ✓     |       ✗       |       ✓       |
| View & manage own submitted tickets                            |    ✓     |       ✗       |       ✓       |
| Cancel own open tickets (before first staff response)          |    ✓     |       ✗       |       ✗       |
| Reopen unrated resolved tickets (within 7 days, max 2)         |    ✓     |       ✗       |       ✗       |
| Rate staff-assisted resolved tickets (multi-dimensional CSAT)  |    ✓     |       ✗       |       ✗       |
| Access staff console (`/admin`) & unified `Tickets` queue      |    ✗     |       ✓       |       ✓       |
| Claim unassigned tickets & update active status                |    ✗     |       ✓       |       ✓       |
| Use canned responses in replies                                |    ✗     |       ✓       |       ✓       |
| Post private internal staff notes                              |    ✗     |       ✓       |       ✓       |
| View per-ticket email delivery status & retry                  |    ✗     |       ✓       |       ✓       |
| Manage canned response templates                               |    ✗     |       ✗       |       ✓       |
| View & filter system logs (audit trail & email outbox)         |    ✗     |       ✗       |       ✓       |
| Reassign tickets, override escalations & force-close           |    ✗     |       ✗       |       ✓       |
| Manage knowledge base articles                                 |    ✗     |       ✗       |       ✓       |
| Invite team members                                            |    ✗     |       ✗       |       ✓       |
| Manage incident banners                                        |    ✗     |       ✗       |       ✓       |
| Configure operational settings (SMTP, Discord, Turnstile, caps)|    ✗     |       ✗       |       ✓       |
| Configure SLA policies, calendars & workflow presets           |    ✗     |   View Only   |       ✓       |
| View performance reports (scoped for agents; full for admins)  |    ✗     |       ✓       |       ✓       |
| Export ticket & performance reports (CSV)                      |    ✗     |       ✗       |       ✓       |
| Set notification preferences (In-app / Email)                  |    ✓     |       ✓       |       ✓       |
| Update profile email & password via code                       |    ✓     |       ✓       |       ✓       |

---

## Tech Stack

This project is a monorepo managed with **Turborepo**:

- **Frontend (`apps/web`)**: Next.js 16 (React 19), Tailwind CSS v4, Framer Motion 12, TanStack Query v5, Zustand 5, Socket.IO Client, Orval, `http-status-codes`.
- **Backend (`apps/api`)**: NestJS 12 (Node ESM), Prisma ORM 7, Supabase PostgreSQL, BullMQ 5, Redis 7, Socket.IO (`@socket.io/redis-adapter`), Nodemailer, Cloudflare Turnstile, Zod, `http-status-codes`.
- **Storage**: MinIO / S3-compatible storage for encrypted attachments.
- **Testing**: Vitest 4, Supertest, Playwright MCP end-to-end stress testing.

---

## Quick Start

### 1. Prerequisites

- **Node.js**: v20 or higher
- **npm**: v10 or higher
- **Docker Desktop**: for Redis and MinIO (plus optional local PostgreSQL fallback via `--profile local-db`)
- **Supabase Project**: managed PostgreSQL database (`DATABASE_URL` in root `.env`)

### 2. Setup Environment

```bash
cp .env.example .env
```

Set `DATABASE_URL` in `.env` to your Supabase PostgreSQL Session Pooler URI (with `?sslmode=require`).

### 3. Start Redis & Storage

```bash
docker compose up -d
```

*(Pass `--profile local-db` if you ever want to spin up the local PostgreSQL container instead of Supabase.)*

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

| Role              | Email                          | Password                       | URL       |
| :---------------- | :----------------------------- | :----------------------------- | :-------- |
| **Administrator** | `admin@ticketsupport.local`    | `LocalDevAdminPassword123!`    | `/admin`  |
| **Support Agent** | `agent@ticketsupport.local`    | `LocalDevAgentPassword123!`    | `/admin`  |
| **Customer**      | `customer@ticketsupport.local` | `LocalDevCustomerPassword123!` | `/portal` |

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

Licensed under the **PolyForm Noncommercial License 1.0.0** (`PolyForm-Noncommercial-1.0.0`). You may view, study, and evaluate this codebase for noncommercial, educational, and portfolio review purposes, while all commercial rights remain reserved by the author. See [LICENSE](LICENSE) for full terms.
