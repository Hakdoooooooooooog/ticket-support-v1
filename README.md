# TicketSupport Platform

TicketSupport is an all-in-one IT service desk and customer support platform designed to bring order, speed, and accountability to technical operations. It bridges the gap between end users needing technical assistance and IT engineering teams resolving incidents, replacing disorganized support channels with a clear, reliable workflow.

![TicketSupport IT Service Desk Queue](docs/assets/it-service-desk-queue.jpg)

---

## Core Feature Showcase

The IT Service Desk console gives engineering and support teams an operational command center built for rapid incident response, transparency, and collaboration.

### Live Queue Triage & One-Click Claiming
Support teams monitor active and unassigned incidents with real-time indicators for priority, department categorization, and SLA compliance status. Engineers can claim unassigned tickets with a single click, immediately taking ownership of customer requests without delay.

### Team Workload Balancing
Managers and team leads can monitor active support capacity across all engineers at a glance. Visual workload summaries show active investigations versus completed resolutions for each team member, preventing burnout and ensuring fair ticket distribution.

### Real-Time Metric Cards & CSAT Quality Tracking
Key operational indicators stay synchronized live across all browsers without manual refreshes. The console tracks urgent incidents, queue claim states, active investigations, completed cases, and verified 5-star Customer Satisfaction (CSAT) scores.

### Integrated Operational Management
The console integrates essential service desk utilities into a single sidebar, including pre-written canned response templates, knowledge base article management, global incident outage banners, security audit logs, and Philippine business calendar SLA settings.

---

## Why TicketSupport Was Built

Technical support teams often struggle when customer inquiries arrive through cluttered shared email inboxes, spreadsheets, or informal chat threads. Important requests get lost in the noise, customers are left waiting without clear status updates, and multiple team members often waste time responding to the same inquiry with conflicting guidance.

TicketSupport was created to eliminate this chaos. It establishes a single source of truth where every customer inquiry becomes a tracked ticket with clear ownership, automated routing, and transparent status progression. Customers always know where their request stands, while support teams gain the structure and visibility needed to resolve issues promptly.

---

## How It Was Built

The platform is designed around four architectural pillars that balance user convenience, team productivity, and operational integrity.

### 1. Dedicated Workspaces for Customers and Staff
Rather than forcing all users into a single confusing interface, TicketSupport separates concerns into two distinct workspaces.

The Customer Portal (`/portal`) gives clients a focused, distraction-free environment to submit requests, search self-help guides, track progress in real time, and rate completed service.

The IT Service Desk Console (`/admin`) equips support engineers and administrators with queue triage tools, automated round-robin dispatch, canned responses, internal collaboration notes, and workload analytics.

### 2. Real-Time Collaboration and Collision Avoidance
To prevent team members from working against each other, the platform uses bidirectional WebSockets (Socket.IO). Ticket queues, status badges, and notifications update immediately across all connected browsers without manual page refreshes. When an engineer opens a ticket or drafts a response, active presence indicators alert other team members in real time, stopping accidental duplicate replies before they happen.

### 3. Automated Business Rules and Philippine SLA Calendars
Operational efficiency relies on dependable automation. Incoming tickets are automatically routed to available engineers based on department specialization. Service Level Agreement (SLA) timers track response and resolution targets against official Philippine business hours (`Asia/Manila`, UTC+8, Monday through Friday, 08:00–12:00 and 13:00–17:00). Timers automatically pause outside working hours, during official Philippine public holidays, and whenever a ticket is waiting for customer feedback (`NEEDS_INFO`).

### 4. Privacy, Security, and System Hygiene
Customer trust depends on data protection. Diagnostic screenshots and files are compressed and encrypted directly in the user's browser before upload, ensuring sensitive error logs remain private during transit and storage. Registration and login forms are protected by Cloudflare Turnstile challenges to block automated spam bots and credential stuffing. At the database level, critical audit logs are permanently locked with PostgreSQL triggers to ensure an untampered historical record of system activity.

---

## How a Support Request Flows

Every customer request moves through a predictable four-stage lifecycle designed for speed, collaboration, and quality assurance.

### Stage 1: Submission & Instant Deflection
A user begins drafting an inquiry in the Customer Portal (`/portal`). As they type the title and details, the deflection engine searches published knowledge base articles in real time. If a matching article solves the problem, the customer resolves it immediately without creating a ticket. If further assistance is needed, the user attaches diagnostic files (compressed and encrypted client-side) and submits the ticket.

