# Private operator acceptance

Use Deno 2.9.8 and the repository config on the SSD. Capacity acceptance does
not activate private uploads, validate APKs or authorize distribution.

Run
`deno run --config supabase/functions/api/deno.json --allow-env --allow-read=/Volumes/<SSD> --allow-net=tcqqicjicarycfwxbpks.supabase.co --allow-write=/Volumes/<SSD>/<private-receipts> services/api/tools/hosted-capacity.ts https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api 52428800 /Volumes/<SSD>/<private-receipts>/capacity.json`.
Use a private existing receipt directory, not a public checkout. The file is new
and mode 0600. Printed worker/job UUIDs and credential hash are provisioning
metadata, not raw bearer credentials. Keep the process open. As operator, insert
artifact_workers with that UUID/hash, probe scope and database-clock expiry at
most 24 hours; insert storage_probes with the printed job UUID, fixed project,
fixed private bucket and requested B. Never put a raw credential in SQL. Type
`ready` only after that transaction commits. The helper invokes exactly one
probe and deletes its process credential in finally. Revoke the worker
afterward.

Unknown/network results require reconciliation, not a second run or new job.
Retained test bytes remain charged even after verified results. Review actual
configuration and B/B+1 outcomes before any effective-cap approval. A smaller
observed provider limit requires explicit reviewed policy, never silent
conversion. No actual provider acceptance is asserted by this tooling.

## Domain cutover, issue #216

This tool only targets the pinned azcade-dev API, old portal
`https://azcade-builder.vercel.app` and new portal
`https://azcade.zahdoan.space`. It imports the real frontend builder client. Use
a terminal (`tty: true` for the operator runner), keep the process alive, and
run only after independent review. No hosted acceptance has been run by this PR.

Create a private mode 0700 receipt directory outside the checkout on the SSD.
Use a new receipt filename on each authorized run. From the repository root:

```bash
export AZCADE_SSD_ROOT='/Volumes/Extreme SSD/Project Code'
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno run --config supabase/functions/api/deno.json \
  --allow-env=AZCADE_SSD_ROOT --allow-read='/Volumes/Extreme SSD/Project Code' \
  --allow-write='/Volumes/Extreme SSD/Project Code/.azcade-private' \
  --allow-net=tcqqicjicarycfwxbpks.supabase.co \
  services/api/tools/domain-cutover.ts \
  '/Volumes/Extreme SSD/Project Code/.azcade-private/216-cutover.json'
```

Before the pause, it signs in on the old context and creates a clearly named
synthetic private draft. Its ephemeral nonextractable key, wallet proofs and
bearer tokens remain in process memory. At the prompt the operator deploys the
independently reviewed canonical context and revokes active old-issuer sessions
through the separately authorized operator procedure. Only then type `ready`.
Any other response or EOF cancels. The tool never deploys or invokes SQL itself.

After the pause it rejects old/preview/lookalike origins on all auth routes,
checks all three new-origin auth preflights, rejects the old token and an unused
signed old-context challenge, signs in with the same wallet, compares ownership,
records, metadata and strong revision ETag, logs out, and rejects both tokens.
Auth responses require no-store; draft responses also require no-transform. An
old challenge may expire during the deployment pause: its rejection alone is not
proof of context isolation; the exact new challenge and issuer checks remain
separate requirements. No admin privileges, upload or publication occur.

Auth requests share a ten-call rolling minute budget. Valid integer Retry-After
(1 to 60 seconds) permits at most two cooldown retries across the run. Transport
uncertainty stops without replacing the wallet or repeating a write. Reconcile
the private receipt before authorizing another run. Receipt fields include only
fixed stages, check/status observations, synthetic builder/game/revision/session
IDs and continuity/pass booleans, never proofs, tokens or raw response headers.
Failure keeps the last completed stage and reports a fixed safe reason. The
operator must revoke any exact synthetic session IDs left active, including on
cancellation, then retain the private game's audit/history. Do not hard-delete.

Offline validation (no hosted calls or credentials):

```bash
deno check --config supabase/functions/api/deno.json services/api/tools/domain-cutover.ts
deno test --config supabase/functions/api/deno.json \
  --allow-read --allow-write \
  services/api/tools/domain-cutover.test.ts
deno task --config supabase/functions/api/deno.json check
deno task --config supabase/functions/api/deno.json test
deno task --config supabase/functions/api/deno.json lint
deno task --config supabase/functions/api/deno.json format:check
```
