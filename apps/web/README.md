# TicketSupport Web Application

The TicketSupport web application is the user-facing interface for the TicketSupport platform. Built with Next.js 16 and Tailwind CSS v4, it provides dedicated, responsive experiences tailored for customers submitting support requests and IT staff managing service desk operations.

---

## Why and How the Frontend Was Built

Traditional support interfaces often create confusion by mixing customer self-service tools with complex administrative options on the same screens. The TicketSupport frontend was built to solve this by cleanly dividing operations into two purpose-built workspaces.

### The Customer Experience (`/portal`)
The Customer Portal provides a straightforward, uncluttered environment for end users. Customers can quickly check system outage announcements, draft support requests, track ongoing resolutions, and submit 5-star satisfaction ratings. As users draft a ticket title, the system automatically searches the knowledge base and displays relevant solution articles on the spot, allowing users to solve common problems immediately without waiting in queue.

### The IT Service Desk Console (`/admin`)
The Service Desk Console is designed for support engineers and administrators who need to manage high-volume inquiry queues efficiently. Staff members can claim unassigned tickets with a single click, trigger automated round-robin distribution, insert pre-written canned troubleshooting responses, and collaborate via private internal notes that remain hidden from the customer.

![IT Service Desk Queue](../../docs/assets/it-service-desk-queue.jpg)

### Collaborative Guardrails and Live Sync
Support teams waste time when two engineers accidentally work on the same problem simultaneously. The frontend connects to bidirectional WebSockets to update queues, ticket statuses, and notifications instantly. When an engineer views a ticket or begins drafting a resolution, active presence indicators alert colleagues immediately, eliminating duplicate replies.

### Built-In Security and Comfort
To keep customer systems safe, diagnostic screenshots and files are compressed and encrypted directly within the browser before upload. Authentication pages are guarded by Cloudflare Turnstile challenges to prevent spam registrations. For visual comfort, the interface supports light, dark, and system themes with pre-paint initialization that eliminates screen flicker.

---

## Workspace Routes

The web application organizes routes into clear functional areas:

| Path | Purpose | Primary Audience |
|:---|:---|:---|
| `/` | Authentication hub for sign-in, registration, OTP email verification, and staff invites | All Users |
| `/portal` | Customer support portal for ticket submission, self-service search, and CSAT ratings | Customers |
| `/admin` | Central IT service desk console for queue triage, workload balancing, and settings | Support Agents & Administrators |

---

## Technology Stack

| Layer | Library or Framework |
|:---|:---|
| **Framework** | Next.js 16 (App Router, Turbopack, React 19) |
| **Styling & Animation** | Tailwind CSS v4, Framer Motion 12 |
| **State & Data Fetching** | TanStack Query v5, Zustand 5 |
| **API Client** | Orval 8 (automated typed Axios client generation) |
| **Bot Protection** | `@marsidev/react-turnstile` (Cloudflare Turnstile) |
| **Real-Time Client** | Socket.IO Client |
| **UI Components** | Radix UI primitives, Lucide Icons |

---

## Running the Web Application Locally

Follow these numbered steps to start the frontend application independently.

### 1. Verify Prerequisites and Environment
Confirm that the backend API is running on `http://localhost:3001`. The frontend reads its configuration from the root `.env` file, including `NEXT_PUBLIC_API_URL` (defaults to `http://localhost:3001`), `NEXT_PUBLIC_ATTACHMENT_KEY` (secret key for client-side file transit encryption), and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (public site key for Cloudflare Turnstile bot challenges).

### 2. Generate Typed API Client Hooks
Generate the typed API client code from the backend OpenAPI specification:

```bash
npm run codegen
```

### 3. Start the Next.js Development Server
Launch the development server with Turbopack hot reload:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser to access the web application.

### 4. Run Code Quality Checks
Verify the frontend code against test suites and compiler checks:

```bash
# Run unit tests
npm test

# Run TypeScript compiler checks
npm run typecheck
```