### Stage 2: Automated Dispatch & SLA Timer Activation
The backend assigns the new ticket to the least-loaded engineer specializing in that department through fair round-robin dispatch. The SLA engine calculates first-response and resolution deadlines strictly against official Philippine business hours (`Asia/Manila`, UTC+8, Monday through Friday, 08:00–12:00 and 13:00–17:00), automatically skipping weekends and official public holidays.

### Stage 3: Collaborative Investigation & Internal Notes
When the assigned engineer opens the ticket in the IT Service Desk Console (`/admin`), active viewer alerts inform colleagues in real time. The engineer inspects encrypted attachments, consults senior teammates using private staff-only internal notes, and drafts public resolution instructions using pre-written canned response templates.

### Stage 4: Resolution & Customer Satisfaction Rating
Once the issue is marked resolved, the customer receives an automated email notification with resolution details. The customer reviews the explanation, confirms the solution, and rates the overall experience with a 1 to 5 star Customer Satisfaction (CSAT) review, providing leadership with actionable service quality metrics.

---

## Delivering Value to Your Business

TicketSupport translates modern engineering into direct business outcomes:

| Business Need | How TicketSupport Delivers Value |
|:---|:---|
| **Faster Response Times** | Smart round-robin dispatch assigns tickets to available department specialists within seconds, removing manual triage bottlenecks. |
| **Lower Support Ticket Volume** | As customers type their ticket title, the system instantly suggests relevant knowledge base articles, answering common questions before a ticket is submitted. |
| **Zero Duplicate Agent Work** | Live agent collision detection alerts staff when a colleague is already viewing or answering a ticket, saving hours of redundant effort. |
| **Accountability & SLA Tracking** | Background monitors evaluate active tickets every minute, dispatching warning alerts at 75% elapsed duration before deadlines slip. |
| **Private Internal Collaboration** | Support staff can leave private internal notes on tickets to consult senior engineers without exposing sensitive technical discussions to the client. |
| **Measurable Customer Satisfaction** | Verified 5-star customer satisfaction (CSAT) ratings allow leadership to monitor service quality and identify areas for improvement. |

---

## External Integrations & Status

TicketSupport connects with external providers to manage communications and security:

| Integration | Purpose | Operational Status |
|:---|:---|:---|
| **Transactional Email (SendGrid v3 & Outbound SMTP)** | Dispatches verification codes, password resets, staff invites, and ticket notifications. Includes an administrative safety toggle and live email template previewer. | Fully Supported & Production Ready |
| **Cloudflare Turnstile** | Guards sign-in, registration, and recovery endpoints against automated bots and credential abuse. | Fully Supported & Production Ready |
| **Discord Webhooks** | Outbound incident notifications and SLA breach alerts sent to dedicated team channels. | **Work in Progress / Untested** (Currently experimental and under active development) |

---

## Product Roadmap & Upcoming Milestones

TicketSupport is an actively evolving platform. Planned upcoming milestones include:

| Milestone | Description | Operational Focus |
|:---|:---|:---|
| **Outbound Discord Webhook Pipeline** | Finalizing and stress-testing automated incident broadcasts and SLA breach warnings into team Discord channels. | Team Alerting |
| **Multi-Language Knowledge Base** | Article localization supporting multi-lingual deflection and regional customer support portals. | Global Accessibility |
| **Automated SLA Escalation Rules** | Configurable reassignment workflows that automatically re-route unacknowledged tickets to secondary on-call engineers. | SLA Enforcement |
| **Additional Email Delivery Providers** | Native API drivers for Amazon SES and Postmark alongside existing SendGrid and SMTP support. | Infrastructure Flexibility |

---

## Role Permissions Overview

Access is governed through three primary roles to ensure proper data boundaries:

| Capability | Customer | Support Agent | Administrator |
|:---|:---:|:---:|:---:|
| Submit support tickets & attach encrypted files | Yes | Yes | Yes |
| View & manage own submitted tickets | Yes | Yes | Yes |
| Submit ticket follow-up replies | Yes | No | No |
| Rate resolved tickets (1–5 Star CSAT) | Yes | No | No |
| Access IT Service Desk Console (`/admin`) | No | Yes | Yes |
| Claim unassigned tickets & update statuses | No | Yes | Yes |
| Trigger automated round-robin assignment | No | Yes | Yes |
| Post public resolution notes with canned templates | No | Yes | Yes |
| Post staff-only internal notes | No | Yes | Yes |
| Reassign tickets across engineers | No | No | Yes |
| Publish, archive, or delete Knowledge Base articles | No | No | Yes |
| Generate staff invitations (Agent / Admin) | No | No | Yes |
| Manage global incident & outage banners | No | No | Yes |
| View & filter security audit logs | No | No | Yes |
| Configure operational settings, email delivery & bot defense | No | No | Yes |
| Configure SLA policies & business calendars | No | View Only | Yes |
| Access reporting dashboards & export CSV data | No | Yes | Yes |

