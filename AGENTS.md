# Agent Guidelines & Repository Standards: TicketSupport

## 1. Branch Protection & Git Workflow (MANDATORY)

- **Protected `main` Branch**: The `main` branch is protected. **Never push directly to `main`** unless explicitly instructed by the user.
- **Branching Strategy**: Always work on dedicated branches off `main`:
  - Features: `feat/<feature-name>`
  - Bug fixes: `fix/<issue-name>`
  - Maintenance / Chores: `chore/<task-name>`
- **Pre-Merge Verification**: Before pushing or creating pull requests, always execute local verification commands to ensure GitHub Actions CI status checks pass:
  - `npm run lint` — Linting across monorepo
  - `npm run typecheck` — TypeScript compiler checks across all workspaces
  - `npm run test` — Unit & integration test suites
- **Pull Request Delivery**: Push feature branches and create Pull Requests for merging into `main`. Do not force-push (`--force`) to `main`.

## 2. Project Architecture

This monorepo is managed with Turborepo and npm workspaces:
- `apps/web`: Next.js 16 (App Router), Tailwind CSS v4, Zustand, TanStack Query, Orval API client.
- `apps/api`: NestJS enterprise backend, Prisma 7 ORM, PostgreSQL, Passport JWT, Swagger/OpenAPI.

## 3. Engineering Quality & Standards

- **TDD & Invariant Testing**: Write failing tests before introducing production changes.
- **Fail-Fast & Zero Fallbacks on Secrets**: Never use default or fallback values for credentials, JWT secrets, or encryption keys in code.
- **Theme Hydration & FOUC**: In `apps/web/src/app/layout.tsx`, maintain the synchronous `<script>` in `<head>` to initialize `localStorage` theme preferences before paint without flickering.
- **React 19 Form Standards**: `FormEvent` and `FormEventHandler` are deprecated in React 19. All form submission handlers, props, and callbacks must use `SubmitEvent<HTMLFormElement>` from `'react'` (e.g. `(e: SubmitEvent<HTMLFormElement>) => void`), or React 19 native form actions (`action={...}`). Refer to the `react-19-forms` skill.
- **Data Fetching & Request Cancellation (`AbortSignal`)**: Always forward `{ signal }` from TanStack Query (`QueryFunctionContext`) or an `AbortController` into Orval/Axios requests (`customInstance({ ..., signal })`) so unmounted or superseded fetches abort immediately. When a user navigates away while loading, the in-flight fetch must signal to stop. Refer to `tanstack-query-best-practices` and `axios`.
- **Waterfall Elimination & Safe Concurrency (`Promise.all`)**: Start independent asynchronous operations concurrently using `Promise.all` across frontend routes/actions and backend business services. Avoid sequential `await` loops for independent lookups, notifications, and cache invalidations, while keeping Prisma interactive transaction (`tx`) queries sequential to avoid connection contention and Postgres `25P02` cascades. Refer to `vercel-react-best-practices` and `nestjs-features-performance`.
- **Database Migrations on Schema Changes (MANDATORY)**: Always create and apply a dedicated database migration (`npm run db:migrate` / `npm run db:migrate:dev`) for every change to the database schema before finishing the implementation or branch for reliable, deterministic rollbacks if something goes wrong.
- **OpenAPI Synchronization via Orval (MANDATORY)**: Always run `npm run codegen` (`npm run openapi:dump` + `npm run generate:api`) whenever there are backend OpenAPI changes (e.g. updating data transfer objects, decorators, or controllers) before finishing the implementation or branch so the frontend Orval client stays strictly synchronized.

## 4. Command Execution & Completion Waiting Gate

- **Synchronous Timeout**: For all commands expected to terminate (tests, builds, linter, migrations, git commands), pass WaitMsBeforeAsync: 10000 (10 seconds) to allow the command sufficient time to complete synchronously.
- **Strict Waiting Protocol**: When a command is backgrounded into an asynchronous task, agents must **never** immediately read log files, check empty outputs, or take follow-up actions based on partial results in the same turn.
- **Reactive Notification**: The agent must yield execution and wait for the system completion notification (content=Task id ... finished with result) before inspecting results or executing subsequent dependent operations.