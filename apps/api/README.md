# TicketSupport Backend API

The backend API service for TicketSupport, built with NestJS 12 and Prisma ORM 7. It handles ticket routing, SLA calculations, real-time WebSockets, transactional emails, and authentication.

---

## Core Capabilities

- **Automated Round-Robin Routing**: Distributes incoming tickets to available department specialists without manual triage.
- **Philippine SLA Engine**: Evaluates response and resolution deadlines every minute against Philippine business hours (`Asia/Manila`, Mon–Fri 8am–5pm), automatically pausing during off-hours, public holidays, and `NEEDS_INFO` states.
- **BullMQ Email Outbox Pipeline**: Queues outbound emails in Redis (`email-delivery`) with 45-second debounce/coalescing for rapid ticket updates into multi-message digests, RFC `In-Reply-To`/`References` threading, Socket.IO online presence suppression (`SUPPRESSED` when active online), exponential backoff retries (up to 5 attempts), hard-bounce classification, and direct in-process fallback if Redis is unreachable.
- **Discord Webhook Integration**: Queues ticket lifecycle alerts to Discord (`discord-delivery`) with thread-per-ticket support, 10-second burst coalescing into multi-message digest embeds, 5-second status/assignment debouncing, optional PII redaction, and 429 rate-limit backoff.
- **Real-Time WebSockets & Horizontal Scaling**: Pushes live queue updates, status transitions, collision alerts, cluster-wide online presence (`@socket.io/redis-adapter` + `fetchSockets()`), and grouped notifications via Socket.IO.
- **Fail-Open Redis Caching & Database Scaling**: Caches hot read endpoints (`reports:summary`, `incident-banners:active`) with event-driven `Promise.allSettled` eviction, computes report KPIs via SQL `groupBy`/`count` aggregations, and serves paginated ticket queries (`GET /tickets?page&limit`, `GET /tickets/paginated`).
- **Standardized Error Handling & Observability**: Normalizes HTTP and Prisma exceptions via `ApiExceptionFilter` (`http-status-codes`, `X-Trace-Id`, PII/secret scrubbing), propagates `X-Request-Id` headers, and exposes `/health/live` and `/health/ready` dependency probes.
- **Per-Object HKDF Attachment Sealing**: Derives scoped AES-256-GCM keys per `storageKey` (`TSENC2`) for server-sealed S3 uploads and unsealed TLS streaming (`/tickets/attachments/upload-sealed`, `/tickets/attachments/unseal`).
- **Role-Based Guards**: Restricts administrative tools (operational settings, outbox logs, invite codes) strictly to `ADMIN` while allowing `AGENT`s to triage tickets and post notes.
- **Security & Bot Protection**: Validates Cloudflare Turnstile tokens on registration and login, enforces 6-digit email OTPs on signup, and uses PostgreSQL triggers to lock audit logs permanently.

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
