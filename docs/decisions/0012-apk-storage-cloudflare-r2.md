# 0012: Store APKs on Cloudflare R2

Status: accepted, replaces the 0010 proposal
Date: 2026-12-18

## Context

The pilot APK is 105,682,604 bytes. Supabase Free storage has a 50 MB per-file limit, and Supabase Edge Functions and Vercel functions cannot take an upload that large in one request body. [0010](0010-zero-cost-large-apk-pilot.md) proposed a private SSD intake on the maintainer's workstation under a zero financial exposure rule. That route cannot serve public downloads to players, and it depends on one machine being on.

On 2026-12-18 Zah chose Cloudflare R2 and accepted adding a payment method to the Cloudflare account for it.

## Decision

- Use one Cloudflare R2 bucket for builder uploads and published APKs. Supabase Postgres keeps the records (revision, object key, byte length, SHA-256, state).
- Upload: the API issues a short-lived presigned PUT URL bound to one object key under a private staging prefix, for one revision. The browser uploads directly to R2. The file never passes through the API. The API then confirms the object, records its byte length and SHA-256, and rejects any mismatch with the declared values.
- Publish: after admin approval, the server copies the exact reviewed object to an immutable key under a public release prefix (the key includes the SHA-256). The catalog points only to that key. Withdrawal removes the catalog pointer. Reviewed objects are never overwritten.
- The maximum APK size is set by the backend in `docs/API.md`. It must accept the pilot APK above.
- Cost control: turn on Cloudflare billing notifications, keep only the versions the retention policy needs, and delete abandoned staging uploads. Before signup, check current prices and limits on the [R2 pricing page](https://developers.cloudflare.com/r2/pricing/) and record them with a date. Do not copy prices from chat or memory.
- Stop new work on the SSD intake, lease and snapshot path (0010 and the related API sections). Merged code stays until a separate cleanup task. The local validator may still be used by the admin as a manual review tool.

## Options considered

- SSD intake (0010): no public delivery, single machine, large protocol cost.
- Supabase Storage in chunks: per-file limit, small free quota, egress limits on Free.
- GitHub Releases: free and handles large files, but builders' files would sit in a public repository before review, and access control is weaker.
- Vercel Blob: function body limits still apply to uploads routed through the API.

## Consequences

- A payment method is attached to the Cloudflare account. This is an explicit exception to the zero financial exposure rule in 0010, for R2 only.
- R2 credentials live only in server environment variables. Presigned URLs are the only thing a browser receives.
- Backend must update `docs/API.md` (upload, confirm, publish, withdraw) before coding, and add the S3 signing dependency through the normal approval.
- The API sections on SSD intake are marked superseded in a backend PR.
