# TicketSupport Backend API

The TicketSupport backend is an enterprise API service built with NestJS 12 and Prisma ORM 7. It serves as the operational engine for the TicketSupport platform, orchestrating authentication, ticket lifecycle state machines, automated staff dispatch, SLA deadline tracking, real-time WebSocket events, and transactional notifications.

---

## Why and How the Backend Was Built

Service desks fail when backend systems treat support inquiries as generic database rows without operational business rules. The TicketSupport API was engineered to automate routine triage tasks, enforce service guarantees, and safeguard sensitive customer data.

### Automated Ticket Dispatch and Balancing
To avoid manual dispatch bottlenecks, the backend automatically assigns newly opened tickets to available support engineers using fair round-robin distribution filtered by department specialization (`Technical Support` and `General Inquiry`).

### SLA Calculation Against Business Calendars
Customer commitments require strict deadline tracking. The backend runs an automated background sweeper every minute to calculate response and resolution deadlines against the Philippine Standard Time calendar (`Asia/Manila`, UTC+8, Monday through Friday, 08:00–12:00 and 13:00–17:00). Timers automatically pause outside operating hours, during official Philippine public holidays, and while waiting for customer input (`NEEDS_INFO`), dispatching proactive warnings at 75% elapsed duration.

### Real-Time Event Gateway
Instead of relying on heavy browser polling, the backend uses Socket.IO WebSockets to push live updates to connected clients. Queue modifications, ticket reassignments, typing indicators, active viewer alerts, and system-wide outage banners stream instantly to staff and customers.

### Transactional Email Delivery with Safety Controls
The API features a multi-provider transactional email service supporting SendGrid Web API v3 and standard outbound SMTP. Administrators can customize email templates with live in-app previews, test delivery with a diagnostic tool, or pause outbound email entirely using an emergency safety toggle that diverts messages to local console logs during maintenance.

### Discord Webhook Alerts (Status Notice)
The backend includes an outbound webhook integration designed to post ticket updates and SLA warnings to team Discord channels. Please note: Discord webhook integration is currently **Work in Progress / Untested** and is undergoing active development.

### Anti-Abuse and Data Protection
Customer authentication endpoints are guarded by server-side Cloudflare Turnstile verification with single-use token replay guards. Pending signups undergo staged 6-digit OTP email confirmation, preventing unverified accounts from cluttering production records. Critical audit logs are permanently locked at the PostgreSQL database level using triggers that reject unauthorized updates or deletions.

---

## Interactive API Documentation

All REST API endpoints, request schemas, data models, and error codes are documented interactively. You can browse the interactive Swagger UI at [http://localhost:3001/api/docs](http://localhost:3001/api/docs) or view the raw OpenAPI 3.1 JSON specification at [http://localhost:3001/api-json](http://localhost:3001/api-json).

---

## Technology Stack

| Layer | Technologies |
|:---|:---|
| **Framework** | NestJS 12 (Node.js ESM architecture) |
| **Database & ORM** | PostgreSQL 16 with Prisma ORM 7 (`@prisma/adapter-pg`) |
| **Real-Time Push** | Socket.IO (@nestjs/websockets) |
| **Authentication & Security** | Passport JWT, HTTP-only refresh cookies, Cloudflare Turnstile Siteverify API, Helmet |
| **Caching & Throttling** | Redis 7, `@nestjs/throttler`, ioredis |
| **Email Providers** | SendGrid Web API v3, Nodemailer (Outbound SMTP), Handlebars, Juice |
| **Storage SDK** | AWS SDK v3 (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`) |
| **Validation** | Zod, nestjs-zod |
| **Testing** | Vitest 4, Supertest |

---

## Running the Backend API Locally

Follow these numbered steps to run the backend API service in development mode.

### 1. Verify Docker Container Services
Ensure PostgreSQL 16, Redis 7, and MinIO storage containers are running from the project root:

```bash
docker compose up -d
```

### 2. Configure Environment Variables
Confirm that the root `.env` file contains valid database, Redis, and secret key settings. The core variables include `DATABASE_URL` for PostgreSQL, `REDIS_URL` for throttling cache, `JWT_SECRET` for access token signing (minimum 32 characters), `S3_ENDPOINT` for MinIO/S3 attachment storage (`http://localhost:9000`), `SENDGRID_API_KEY` or `SMTP_*` for outbound email delivery, and `TURNSTILE_*` keys for Cloudflare bot challenge verification.

### 3. Apply Migrations and Seed Database Records
From the repository root, deploy the database schema and seed demonstration data:

```bash
# Run migrations and seed initial dev accounts, calendars, and SLA policies
npm run db:setup
```

By default, `*.local.json` files are excluded from Git to prevent local passwords from being committed. You can supply seed credentials through `.env` (`SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, etc.) or create a `seed.local.json` file. The seeder inspects both the monorepo root (`./seed.local.json`) and the API directory (`apps/api/seed.local.json`) for seamless execution from either location. On a fresh clone without custom overrides, it automatically provisions default local demo accounts (`admin@ticketsupport.local`, `agent@ticketsupport.local`, and `customer@ticketsupport.local`).

### 4. Launch the NestJS API Server
Start the development server with file watching and hot reloading enabled:

```bash
npm run start:dev --workspace=apps/api
```

The API service will start on [http://localhost:3001](http://localhost:3001) with interactive Swagger docs accessible at [http://localhost:3001/api/docs](http://localhost:3001/api/docs).

### 5. Run Backend Test Suites
Execute the automated test suites to ensure all services and controllers function properly:

```bash
# Run unit and integration tests
npm test --workspace=apps/api
```
