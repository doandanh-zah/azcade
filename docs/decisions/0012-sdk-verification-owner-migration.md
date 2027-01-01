# Decision 0012: one SDK verification draft owner migration

- Status: Accepted scope, execution requires independent review and exact-input
  GO
- Date: 2026-12-31
- Owner: Zah
- Scope: issue #550, publication continuation #545

Zah approved moving the existing SDK verification draft from its original Privy
owner to the wallet currently used and freshly authenticated through canonical
Builder SIWS. This is an explicit exception to the otherwise unsupported owner
transfer policy, limited to the azcade-dev project `tcqqicjicarycfwxbpks` and
game `ec87f9d6-18af-4d77-acca-3750620eb903`, slug `sdk-target-verification`,
draft `cde8dd7d-0a30-4461-ac50-ffb8d5b0b970`.

The operator must pin the real source/target identities and current target
session privately, with approval and browser readback proof hashes. A signed
wallet address alone does not establish game ownership. No arbitrary migration,
automatic Privy linking, new session, account recovery or public transfer API is
authorized. The original identity and unrelated games/sessions remain unchanged.

The exact empty version-1 draft must have no uploads/artifact, submission, prior
publication, SDK round/handoff or native registration. The reviewed transaction
preserves IDs and historical records, increments its version once and separately
approves only the three already reviewed SDK-v2 serving assets for the new
owner. It keeps the original identity trigger enabled, narrows any temporary
exception to this transition, excludes concurrent game writes and restores the
original function definition before commit. Any failed assertion rolls back all
changes. An audited, input-bound receipt makes identical replay read-only and
conflicting input fails. Former-owner receipt replay must enforce current
ownership too.

APK v2 remains `com.azcade.sdkverification`, code `2`, name `0.1.1`, 25,880,830
bytes, SHA-256
`0e103ffa947f7c4b41de71a2a26bec3d3726a1030313db33fb1362783b5691c7`. Its
certificate SHA-256 remains
`05b3343b8d8748348d415fa824837a5e20abd0a3c24ce520b30f3674dd28a571`.

Deploy the receipt-ownership check before the operator procedure. Independent
review and isolated PostgreSQL tests precede exact-input execution approval.
Then prove genuine wallet reads, rehash the APK immediately before ordinary R2
upload/confirm and use authenticated metadata/submit/Admin publication.
Publication, Seeker installation and manual round acceptance remain separate
evidence. `LoginAsync` stays unavailable and native login OFF throughout.
