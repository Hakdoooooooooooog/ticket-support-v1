# TicketSupport API Backend

The TicketSupport API is a NestJS enterprise backend powering authentication, ticket lifecycle state machines, staff invitations, in-app notifications, real-time push streams, and customer satisfaction tracking.

---

## Core Purpose

- **Zero-Knowledge Architecture**: Secure pre-signed URL issuance and streaming endpoints for client-encrypted attachments.
- **Fair Workload Balancing**: Automated round-robin dispatch matching incoming incidents with active engineers by department.
- **Deflection & Self-Service**: Database-backed knowledge base management with keyword deflection analytics.
- **Real-Time Push Stream**: Low-latency Socket.IO bidirectional WebSockets for instant queue updates, collision alerts, and notifications.
- **Bot Defense & Anti-Abuse**: Cloudflare Turnstile verification with single-use replay protection, remote IP binding, and action context validation.
- **Deferred Staged Registration**: 15-minute isolated staging lifecycle (`StagedRegistration`) guaranteeing unverified emails never persist in production user records or leave unverified orphan data.
- **Multi-Provider Email Delivery**: Flexible transactional dispatch via SendGrid Web API v3 (Dynamic Templates) and standard Outbound SMTP.

---

## Technology Stack

| Layer | Technologies |
|:---|:---|
| **Framework** | NestJS 12 (Node.js ESM) |
| **Authentication & Crypto** | Passport JWT, rotating refresh cookies, bcryptjs, HMAC-SHA256 keyed OTP hashing |
| **ORM & Database** | Prisma ORM 7 (`@prisma/adapter-pg`), PostgreSQL 16 |
| **Email Delivery** | SendGrid Web API v3 (Dynamic Templates), Nodemailer (Outbound SMTP) |
| **Bot Protection** | Cloudflare Turnstile Siteverify API |
| **Cache & Throttling** | Redis 7, `@nestjs/throttler`, ioredis |
| **Storage SDK** | AWS SDK v3 (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`) |
| **Validation** | Zod, nestjs-zod |
| **Documentation** | Swagger OpenAPI 3.1.0 |
| **Testing** | Vitest 4, Supertest |

---

## Features

- **Deferred Staged Registration & OTP Verification**: Staged customer registration holding pending signups in a dedicated `StagedRegistration` table with a 15-minute TTL. Unverified accounts never pollute the primary `User` table. 6-digit confirmation codes are hashed with keyed HMAC-SHA256 (`${email}:${purpose}:${code}`) and timing-safe comparisons to prevent rainbow table attacks. Features 5-attempt brute-force protection, 60s anti-bombing cooldown timers, domain typo assistance, disposable domain filtering, and smart login redirection. Local demo accounts (`@ticketsupport.local`) bypass staging and OTP verification.
- **Cloudflare Turnstile Bot Defense**: Server-side Turnstile verification endpoint (`https://challenges.cloudflare.com/turnstile/v0/siteverify`) with single-use token replay guard, remote IP binding, and action context validation protecting registration, login, and forgot-password endpoints.
- **Multi-Provider Email Delivery (SendGrid v3 & Outbound SMTP)**: Unified transactional email dispatch supporting both SendGrid Web API v3 (`https://api.sendgrid.com/v3/mail/send`) and standard Outbound SMTP. Features SendGrid Dynamic Templates (`template_id: d-...`), Handlebars data interpolation (`fullName`, `code`, `expiresInMinutes`, `role`, `inviteCode`, `inviteUrl`, `invitedBy`), built-in styled HTML email fallbacks, strict RFC-5322 sender validation, write-only credential redaction, and an administrative test email endpoint.
- **Authentication & Authorization**: Passport JWT authentication with rotating refresh token cookies, SHA-256 token family reuse detection, and role-based guards (`ADMIN`, `AGENT`, `CUSTOMER`).
- **Ticket Lifecycle State Machine**: Controlled status progression (`OPEN` → `IN_PROGRESS` → `RESOLVED` → `CLOSED`) with immutable closed ticket locks and reopening workflows.
- **Automated Round-Robin Dispatch**: Fair workload rotation across active support engineers scoped by department specialty (`Technical Support` and `General Inquiry`).
- **Urgency Auto-Escalation**: Signal-based detection engine that automatically analyzes incident descriptions and escalates critical production outages to urgent priority.
- **Real-Time WebSockets**: Socket.IO bidirectional gateway delivering instant queue updates, agent typing indicators, concurrent viewing collision alerts, outage banners, and role-scoped notifications.
- **In-App Notification Service**: Granular, role-filtered notification dispatch ensuring administrators receive triage alerts while engineers receive assigned ticket updates.
- **Knowledge Base & Deflection API**: Full article lifecycle management (`DRAFT`, `PUBLISHED`, `ARCHIVED`), keyword deflection search, and customer feedback voting.
- **Customer Satisfaction (CSAT)**: Verified 5-star customer ratings with anti-tampering enforcement restricting reviews to ticket creators.
- **Reporting & Data Export**: Department KPIs, SLA metrics, and RFC 4180 CSV export endpoints for incident logs and customer satisfaction feedback.
- **S3 & Object Storage Integration**: Pre-signed direct upload and proxy streaming endpoints for client-encrypted file attachments.
- **Security & Hygiene**: Redis-backed rate limiting, Helmet HTTP security headers, CORS verification, and automatic PII redaction on sensitive logs.

---

## Key Authentication & Email Endpoints

| Endpoint | Method | Description |
|:---|:---:|:---|
| `/auth/register` | `POST` | Initiates customer signup; stages account in `StagedRegistration` with 15m TTL and dispatches 6-digit OTP (demo accounts created directly). |
| `/auth/verify-email` | `POST` | Validates 6-digit OTP code, atomically commits the `User` row, redeems invitation codes (if any), and issues access/refresh tokens. |
| `/auth/resend-verification` | `POST` | Re-dispatches a fresh 6-digit OTP to the staged registration with a 60-second anti-bombing cooldown timer. |
| `/auth/security-config` | `GET` | Exposes active Cloudflare Turnstile public site key and bot challenge requirement flag for client-side forms. |
| `/settings/test-email` | `POST` | Sends a diagnostic test email using the currently configured provider (SMTP or SendGrid v3) with verbose error reporting. |

---

## API Documentation (Swagger)

All backend endpoints, payloads, query parameters, and response schemas are documented interactively:

- **Swagger UI**: [http://localhost:3001/api/docs](http://localhost:3001/api/docs)
- **OpenAPI 3.1 Spec**: [http://localhost:3001/api-json](http://localhost:3001/api-json)

---

## Environment Variables

The backend relies on the root `.env` configuration:

- `DATABASE_URL`: PostgreSQL connection string.
- `REDIS_URL`: Redis connection URL for throttler storage.
- `JWT_SECRET`: Secret key for access token signing (min 32 characters).
- `JWT_EXPIRES_IN`: Access token validity duration (`15m`).
- `REFRESH_TOKEN_EXPIRES_IN`: Refresh token cookie lifespan (`7d`).
- `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET_NAME`: S3/MinIO attachment storage parameters.
- `CORS_ORIGIN`: Allowed frontend origin (`http://localhost:3000`).
- `FRONTEND_URL`: Frontend URL for deep links in notifications and external alerts (`http://localhost:3000`).
- `DISCORD_WEBHOOK_URL`: Optional fallback webhook for real-time Discord notifications.
- `TURNSTILE_SITE_KEY`: Public Cloudflare Turnstile site key (`1x00000000000000000000AA` for testing).
- `TURNSTILE_SECRET_KEY`: Secret Cloudflare Turnstile key for server validation (`1x0000000000000000000000000000000AA` for testing).
- `SENDGRID_API_KEY`: SendGrid Web API v3 key (`SG.xxx`) for transactional email delivery.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: Standard Outbound SMTP server configuration.

---

## How to Run

```bash
# 1. From workspace root, ensure Docker containers are active
docker compose up -d

# 2. Push schema and generate Prisma Client
npm run db:push
npm run db:generate

# 3. Start development server with hot-reload
npm run start:dev

# 4. Run unit and integration tests
npm test
npm run test:e2e
```
