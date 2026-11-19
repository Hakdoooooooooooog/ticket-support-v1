---
trigger: glob
globs: "apps/web/**"
description: "Next.js 16, React 19 forms, Zod v4, TanStack Query v5, Orval client, and UI verification rules for apps/web."
---

# Frontend Web Rules (`apps/web`)

- **Next.js 16 Docs:** Check `apps/web/node_modules/next/dist/docs/` before using framework APIs that changed in Next.js 16.
- **React 19 Forms:** Never import or use deprecated `FormEvent` / `FormEventHandler`. Use `SubmitEvent<HTMLFormElement>`, native form `action={...}` (`useActionState` / `useFormStatus`), or `react-hook-form` + `zodResolver`. Load the `react-19-forms` skill when building forms.
- **Zod v4:** Use top-level `z.email()`, `z.url()`, `z.uuid()` (never `z.string().email()`). Pass `{ valueAsNumber: true }` to `register` for numeric inputs bound to `z.number()`.
- **Data Fetching & Generated Client:** Use TanStack Query v5 (`tanstack-query-best-practices` skill) and the Orval-generated client. Never hand-edit Orval-generated files; regenerate via `npm run codegen`.
- **UI Copy & Browser QA:** Follow `no-ai-slop` for all UI copy. Verify UI changes in a real browser via Playwright MCP / `chrome-devtools` (0 console errors, clean network, 375px + 1280px when layout changes) and delete all temporary screenshots/snapshots afterwards.
- **Checks:** Run `npm run lint --workspace=web`, `npm run typecheck --workspace=web`, and `npm test --workspace=web`.
