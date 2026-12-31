# SDK v2 owner migration operator runbook (#550)

This procedure is not an API endpoint or schema migration. It commits only the
explicitly approved one-game data transition, three target-owned media approvals,
one audit and one idempotency receipt. Transactional DDL is restored byte-for-byte
before commit, so no persistent ownership exception is installed. No trigger is
disabled, privilege changed or original approval/history rewritten.

## Prerequisites and private input

Read Decision 0012 and its API contract. Deploy the `createGame` receipt owner
recheck first. Use the operator connector pinned to **azcade-dev project
tcqqicjicarycfwxbpks**, not an arbitrary SQL connection. SQL can validate the
declared project reference but cannot independently attest the server hostname;
the reviewer must verify the actual connector target. No public/anon,
authenticated or service role may execute this operator procedure.

After actual canonical Builder SIWS and account-screen verification of the
maintainer-selected full wallet, read its exact server-side identity/session
privately. Do not extract a bearer, use a different wallet, manufacture a session
or infer the target from a masked prefix or a merely known address. Pin its
session ID and exact issued-at, identity ID and wallet SHA-256. The procedure
rechecks canonical issuer, Builder audience, current validity, revocation and
wallet provider/hash under the session lock.

Prepare private JSON outside the repo with exactly these keys:

`status`, `projectRef`, `gameId`, `revisionId`, `apkSha256`, `sourceOwnerId`,
`targetOwnerId`, `targetSessionId`, `targetWalletSha256`, `targetSessionIssuedAt`,
`authorizationProofSha256`, `walletReadbackProofSha256`.

Status must be `APPROVED_FOR_OWNER_TRANSFER`. Project/game/revision/APK values
must match Decision 0012 exactly. Proof fields hash actual maintainer approval
and genuine browser/session verification artifacts, not placeholders. Store
identity/session mappings privately on SSD, never in GitHub, code or logs.
Independently compare the source owner with the existing Privy identity and
issue528 operator audit; do not change that audit.

Read all three canonical PNGs back and verify their original hashes/roles and
original-owner approved IDs against #545. Existing rows stay intact. New owner
approvals use exactly those three URLs and a separate operation provenance.

## Review, execution and readback

Review the exact SQL file, private input and runner hashes independently. The
runner starts the procedure's transaction, binds private JSON with transaction-
local `set_config('azcade.issue550_input', ..., true)` before the DO block, and
preserves all remaining SQL bytes. Do not print that JSON or interpolate it into
logs. Root gives GO for exact reviewed hashes. No hosted write is authorized by
a local test or this runbook alone.

The transaction takes the normal session-before-game order, then an exclusive
game-table lock. Existing game operations finish first, while no other game
transaction can see/use the temporary guard body. It requires the exact original
guard and enabled trigger; it narrows only this owner transition using a private
temporary context bound to the current transaction. The guard is restored and
checked before commit. A later failure rolls back the restoration and all
earlier writes as one transaction. Lock/statement timeout means stop and inspect
state, not regenerate input or retry a possibly changed operation blindly.

Execute once and inspect sanitized result only. Replay the identical runner to
prove the same asset IDs, one audit/receipt and no second version increment.
Changed input must fail. A historical identical receipt remains read-only after
later normal draft/publication changes, while the original pinned session must
still be valid. Never replace an expired session in an existing receipt input;
stop and return for a separately reviewed recovery decision.

Verify current owner, unchanged game/revision/slug, draft version 2, original
metadata and no artifact/publication/native changes. Verify the original guard
definition/owner/ACL and trigger state are unchanged, all three original asset
rows are unchanged and exactly three new owner-scoped rows/audit/receipt exist.
Do not disclose owner/session mappings. Prove genuine target-wallet GET200 and
stale If-Match409, then use the existing authenticated R2/metadata/submit/Admin
flow. Former-owner denial is covered by isolated repository tests and the live
current-owner predicate. If no original Privy session is available, report actual
old-owner HTTP GET/replay as NOT RUN; never forge a session to obtain that proof.
Do not update a publication pointer in SQL.

`LoginAsync` unavailable and native flag OFF remain mandatory. Media/owner
migration is not publication, provisioning or manual-round acceptance.
