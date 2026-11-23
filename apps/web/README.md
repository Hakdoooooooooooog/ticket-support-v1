# TicketSupport Web Application

The frontend web application for TicketSupport, built with Next.js 16 and Tailwind CSS v4. It provides dedicated interfaces for customers and support staff.

---

## Workspaces & Routes

| Route | Purpose | Audience |
|:---|:---|:---|
| `/` | Login, signup, email OTP verification, and staff invites | All Users |
| `/demo` | Interactive role switcher and guided sandbox overview | Demo Visitors |
| `/portal` | Create tickets, track unified SLA progress, self-service deflection, and rate service (CSAT) | Customers (Admins previewable; Agents redirected to `/admin`) |
| `/admin` | Shared staff console with role-scoped navigation (Unified queue triage & personal benchmarks for Agents; Overrides, Exports, Settings & Logs for Admins) | Support Agents & Admins |
| `/notifications` | Notification center and personal notification preferences (In-app & Email toggles) | All Authenticated Users |
| `/settings` | Profile security (6-digit code email/password updates), notification toggles, and keyboard shortcuts | All Authenticated Users |

---

## Core Capabilities

- **Customer Self-Service (`/portal`)**: Suggests ranked help articles as customers type their ticket title, locks priority after submission, shows unified 4-stage lifecycle and SLA progress inside the ticket drawer, enforces pre-response-only cancellation and bounded reopen prompts, and renders an immutable multi-dimensional CSAT widget (`Overall`, `Responsiveness`, `Communication`, `Resolution quality`) requiring written feedback on 1–2★ ratings.
- **Staff Console (`/admin`)**: Shared workspace with role-scoped tools and compact top-5 Dashboard `Needs attention` previews:
  - **Agents**: Triage the unified `Tickets` queue (`All`, `Unassigned`, `Assigned to me`, `All assigned`, `At risk / Breached SLA`), refresh workspace data and `Updated:` timestamps on demand, inspect unified lifecycle/SLA progress and email delivery inside the drawer, insert canned responses, post internal notes, and review team benchmarks plus their own composite performance score without portal shortcuts or raw CSV exports.
  - **Admins**: All agent tools plus escalation override confirmations, force-close and reassignment handoff safeguards, SLA schedule presets and JSON workflow import/export, operational settings (SMTP, Discord, Turnstile, active ticket limits per customer, auto-escalation warnings), filterable audit logs, email outbox/template previews, virtual email and webhook sandboxes, CSV exports, team workload counts, and incident banners.
- **Interactive Demo Guide (`/demo`)**: Floating dock and showcase page for switching between Customer, Agent, and Admin roles in one click, tracking guided checklist steps, and triggering live scenario simulations with automatic cold-start wake-up handling.
- **Live Sync & Network Recovery**: Updates ticket lists, workload counts, and viewer or typing alerts in real time without page refreshes, pauses background polling while connected, and shows a recovery banner whenever the connection drops or slows down.
- **Reading Comfort & Local Context**: Formats all dates and times in the visitor's detected browser timezone, collapses long descriptions and comment histories into expandable previews with input character counters, and remembers per-tab row counts with a centered back-to-top jump.
- **Protected Attachments & Flicker-Free Themes**: Resizes diagnostic screenshots in the browser before server-sealed upload and supports light, dark, and system themes without page-load flicker or scrollbar layout shifts.

---

## Tech Stack

| Layer | Tools |
|:---|:---|
| **Framework** | Next.js 16 (App Router, Turbopack, React 19) |
| **Styling & Animation** | Tailwind CSS v4, Framer Motion 12 |
| **State & Data Fetching** | TanStack Query v5, Zustand 5, `http-status-codes` |
| **API Client** | Orval 8 (automated typed Axios client) |
| **Bot Protection** | `@marsidev/react-turnstile` |
| **Real-Time Client** | Socket.IO Client |
| **UI Components** | Radix UI, Lucide Icons |

---

## Local Setup

### 1. Prerequisites
Ensure the backend API is running on [http://localhost:3001](http://localhost:3001).

### 2. Generate Typed API Client
```bash
npm run codegen
```

### 3. Start Development Server
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Run Tests & Checks
```bash
# Unit tests
npm test --workspace=apps/web

# TypeScript checks
npm run typecheck --workspace=apps/web

# Linting
npm run lint --workspace=apps/web
```
