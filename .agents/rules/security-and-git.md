---
trigger: model_decision
description: "Apply when modifying authentication, Turnstile, attachment encryption, .env.example, audit logs, git branches, or commit messages in TicketSupport."
---

# TicketSupport Security & Git Hygiene

- **Secrets & `.env`:** Never read `.env` or `*.local.json` seed files. Update `.env.example` first and ask before touching local `.env`. Enforce fail-fast startup checks on `JWT_SECRET`, `SETTINGS_ENCRYPTION_KEY`, and `DATABASE_URL` (with attachments sealed server-side via `ATTACHMENT_MASTER_KEY` / `SETTINGS_ENCRYPTION_KEY`).
- **Client Non-Disclosure:** Never expose internal encryption formats, compression ratios/sizes, JWT algorithms, or internal service ports in UI labels, API responses, or git commits.
- **Demo Accounts & Audit Logs:** Preserve demo-account lockouts and immutable security audit log invariants.
- **Git Commits:** Follow Conventional Commits (`commitlint.config.js` + Husky `lint-staged`). Never commit `openapi.json`, `.env`, `*.local.json`, or Playwright scratch artifacts.
