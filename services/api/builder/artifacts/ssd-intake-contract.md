# Private SSD intake for the large APK pilot

Proposed internal contract for #261 under
[Decision 0010](../../../../docs/decisions/0010-zero-cost-large-apk-pilot.md).
The input is one signed 105,682,604-byte APK selected by the operator. Hosted
upload stays disabled. Implementation, operator approval and private acceptance
are separate gates. This contract authorizes no hosted writes, new billable
service, public delivery, upload activation or APK execution.

## Authority and identities

- An authenticated operator invokes a local command on the approved host with
  an operator-only intake privilege. A Builder, Admin or Player session,
  validator lease, probe credential or storage capability cannot invoke it.
  Check applicable ownership and consent through a separately reviewed operator
  record. Resolve an operator-selected file inside a registered private import
  directory. Browser input never selects the source, filesystem path, owner,
  job or destination.
- Before allocation, use the authoritative Builder ledger to bind the active
  owner and exact game/draft revision, check current editability, and compare
  the expected strong revision version. Authenticate the current operator and
  reauthorize against those authoritative records after acquiring locks. Use
  database time for credentials, policy and locks that outlive the caller.
  Local metadata cannot assert hosted ownership or stand in for shared quota.
  If the authoritative ledger is unavailable, pause.
- The immutable command binds an operator UUID, opaque source and consent
  references, owner/game/revision UUIDs, expected revision version, declared
  exact byte length and lowercase SHA-256, policy version, destination volume
  identity and an idempotency key. Allocate opaque intake, Artifact and
  validation job IDs once. With shared quota reservation, commit the sole
  durable write intent, pending Artifact/job and original receipt in the same
  transaction, updating the draft pointer and revision version once. The job
  becomes leaseable only after its sealed input is ready. Key scope is operator
  plus intake operation, with immutable request fingerprint. Identical replay
  after reauthorization returns the original IDs and receipt; it never uses
  current revision version to reject an already committed same-key request.
  Changed input under the same key conflicts. Allocate at most one unresolved
  intake per draft revision. Commands for a later eligible replacement take a
  fresh key and reservation.
- Recheck authority, owner/revision binding, policy and the current intent
  before any write, seal or recovery action. Recheck ownership, editability
  and attachment before applying observations and trusted completion. Once
  superseded, a job cannot restore a draft pointer or change a submitted or
  live snapshot. Revocation during IO stops further work at the next check;
  possible writes remain charged. Recover by operator reconciliation.
- Persist only sanitized metadata, opaque IDs, bounded status codes, lengths,
  digests where needed and database timestamps. Source/destination maps and
  consent evidence stay local and private. No filesystem paths, passphrases,
  capabilities or raw tool text in receipts, browser output, Git or logs.

## Reservation and host preflight

Propose a separate intake maximum of 128 MiB (134,217,728 bytes). Here, B is
the verified exact declared length for an exclusive local command whose
staging and final writers each enforce B. The hosted rule still uses the actual
provider maximum, because its capability permits an upload up to that maximum.
Verify length and digest when capturing the bytes. Reserve 2B before writing
either slot. The pilot needs 211,365,208 bytes for the initial reservation.
Three retained pairs of that size would need 634,095,624 bytes for the owner
before any other charges.

Use the existing shared policy lock and owner/global serialization for both
transports and probes. Admission includes all hosted and local staging, final,
failed/quarantined and uncertain bytes and reservations without double counting,
and every retained probe charge globally, including closed-incomplete probes.
An unresolved probe still blocks admission. Count an unresolved local command
toward the same three-active limit per owner, including crashes and expired
claims until verified closure. Equality admits subject to other checks. Block
the fourth active operation or one byte over either byte limit. Hosted grant
and probe implementations must see local charges in this same accounting
before any intake can run.

The existing 300 MiB owner and 512 MiB global budgets are capacity constraints.
Decision 0010's candidate 768 MiB owner budget needs a reviewed policy change.
G remains unselected. Approve explicit shared Q and G from verified usable
storage, existing charges and limited retention before operation. Until then,
even an initial reservation that fits arithmetically is insufficient. Establish
and enforce physical free-space headroom accounting for remaining outstanding
writes, source files already present on the SSD, filesystem metadata, expected
encrypted-image growth and scratch/VM requirements. Check the private filesystem and its SSD backing before
reservation and again before IO. Free-space observations alone do not reserve
physical storage. Serialize local disk admission and stop on unknown inventory,
unexpected mount/backing identity, low headroom, or unavailable authoritative
quota.

Use an operator-owned private APFS volume backed by the external SSD, with
verified encryption at rest and ownership enforcement. The measured candidate
uses an encrypted image, operator umask 077, private 0700 directories and 0600
writes. Verify ACLs and a distinct UID's denied list/open/write on the mounted
pilot host before acceptance. Confirm image identity across mount/restart and
define a private recovery path for loss/replacement of the image. A host
administrator is trusted. The outer volume observed in #259 had ownership
disabled and did not protect the backing image against deletion/replacement.
Keep tools, VM backing storage and persistent buffers on the SSD. No sync,
cloud fallback, public serve path or internal-disk fallback.

