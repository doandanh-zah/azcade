# 0014: API stays on Supabase Edge Functions, web on Vercel

Status: accepted
Date: 2026-12-18

## Context

A planning board written outside the repo described the API as running on Vercel. The repo runs the API as Hono on a Supabase Edge Function (`supabase/functions/api`), as `docs/TECH_STACK.md` states. Moving it would mean rewriting working code with no gain for M1.

## Decision

- The API stays Hono on Supabase Edge Functions (Deno), with Supabase Postgres.
- Vercel hosts the web: landing page, builder portal and admin pages.
- R2 presigned URLs ([0012](0012-apk-storage-cloudflare-r2.md)) are created in the Edge Function. Large files go directly between the browser or device and R2, never through either platform's functions.
- The public landing page needs Open Graph tags at its root URL so shared links show a preview. Hash routes stay for the portal.

## Options considered

- Move the API to Vercel functions: rewrite cost, same request body limits, no M1 benefit.
- A separate server: not allowed by `docs/TECH_STACK.md` without a record, and not needed.

## Consequences

Plans, task boards and agent prompts must say "Supabase Edge Function" for the API. Any later move needs its own record.
