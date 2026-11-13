# TicketSupport Web Application

The frontend web application for TicketSupport, built with Next.js 16 and Tailwind CSS v4. It provides dedicated interfaces for customers and support staff.

---

## Workspaces & Routes

| Route | Purpose | Audience |
|:---|:---|:---|
| `/` | Login, signup, email OTP verification, and staff invites | All Users |
| `/portal` | Create tickets, view real-time status, self-service deflection, and rate service (CSAT) | Customers |
| `/admin` | Shared staff console with role-scoped navigation (Queue triage for Agents; Settings & Outbox for Admins) | Support Agents & Admins |
| `/notifications` | Notification center and personal notification preferences (In-app & Email toggles) | All Authenticated Users |

---

## Core Capabilities

- **Customer Self-Service (`/portal`)**: Suggests relevant help articles as customers type their ticket title to solve questions before submission. Customers can cancel open tickets before resolution or rate resolved tickets with 1–5 stars.
- **Staff Console (`/admin`)**: Shared interface with strict role separation:
  - **Agents**: Claim tickets, update status, insert canned responses, post internal notes, and monitor per-ticket email delivery pills.
  - **Admins**: All agent tools plus operational settings (SMTP, Discord webhooks, Turnstile), email template customization with single/multi-message live previews, email delivery outbox (with `SUPPRESSED` tracking and bulk retry), team invites, incident banners, and audit logs.
- **Real-Time Sync & Collision Detection**: Live WebSockets update queues without page refreshes and alert agents when a colleague is already viewing or typing on a ticket. Reconnection automatically refreshes query caches.
- **Client-Side File Encryption**: Compresses and encrypts diagnostic attachments in the browser with AES-GCM before upload.
- **Theme Hydration**: Supports dark, light, and system themes with a pre-paint script that avoids flickering on page load.

---

## Tech Stack

| Layer | Tools |
|:---|:---|
| **Framework** | Next.js 16 (App Router, Turbopack, React 19) |
| **Styling & Animation** | Tailwind CSS v4, Framer Motion 12 |
| **State & Data Fetching** | TanStack Query v5, Zustand 5 |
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