## Copy, seal and reconciliation

1. Resolve source and slots relative to pinned directory handles. Refuse
   symlinks, aliases, hard links, special files and mount crossing. Require the
   source's stable regular-file identity across the read. Compare file identity,
   link count, size and high-resolution mutation metadata before and after
   copying, recheck the source entry, and compare a trusted declared digest
   established independently of the copy. Abort on changed identity, concurrent
   mutation, early EOF, excess byte or digest mismatch.
2. Set a finite operator-approved copy deadline verified on the actual host.
   Deadline or cancellation stops the writer and preserves charges until
   reconciliation. Fence the sole writer through the durable command and a same-host exclusive
   execution lock that survives through filesystem effects and ends only when
   no writer can continue. Lock loss or an expired claim alone is insufficient
   to take over. Record write intent before each side effect. Create the
   assigned staging slot exclusively, read at most B+1 bytes and never persist
   byte B+1. Use bounded IO buffers. Hash while writing, require exact B and
   digest, and flush and sync
   data and directory entries before claiming them recoverable. No overwrite
   or random alternate slot on failure.
3. Reopen staging by pinned identity and make only the preassigned bounded
   final snapshot, closed to further writes by the intake/validator roles.
   Independently verify length and hash on final readback. Sync the sealed
   file and directory via host-verified durability primitives before recording
   readiness. Use a platform-verified no-replacement operation. Bind readiness
   to volume and final slot/file identity, length and hash. Mount only that
   exact file read-only for the worker; recheck identity and hash on the
   validator side. Preserve final ID and immutable bytes on all validation
   retries. A new read via the original source path is never recovery.
4. On restart, reacquire authority and the exclusive lock, establish the old
   writer is stopped, then inspect both exact slots on the approved volume.
   No entries plus proof that no writer can continue may close the failed
   intent; a partial, wrong or ambiguous entry remains charged for quarantine
   and operator review. A verified staging-only entry may proceed with its
   reserved final slot only if no final write was attempted or reconciliation
   proves it never took effect and cannot continue. If the exact final already
   exists and verifies, commit readiness once for the same IDs. No append,
   replacement, fresh copy from source or additional job on replay. Unknown
   mount/contents or missing committed final data blocks validation and further
   conflicting work pending reconciliation.
5. Convert the final reservation to a stored-byte charge only after verified
   sealing. Release staging only once retention permits deletion, writer
   exclusion and reference checks hold, and deletion/absence are durably
   confirmed. Keep uncertain charges until settled. Never delete submitted,
   live or otherwise referenced snapshots. Cleanup is operator-gated and
   replay-safe under the same accounting lock. It cannot alter the live pointer.

## Candidate validation profile

