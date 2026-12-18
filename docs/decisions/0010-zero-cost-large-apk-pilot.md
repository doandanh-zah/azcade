# 0010: Zero-cost large APK pilot feasibility

Status: proposed, replaced by 0012
Date: 2026-12-17
Issue: #255, part of #5 and #156

## Context

The submitted APK is 105,682,604 bytes, above the existing 52,428,800-byte
policy. Zah authorized technical selection within zero financial exposure.
No B2 account or provider credential exists. This record performs documentation
research only. It authorizes no signup, billing, bucket, upload, VM or cloud changes.

## Decision proposed

Keep hosted upload disabled for this APK. Select a private, operator-mediated
SSD intake and the existing isolated local validator as the minimal pilot to
implement next, with no new cloud service fees. This is a separate local intake
workflow, not a compatible replacement behind the existing browser upload URL.
It requires implementation and review before use. The maintainer's workstation,
SSD, power, network and operating time are prerequisites, not free 24/7 hosting.
Pause jobs when that host, tools or SSD are unavailable; never pass on absence.

B2 remains a candidate for private cloud storage, not a selected deployment.
Do not implement a direct browser B2 adapter under the existing guarantees.
Revisit only after account-specific hard no-billing evidence and a reviewed
bounded intake design. Do not attach payment methods, use paid trials, enable
automatic overages or accept a small possible charge. A missing payment method
alone does not prove that billable liabilities cannot accrue.

Candidate B = 128 MiB (134,217,728 bytes) fits this APK. Candidate Q = 6B =
768 MiB (805,306,368 bytes). No global budget is selected: the existing G =
512 MiB cannot support the full 6B replacement scenario at this B. Choose G
only after measuring available private SSD capacity and accounting for every
retained probe, other owner's data and concurrent reservation. Existing policy,
SQL bounds, DTOs and validator budgets remain unchanged by this proposal.

## Verified documentation and unresolved evidence

Official sources checked 2026-12-17. Documentation is not account acceptance.