---

## Technology Stack

The platform is structured as a monorepo managed with Turborepo:

| Layer | Technologies |
|:---|:---|
| **Frontend Web App** | Next.js 16 (App Router, React 19), Tailwind CSS v4, Framer Motion 12, TanStack Query v5, Socket.IO Client, Radix UI, Lucide Icons, Orval API Client |
| **Backend API Engine** | NestJS 12 (Node.js ESM), Socket.IO WebSockets, Passport JWT, Prisma ORM 7, Handlebars, SendGrid Web API v3, Cloudflare Turnstile API, Zod |
| **Database & Cache** | PostgreSQL 16 (relational data & immutable audit logs), Redis 7 (rate limiting & cache) |
| **Storage Infrastructure** | S3-compatible Object Storage (MinIO) for encrypted diagnostic attachments |
| **Testing & Quality** | Vitest 4, Supertest, ESLint 9, Oxlint, strict TypeScript compiler |

---

## Quick Start Guide

Follow these numbered steps to run TicketSupport locally for development or evaluation.

### 1. Check Prerequisites
Ensure your local workstation has the required runtimes and tooling installed: Node.js version 20 or higher, npm version 10 or higher, and Docker Desktop for running PostgreSQL 16, Redis 7, and MinIO storage.

### 2. Configure Environment Variables
Copy the sample environment configuration file into the project root:

```bash
cp .env.example .env
```

The default values in `.env.example` work out of the box with the local Docker containers.

### 3. Start Local Container Services
Launch the background PostgreSQL database, Redis cache, and MinIO object storage services using Docker Compose:

```bash
docker compose up -d
```

### 4. Install Dependencies & Seed the Database
Install all monorepo packages, run database migrations, and seed default demonstration accounts, SLA policies, and Philippine business calendars:

```bash
# Install dependencies across all workspaces
npm install

# Apply database schema and seed initial records
npm run db:setup

# Generate typed frontend API client hooks
npm run codegen
```

### 5. Launch the Development Servers
Start both the Next.js frontend and NestJS backend concurrently:

```bash
npm run dev
```

Once running, access the services in your browser:
1. Customer Support Portal & Staff Login: [http://localhost:3000](http://localhost:3000)
2. Backend API Service: [http://localhost:3001](http://localhost:3001)
3. Interactive Swagger API Documentation: [http://localhost:3001/api/docs](http://localhost:3001/api/docs)

### 6. Test with Seeded Demonstration Accounts
The database setup script initializes demonstration accounts to test all platform roles immediately. By default, `seed.local.json` files are excluded from version control (`.gitignore`) so local test passwords are never committed to public repositories.

You can customize seed accounts in two ways:
1. Define custom credentials in your root `.env` file using `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_AGENT_*`, and `SEED_CUSTOMER_*`.
2. Create a custom `seed.local.json` file. The seeder supports two locations for developer convenience, checking both the repository root (`./seed.local.json`) and the backend workspace (`apps/api/seed.local.json`) so scripts work whether invoked from the monorepo root or inside the API directory.

If neither `.env` overrides nor a `seed.local.json` file are provided on a fresh clone, the database setup script automatically seeds these safe default accounts:

| Role | Account Name | Email | Default Password | Primary Interface & Capabilities |
|:---|:---|:---|:---|:---|
| **Administrator** | Alex Rivera | `admin@ticketsupport.local` | `LocalDevAdminPassword123!` | `/admin` (Manage SLA policies, team invites, audit logs, and settings) |
| **Support Engineer** | Sam Chen | `agent@ticketsupport.local` | `LocalDevAgentPassword123!` | `/admin` (Queue triage, claim tickets, canned replies, internal notes) |
| **Customer** | Jane Doe | `customer@ticketsupport.local` | `LocalDevCustomerPassword123!` | `/portal` (Ticket drafting, self-service deflection, tracking, CSAT rating) |

### 7. Verify with Tests
Run the automated test suites and compiler checks across all workspaces:

```bash
# Run unit and integration tests
npm test

# Run TypeScript compiler checks across all workspaces
npm run typecheck

# Run linting
npm run lint
```