[#259 measured evidence, exact head](https://github.com/doandanh-zah/azcade/blob/dfb78d411d18a04b49f168f2ae8316338dec1a7d/services/api/builder/artifacts/validator/ssd-pilot-evidence.md)
supports a diagnostic scanner run at 2 GiB RAM, zero swap, two CPU equivalents,
64 PIDs, 512 MiB scratch and ClamAV MaxFileSize 128 MiB / MaxScanSize 448 MiB.
The representative synthetic ZIP (105,613,133 bytes, 699 entries,
329,689,002 expanded bytes, largest entry 58,172,120 bytes) finished in
16.019 s at 1,227,792,384 peak cgroup bytes. A 128 MiB stored ZIP passed;
128 MiB plus one byte was refused. At 1 GiB the 128 MiB stored ZIP hit OOM.
A separate 120-second hard-kill control returned 137 with no OOM kill, and
scratch filled at exactly 512 MiB. A 201 MiB inflated member exited zero under
a 200 MiB engine setting. A 480 MiB expanded control reported MaxScanSize,
while the matching detection control reported a known signature with no size
alert. No real APK, end-to-end native tool run or combined scratch pressure was
tested.

| Guard | Candidate pilot bound |
| --- | --- |
| Final input | 128 MiB (134,217,728 bytes) and exact reserved length/hash |
| Actual decoded ZIP output | 320 MiB (335,544,320 bytes) aggregate; 128 MiB per entry |
| ZIP entries | 1,024 maximum, including empty entries and directories |
| ZIP nesting | One top-level APK archive; encrypted, ambiguous or recognized nested archive members remain unsupported |
| ClamAV controls | MaxFileSize 128 MiB / MaxScanSize 448 MiB, with pinned approved scanner options |
| Whole validation job | One job on the isolated worker, 2 GiB cgroup RAM, zero swap, 2 CPU equivalents, 64 PIDs, 512 MiB disposable writable scratch, 120 s hard wall deadline |

The decoded limits encompass the measured representative ZIP. The compressed
input maximum plus decoded maximum equals 448 MiB; the engine's own accounting
is independent. Counts, actual decoded limits and the combined job envelope
are proposed implementation limits and require boundary verification. Enforce
all limits during archive inspection, native parsing and scanning with one
aggregate deadline and scratch/memory budget. The 300-second existing lease is
a separate authorization window. Refuse to start without remaining authorized
time for the bounded job. Kill the full process group/container at the deadline,
and wait for process stop before workspace reuse. Use read-only fixed tools,
database and verified final bytes; bounded pipes, least privilege, no network,
and no installation or execution. All writable scratch is disposable and
noexec/nosuid/nodev.

Use an independent validated ZIP reader before native tools or ClamAV. Require
a single unambiguous file map, consistent local headers and central directory,
supported stored/deflated formats, unique normalized safe names, nonoverlapping
entry ranges, and bounded metadata. Handle the APK signing block without
treating it as an entry. Stop decoding at the first over-limit byte, before
writing decoded bytes to disk. Count actual decoded bytes and entries, verify
terminal stream markers, exact sizes and CRC, and reject incomplete walks.
No member is materialized in an executable workspace. Prove how the guard and
scanner detect unsupported nested containers within bounded inspection. Refuse
unsupported or ambiguous content or scanner reporting. A scanner exit zero or a
sum of header sizes alone is insufficient. Accept only complete guarded archive
processing and a complete scan of that same identity without detection,
skips or limits. Ambiguous scanner output stays pending.

Pin actual ClamAV 1.5.5 image digest, official signed daily/main/bytecode
database identities and verification times, archive guard/configuration,
Android build-tools 37.0.0 apksig, JDK 17 and manifest helper identities.
Check registered profile hashes and signature verification, applicable bounds,
current credential, lease ID and generation before work, before report
acceptance/replay, and at trusted completion. Database-clock freshness remains
daily published within 72 hours and official verification within 24 hours.
Missing, future, stale, revoked or mismatched evidence pauses the job. Store
the approved policy/profile binding to the exact job and sealed identity.
The existing profile SQL report guard caps passed byteLength at 52,428,800;
a later reviewed implementation must branch on the operator-only job type and
explicit larger profile while retaining the hosted bound and existing report
shape. Lease dispatch excludes local jobs from hosted workers and requires a
worker authorized for the exact local policy and snapshot. The local worker
prepares this snapshot by read-only handle. Existing hosted prepare continues to use its private
provider download capability.

Run independent binary Android manifest extraction and APK signature
verification on the same sealed bytes. Verify package, version name/code and
signer digest, check APK scheme policy and replacement continuity against the
prior accepted package/signer and strictly higher versionCode. Structure alone
does not establish a complete scan. A known official detection quarantines and
uses the existing security failure proposal; ambiguous, skipped, unsupported or
limit-interrupted inspection, stale DB, timeout, OOM or unavailable tools use
the existing retryable toolchain outcome and keep Artifact pending. Definitive
byte/digest/manifest/signature failures follow the existing sanitized codes.
Completion atomically applies the exact result and advances the attached
revision version once. Identical authorized report replay cannot advance it
again. Intake, scan or Artifact completion cannot publish or withdraw a game.

## Frontend and acceptance

Preserve the existing Artifact fields, nullable observed byte length,
pending/terminal polling, strong ETags and revision states. Pending can appear
after an operator allocates the Artifact without a browser finalize response.
An operator-intaken Artifact can expose the larger verified byte length via the
existing numeric field. Review both visible behaviors with frontend before
merge, including reload/account switching, pending-to-terminal polling and any
frontend assumption limiting displayed Artifact bytes to 50 MiB. Confirm the
existing security error copy agreement. The browser's upload cap and disabled
availability remain in place. This document adds no public endpoint, payload
field, status, download URL or browser upload option; any operator-specific
portal copy or affordance requires separate frontend agreement.

Follow-up slices in dependency order:

1. Review the operator authorization, pending Artifact behavior, Q/G and host
   budgets. Approve the exact policy before attempting private capacity or intake.
2. Implement the inactive shared quota/command ledger and bounded SSD adapter.
   Test reauthorization and race with revocation, current/stale draft versions,
   concurrent hosted grant/probe/local intake, Q and G equality and one-byte-over,
   fourth active operation, every write/receipt crash boundary, duplicate or
   changed-key replay, unknown/deleted mount, and retained uncertain charges.
   Test exact maximum and B+1, links, source mutation, path swaps,
   overwrite prevention, remount readback and cross-UID denial.
3. Implement isolated local snapshot prepare, archive guard, larger profile,
   native/signature checks and trusted completion. Test exact/one-over decoded,
   entry-size and count budgets, malformed/encrypted/nested and skipped input,
   definitive detection, stale DB, deadline/OOM/scratch exhaustion, full larger
   native job, process death/restart, lease/profile revocation and preservation
   of an existing live pointer throughout.
4. After separate authorization, run the real APK privately on the approved
   workstation, record only sanitized evidence and verify owner-visible readback.
   Public delivery and publication would require separate approval and consent.
