---
trigger: glob
globs: "apps/api/**"
description: "NestJS 12 ESM, Prisma 7, DTO validation, OpenAPI/Orval sync, and security rules for apps/api."
---

# Backend API Rules (`apps/api`)

- **ESM & Architecture:** `apps/api` uses `"type": "module"` (Node ESM) with NestJS 12 feature modules and constructor DI (`Scope.DEFAULT`).
- **Validation & Swagger:** Validate all boundary inputs via DTOs (`nestjs-zod` / `class-validator`) and annotate endpoints with `@nestjs/swagger` so OpenAPI generation stays accurate.
- **Prisma 7 & Migrations:** All Prisma CLI commands use `--config=prisma.config.ts`. For any schema change, run `npm run db:migrate:dev` and then `npm run db:generate --workspace=api` (`prisma generate`). Never edit production schema without a migration.
- **Contract Sync:** After any controller, route, or DTO change, run `npm run codegen` from repo root to regenerate the frontend Orval client.
- **Error Hygiene:** Use `http-status-codes`. Return generic client errors; never expose encryption/compression details, Prisma errors, or stack traces.
- **Checks:** Run `npm run lint --workspace=api`, `npm run typecheck --workspace=api`, and `npm test --workspace=api` (and `test:e2e` for route changes).
