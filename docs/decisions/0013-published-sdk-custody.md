# Decision 0013: one published SDK-v2 custody transfer

- Status: Accepted implementation scope, hosted execution requires independent
  exact-packet review and GO
- Date: 2026-12-31
- Owner: Zah
- Scope: #553, continuing #545 and preserving #550's pristine-only restriction

The maintainer explicitly approved transferring this one SDK game to the wallet
in use while preserving GameID, revision and exact APK v2. The original owner
published while #550 was reviewed. That operator cannot be relaxed to bypass its
pristine-state checks. This separately reviewed exception moves custody of game
`ec87f9d6-18af-4d77-acca-3750620eb903` and its same confirmed artifact
`50f9b30a-8191-47b3-8617-eb15dafb88b3`, retaining published revision
`cde8dd7d-0a30-4461-ac50-ffb8d5b0b970`. Only azcade-dev project
`tcqqicjicarycfwxbpks` is authorized.

Both game and confirmed-artifact owner fields must move atomically or the
Builder R2 binding would be hidden. The original identity and all unrelated
games, sessions and history stay intact. Fresh actual Builder SIWS, private
source/target/session proof, pinned published baseline and scoped media approval
are mandatory. There is no session creation, author impersonation, generic
transfer capability or automatic identity linking.

Keep both guards enabled and restore exact definition/owner/ACL before commit. A
failure restores all DDL/data by rollback. Preserve live/public payloads,
publication version/time and pointer, bytes/object key/hash/descriptor and
native epoch/audit. Only the private revision version advances 5 to 6. New media
approvals and one audited idempotency receipt preserve historical provenance. No
paid configuration, payout, financial history, SDK player state or native
registration may exist at cutover. No object is uploaded or copied; descriptor
accounting moves between custodians without a new capacity allocation.

APK remains `com.azcade.sdkverification`, code 2/name 0.1.1, 25,880,830 bytes,
SHA-256 `0e103ffa947f7c4b41de71a2a26bec3d3726a1030313db33fb1362783b5691c7`,
certificate `05b3343b8d8748348d415fa824837a5e20abd0a3c24ce520b30f3674dd28a571`.
`LoginAsync` remains unavailable and native flag OFF. Custody is separate from
publication, Seeker manual-round acceptance and native provisioning.
