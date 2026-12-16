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