| Concern | Evidence | Conclusion / missing proof |
|---|---|---|
| Free storage | [Signup](https://www.backblaze.com/sign-up/cloud-storage) requires no credit card. [Pricing](https://www.backblaze.com/cloud-storage/pricing?pubDate=20261208) lists the first 10 GB free, pay-as-you-go egress over 3× average monthly storage, and Class D overage. [Terms §12](https://www.backblaze.com/company/policy/terms-of-service) describe usage-based fee accrual | The public documents establish allowances and signup requirements. Provider enforcement of a hard $0 stop for a new account with no payment method remains unverified |
| Financial caps | [Caps](https://www.backblaze.com/docs/cloud-storage-data-caps-and-alerts) are daily dollar limits and exclude Class D. [Changes](https://www.backblaze.com/docs/cloud-storage-create-and-manage-caps-and-alerts) can take ten minutes | The docs give no account-specific zero-liability guarantee across categories. The timing documented for cap changes cannot establish one |
| Native upload | [Upload URL](https://www.backblaze.com/apidocs/b2-get-upload-url) is reusable for 24 hours / many files; [CORS](https://www.backblaze.com/docs/cloud-storage-cross-origin-resource-sharing-rules) warns upload tokens can write any path in bucket | Never give native token to builder; CORS is not authorization or a one-shot byte budget |
| S3 upload | [PutObject](https://www.backblaze.com/apidocs/s3-put-object) returns version ID but does not establish conditional create support | AWS If-None-Match semantics and provider-enforced B/B+1 boundary are unverified; no assumed drop-in adapter |
| Replay | [Versions](https://www.backblaze.com/docs/cloud-storage-file-versions) retain same-name uploads separately | Key binding alone does not bound bytes: n replays can retain nB; lifecycle removal is not synchronous admission control |
| Object Lock | [Lock and versioning](https://www.backblaze.com/blog/digging-deeper-into-object-lock/) describe retention on specific versions and permit new uploads to the same name | Can protect a pinned final version after a separately reviewed retention choice. Replay can still add versions, and locked objects can occupy budget until expiry |
| Exact private read | [Download by ID](https://www.backblaze.com/apidocs/b2-download-file-by-id) accepts authorization for private objects | Bind bucket, file ID/version, observed length and independent SHA-256, never latest-by-name or ETag alone; actual authorized read unverified |
| Copy | [Copy](https://www.backblaze.com/apidocs/b2-copy-file) takes sourceFileId and returns a new file identity | Persist source and destination identity, never blindly retry uncertain copy; reconcile all versions and retain headroom; no tested recovery exists |
| Public distribution | [GitHub immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases) lock published assets/tag. [Release asset quotas](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases#storage-and-bandwidth-quotas) allow files under 2 GiB and document no release bandwidth limit | A single APK download is a candidate after validation, review, rights and distribution consent. Private intake and public release require separate workflows |

## Supabase Free chunks, if remote private retention becomes necessary

Supabase documents a **50 MB** Free project per-file ceiling, 1 GB file
storage and separate 5 GB cached and uncached monthly egress budgets. Free
plan quota enforcement can restrict storage access with HTTP 402. Confirm the
project's Free organization, configured byte limits and remaining organization
usage before proposing a hosted acceptance run. A Free plan restriction can
affect existing downloads. Repeated validator/reviewer downloads and potential
delivery traffic therefore need a budget too. [File limits](https://supabase.com/docs/guides/storage/uploads/file-limits),
[pricing](https://supabase.com/pricing), [billing FAQ](https://supabase.com/docs/guides/platform/billing-faq),
[egress FAQ](https://supabase.com/kb/faqs/platform/egress-cost).

At least three independent objects are required. Two 50 MiB objects cover
104,857,600 bytes, 825,004 bytes short. For example, a trusted worker could
produce parts of 47,185,920, 47,185,920 and 11,310,764 bytes with a 45 MiB
chunk target. This target is below the documented decimal MB and existing MiB
ceilings, subject to the real bucket limit. Resumable and multipart upload still
produce one object subject to the project ceiling.

| Conservative admission bound with a 50 MiB maximum per part | Required bytes before manifest and other usage |
|---|---|
| Three staging slots, plus three final slots | 300 MiB (314,572,800 bytes). Uses the entire current owner quota |
| Old final slots plus a new staging/final attempt, old staging removed | Up to 450 MiB, or 420,255,404 bytes if the old final was this APK and converted to actual bytes. Both exceed the current owner quota |
| Old retained staging/final pair plus a replacement pair | Up to 600 MiB. Exceeds both the current 300 MiB owner and 512 MiB global quotas |
| Old pair, failed or uncertain replacement pair, and a corrected attempt | Up to 900 MiB. Exceeds both current quotas |

At the initial 300 MiB reservation, the global budget leaves 212 MiB for all
other artifacts, manifest bytes charged separately, and probes. One unresolved
probe blocks admission while unclosed. A retained full-cap probe charge of
104,857,602 bytes (`2 × (52,428,800 + 1)`) leaves 117,440,510 bytes after that
initial reservation. These are application ledger bounds independent of the
provider organization's quota. For equal physical guarantees, simply reducing
the hypothetical cap to 45 MiB yields a 270 MiB reservation, still over 300 MiB
with this APK's prior final retained. A smaller reservation would need enforced
part-specific bounds and a reviewed replacement policy; even at exact byte
bounds, this APK retained alongside two new copies needs 317,047,812 bytes
before manifest and probe accounting, above the current owner quota.

For a later proof, use server-only bounded `create` into preassigned private
staging/final slots with no upserts or alternate retry keys. Charge each
manifest and any retained versions or uncertain objects; allow only one durable
intent per write and reconcile exact slot identities before retry or cleanup.
Keep a write-once manifest with ordered part lengths, SHA-256 digests, exact
storage identities, total length and full SHA-256. Commit it only when every
final part is verified; reassemble with the isolated worker, verify all bytes and
full digest again, and run APK validation on that exact reconstruction. Failed or
partial writes stay charged and preserve the prior live pointer. Prove immutable
readback in the actual project, including overwrite denial, identity binding and
failure recovery. Supabase versioning is public alpha; version-specific reads and
copies exist in the Storage API, and its S3 API cannot target a version. Application
controls must enforce no overwrites/deletes of referenced data. [Versioning](https://supabase.com/docs/guides/storage/buckets/object-versioning),
[copy](https://supabase.com/docs/guides/storage/management/copy-move-objects).

Operator ingest could keep every part and internal manifest behind private worker
authorization. Browser ingest would need new reservation, upload/finalization
and retry semantics with frontend agreement. Neither variant gives Android a
single download URL. Delivery would need a separately reviewed, available
authorized assembly path or an approved single-artifact publication after
validation and consent. Keep one ordinary APK file for installation. The
current routes and DTOs provide no chunk transport, durable assembly or quota
policy for this flow. Retain chunks as a feasibility option and start with the
local SSD intake for this pilot.

A future B2 broker could avoid handing reusable authority to browsers, but adds
a host, authentication, stream bounds, durable admission and recovery work.
Do not proxy this APK through Edge Functions. A local operator transfer avoids
that new public service for the one-APK pilot. No R2/paid alternative is selected.

## Local intake implementation acceptance

1. Operator selects the private source and verifies applicable rights/consent.
   Keep source receipts and consent outside git and outside public artifacts.
   Provision operator-only SSD directories, no web serving or public sync.
2. Reauthorize owner/revision and reserve staging B plus copy B atomically under
   the same owner/global serialization as hosted intake. Charge all retained
   probes, failed/quarantined data and uncertain writes. Local and hosted paths
   share budgets; no second independent allowance. Reject new work if policy or
   free disk headroom is unknown. No builder-selected filesystem paths.
3. Claim a one-shot durable intake command before copying. Stream no more than
   B bytes into an exclusively created private staging file; reject B+1 without
   retaining oversize bytes. Reject links/aliases and concurrent source mutation;
   hash the captured bytes, compare declared size/hash, fsync and seal a unique
   final snapshot without replacement. Validators read that exact final identity.
   Read-only permissions are an application boundary, not protection from a
   malicious host administrator. A crash/unknown copy retains reservations and
   requires reconciliation of both directory entries and pending operations.
4. Verify pinned native tools and scanner profile. Never install/execute APK or
   grant it network. Test full 128 MiB input, archive bombs/limits, resource
   exhaustion, hard deadline and restart behavior before choosing any revised
   scanner/scratch/runtime budget. Current 50 MiB/120s/1 GiB/512 MiB scratch
   evidence does not establish acceptance of this APK. Unknown tools/scans stay
   pending/retryable, never clean. Bind complete final hash/package/signer/version.
5. Complete only through trusted artifact/job/revision commands. Local bytes
   alone must not mark Artifact passed or alter live state. Preserve old live
   availability until verified replacement publication succeeds. Cleanup cannot
   release uncertain charges or delete submitted/live/reference-bound snapshots.
6. Verify owner/global equality and one-byte-over rejection, fourth active grant,
   simultaneous intake/grant attempts, replay/crash recovery and unavailable
   host/SSD. Produce sanitized receipts, no paths/capabilities/raw scanner output.

## Follow-up implementation issues, in dependency order

- **Policy and local intake contract:** obtain review and FE agreement for any
  visible operator-only status/flow; settle G and exact revised validation budget
  from measured capacity/stress evidence. Specify authorization, durable command,
  identity and recovery schema before code. No invented new endpoint here.
- **Bounded SSD intake adapter and ledger:** implement the accepted command,
  exclusive stream/snapshot, same atomic quota store and crash reconciliation;
  test actual filesystem and concurrent SQL boundaries. Remain inactive.
- **Large-input isolated validation:** extend approved bounds only after measured
  scanner/native maximum-input and failure acceptance; wire exact snapshot into
  profile/lease/trusted completion. No hosted VM or APK execution.
- **Private end-to-end acceptance:** operator provisions private SSD directories
  and existing tools, confirms availability and source consent, then runs the
  authorized APK through intake/validation. This is not publication permission.
- **Optional delivery:** separately review immutable GitHub Releases identity and
  rights/consent before any public upload. Verify actual release asset digest,
  immutable status and old-live behavior. No Actions/LFS billing assumed.

B2-specific prerequisite, if pursued: maintainer-controlled signup with no
payment method only after authoritative terms/support establish hard no-charge
behavior for storage, requests, downloads and features. This issue authorizes
neither signup nor probes. Then separately review restricted credentials,
private bucket, version-aware recovery and bounded broker tests. If evidence
cannot establish zero exposure, reject B2 for this requirement.

## Consequences

The large APK can progress toward private validation without a new cloud bill,
subject to implementation, measured capacity and operator availability. Browser
upload and remote private hosting remain unresolved. This is an explicit pilot
scope reduction, not a claim that cloud storage has been solved or deployed.
Maintainer contract approval, independent PR review and FE agreement for visible
changes remain required. No source/dependency/CI changes or activation here.
