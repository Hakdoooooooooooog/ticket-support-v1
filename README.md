# TicketSupport

*Built by Darenz Jasper Hicap, 2026*

TicketSupport is a helpdesk platform that connects customers with IT support teams. It organizes incoming requests into trackable tickets with clear ownership, automated assignment, and transparent status updates.

![TicketSupport IT Service Desk Queue](docs/assets/it-service-desk-queue.jpg)

---

## Key Features

- **Live Ticket Queue**: View and filter active tickets by status, priority, and department. Support agents can claim open tickets with one click.
- **Fair Auto-Assignment**: Automatically assigns new tickets to available department specialists using round-robin distribution.
- **Real-Time Updates & Collision Detection**: Uses WebSockets to update queues instantly and show when another agent is already viewing or typing on a ticket.
- **Philippine SLA Tracking**: Calculates response and resolution deadlines against Philippine working hours (`Asia/Manila`, Mon–Fri 8am–5pm), pausing automatically on holidays, off-hours, and when waiting on customer info.
- **Asynchronous Email Outbox**: Queues notification emails via BullMQ with automatic retries (up to 5 attempts) and an admin log viewer with single-click retry.
- **Client-Side File Encryption**: Encrypts and compresses diagnostic screenshots in the browser before upload so sensitive data stays private.
- **Self-Service Deflection**: Searches knowledge base articles as customers type their ticket title to solve common questions before submission.
- **Customer Feedback (CSAT)**: Collects 1–5 star ratings on resolved tickets. Rated tickets are locked from reopening to maintain accurate records.
- **Customer Ticket Cancellation**: Customers can cancel open tickets anytime before work starts, closing the ticket cleanly and skipping surveys.
- **Resilient Rate Limiting & Auth Quota Isolation**: Tiered Redis throttler with dedicated auth buckets (`POST /auth/login`, `POST /auth/register`, `POST /auth/refresh`) isolated from general IP browsing traffic, supporting high-throughput authenticated sessions (600 req/min) without false 429 lockouts.
- **In-Flight Fetch Cancellation & AbortSignals**: Automatically aborts superseded HTTP requests via `AbortSignal` when users navigate between views, eliminating network traffic waste and state race conditions.
- **Zero-Stutter Stable Layout & WCAG Accessibility**: Built with `scrollbar-gutter: stable`, reference-counted scroll locking to eliminate layout jitter during modal/drawer transitions, and high-contrast WCAG AAA typography across light and dark modes.
- **Bot Defense & Security**: Protects auth forms with Cloudflare Turnstile challenges and locks critical audit logs at the database level.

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
| View global email delivery outbox & retry all | No | No | Yes |
| Reassign tickets across agents | No | No | Yes |
| Manage knowledge base articles | No | No | Yes |
| Invite team members | No | No | Yes |
| Manage incident banners | No | No | Yes |
| View security audit logs | No | No | Yes |
| Configure operational settings (SMTP, Turnstile) | No | No | Yes |
| Configure SLA policies & calendars | No | View Only | Yes |
| View reports & export ticket CSV | No | Yes | Yes |
| Set notification preferences (In-app / Email) | Yes | Yes | Yes |

---

## Tech Stack

This project is a monorepo managed with **Turborepo**:

- **Frontend (`apps/web`)**: Next.js 16 (React 19), Tailwind CSS v4, Framer Motion 12, TanStack Query v5, Zustand 5, Socket.IO Client, Orval.
- **Backend (`apps/api`)**: NestJS 12 (Node ESM), Prisma ORM 7, PostgreSQL 16, BullMQ 5, Redis 7, Socket.IO, Nodemailer, Cloudflare Turnstile, Zod.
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
