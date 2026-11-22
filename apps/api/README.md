# TicketSupport Backend API

The backend API service for TicketSupport, built with NestJS 12 and Prisma ORM 7. It handles ticket routing, SLA calculations, real-time WebSockets, transactional emails, and authentication.

---

## Core Capabilities

- **Automated Assignment & Ranked Deflection**: Routes new tickets to the least-loaded department specialist via round-robin dispatch and ranks knowledge base articles by keyword relevance to answer common questions before submission.
- **SLA Scheduling & Workflow Import**: Evaluates first-response and resolution targets every minute against configurable business calendars (`Asia/Manila` by default), pausing during off-hours, holidays, and customer wait states while supporting bulk schedule and policy imports.
- **Smart Email Outbox & Presence Suppression**: Batches rapid ticket updates over a 45-second window into threaded digest emails, skips sending when the recipient is actively viewing the ticket online, retries temporary failures up to 5 times while flagging hard bounces, and falls back to direct delivery if Redis is unavailable.
- **Discord Thread Alerts**: Delivers ticket updates into per-ticket Discord threads, combining rapid replies and status changes into summary cards with optional personal data masking and automatic rate-limit retries.
- **Demo Sandbox & Virtual Feeds**: Isolates public demo sessions with dedicated mode guards, one-click scenario simulations, automatic secret protection at rest, and in-memory virtual email and webhook feeds for credential-free testing.
- **Live Sync, Caching & Paginated Queues**: Broadcasts queue changes, typing presence, and grouped notifications across instances, serves paginated ticket and collection queries with cached report summaries, and attaches request and trace headers for cross-origin health and diagnostic checks.
- **Server-Side Attachment Protection**: Seals uploaded diagnostic files on the server before writing to S3/MinIO storage and streams unsealed previews only to authenticated viewers, keeping encryption keys off the client.
- **Role Scoping & Bot Defense**: Restricts operational settings, workflow imports, and system logs to administrators while allowing agents to triage queues, backed by Cloudflare Turnstile verification, 6-digit email codes, demo account locks, and tamper-proof audit logs.

---

## Interactive Documentation

- **Swagger UI**: [http://localhost:3001/api/docs](http://localhost:3001/api/docs)
- **OpenAPI JSON**: [http://localhost:3001/api-json](http://localhost:3001/api-json)
- **Health Probes**: [http://localhost:3001/health/live](http://localhost:3001/health/live) & [http://localhost:3001/health/ready](http://localhost:3001/health/ready)

---

## Tech Stack

| Layer | Tools |
|:---|:---|
| **Framework** | NestJS 12 (Node.js ESM) |
| **Database & ORM** | PostgreSQL 16, Prisma 7 |
| **Queues & Cache** | BullMQ 5, Redis 7, ioredis |
| **Real-Time** | Socket.IO (`@nestjs/websockets`, `@socket.io/redis-adapter`) |
| **Auth & Security** | Passport JWT, Cloudflare Turnstile, Helmet, `http-status-codes` |
| **Email** | Nodemailer (SMTP), SendGrid v3, Handlebars |
| **Storage SDK** | AWS SDK v3 S3 client (MinIO compatible) |
| **Validation** | Zod, nestjs-zod |
| **Testing** | Vitest 4, Supertest |

---

## Local Setup

### 1. Start Services
From the repository root, start PostgreSQL, Redis, and MinIO:
```bash
docker compose up -d
```

### 2. Setup Database & Seed
```bash
npm run db:setup
```

### 3. Start API Server
```bash
npm run start:dev --workspace=apps/api
```

The server starts on [http://localhost:3001](http://localhost:3001).

### 4. Run Tests
```bash
# Unit tests
npm test --workspace=apps/api

# End-to-end tests
npm run test:e2e --workspace=apps/api
```
