# SSD pilot admission policy proposal

Issue [#266](https://github.com/doandanh-zah/azcade/issues/266), under
[Decision 0010](../../../../docs/decisions/0010-zero-cost-large-apk-pilot.md)
and the [private intake contract](ssd-intake-contract.md). Proposed and
inactive. The pilot requires operator approval and synthetic acceptance
before activation. Hosted upload stays disabled.

## Capacity inventory

The following is from read-only `azcade-dev` aggregate SQL on 2026-12-17
at 15:23:52 UTC and immediately following boundary/reference queries.
Column inspection preceded data reads.

| Measure | Observed |
| --- | --- |
| Storage buckets | One project bucket, the private APK dev bucket with limit 52,428,800 bytes |
| Project and pilot bucket storage | Same two object rows, 104,857,600 total bytes from provider metadata sizes, zero rows missing a known size, zero archived/delete-marker rows and zero abandoned Storage artifact rows |
| Hosted artifact policy | Disabled, effective-cap approval recorded, configured cap 52,428,800 bytes |
| Hosted intake ledger | Zero uploads, active grants, staging/copy charges, copy intents/observations, artifacts, or jobs |
| Current live/reference inventory | Zero non-null published revision pointers and zero artifact references on revisions |
| Probe ledger | Two 50 MiB probes with 104,857,602 bytes charged each, 209,715,204 bytes total. One verified, one closed incomplete, zero blocking claims |

The verified native PUT accepted 52,428,800 bytes. The 52,428,801-byte
control returned wire HTTP 400 with the recognized effective 413
`EntityTooLarge` envelope and zero observed oversize bytes. The earlier
wire HTTP 400 result remained unknown and was closed incomplete. Closing
that probe retained the full charge. The global budget counts the full
209,715,204 bytes once, including the observed objects it covers. The
Storage byte count is an inventory check, neither extra ledger consumption
nor account-wide unused quota. An unexplained object or unknown size
blocks admission until reconciled against the ledger.

The read-only snapshot establishes bucket and boundary evidence, current
project object metadata and reservation state. Organization plan, exact
remaining organization storage/egress and physical backend bytes are
unverified by these queries. Local intake makes no new hosted object,
probe or delivery traffic. Reuse the existing control-plane ledger within
its approved service. No assumption of unused hosted quota supports
this proposal.

[PR #263 synthetic evidence](validator/ssd-pilot-evidence.md) measured
925,246,832,640 bytes available on the outer SSD and 2,138,984,448 bytes
available inside a mounted encrypted 2 GiB logical sparse image. The outer
volume ignored ownership, while the mounted image enforced it and read
back the synthetic file after detach/reopen. A read-only `df -k` of the
outer SSD during #266 reported 902,229,204 available 1 KiB blocks
(923,882,704,896 bytes). These observations establish available blocks
at those times. They leave protected physical allocation and current
usable space on the production pilot mount unmeasured. No existing
image or scanner VM was mounted, started or changed for #266.

## Shared admission limits

| Setting | Proposed pilot value |
| --- | --- |
| Local input maximum | 128 MiB (134,217,728 bytes), with each local slot bounded by the exact declared length B |
| Shared per-owner Q | 768 MiB (805,306,368 bytes) |
| Shared global G | 1 GiB (1,073,741,824 bytes), including all retained probe charges |
| Active intake work | One unresolved operation globally and per owner, with one local validator job at a time |

The same policy lock serializes hosted grant, probe and local admission.
Count an active hosted grant, an unresolved local intake (including its
queued/running validation) or an unfinished probe as occupying the single
pilot slot. A probe that still blocks under the current rules blocks local
admission too. If one is running, another owner cannot begin. Keep unknown
operations active until writers are fenced and closure is durable. A closed
quarantine can stop occupying a slot while its bytes remain charged. A
replay uses its original command, job and reservations. A fresh command
needs the open slot and a fresh reservation. This tightens the contract's
three-active upper bound for the initial pilot.

Charge the owner for all retained hosted/local staging, final, failed,
quarantined and unresolved capacity. Charge the global total for those
bytes across every owner plus all retained probe charges. Reserve 2B for
each local command. A hosted grant, if ever separately approved, still
reserves twice its provider-enforced capacity and must participate in
this accounting before any coexistence. Preserve the existing hosted
limits and disabled policy while this proposal is inactive. Hold a local
slot's charge until the sealed final is observed or the staging/deletion
state is durably settled under the intake contract. An unresolved write
blocks a new attempt. After verified closure, a retained pair still
requires its charge alongside the next reservation. Retain an old live
copy and any referenced buffers throughout replacement. The live pointer
moves only under the separately authorized publication workflow.

| Scenario using the 105,682,604-byte candidate | Owner bytes | Global bytes with observed probes |
| --- | ---: | ---: |
| First staging and final reservation | 211,365,208 | 421,080,412 |
| Old live final and replacement reservation (old staging durably absent) | 317,047,812 | 526,763,016 |
| Old live final, fenced/closed replacement with both slots retained, corrected attempt | 528,413,020 | 738,128,224 |
| Old pair retained, fenced/closed replacement pair retained, corrected attempt | 634,095,624 | 843,810,828 |
| Same three pairs at full 128 MiB each | 805,306,368 | 1,015,021,572 |

The maximum case reaches Q and leaves 58,720,252 bytes below G before
other owners or future probes. Availability depends on rechecking total
charges. A first-run-only limit of 300 MiB Q and 512 MiB G would admit
the first reservation against this snapshot, but keeping even the old
live final with a same-size replacement exceeds that Q by 2,475,012 bytes.
A lower input cap that still fits the APK cannot reduce the exact 2B
reservation for this file. First-run arithmetic supplies neither a
safe replacement policy nor the missing host evidence.

## Physical admission

Use a dedicated 2 GiB encrypted APFS pilot image with a physically
allocated backing file on the approved SSD. Before use, measure
allocated blocks on the SSD rather than logical length, and prove that
inner writes at the pilot maximum, followed by a remount, preserve that
backing allocation and sealed contents. The existing diagnostic sparse
image measured logical capacity. Its evidence is insufficient for this
physical requirement. Pin the outer SSD, backing file and mounted private
volume identities. Disable admission if any identity or allocation
changes, or if host permission to protect the backing image is uncertain.

Use dedicated image space, exclusive to the operator intake process.
At each admission and immediately before I/O, require inner available
bytes minus worst-case remaining allocation on already admitted local
slots and the new 2B reservation to cover 256 MiB of free filesystem
margin after worst-case writes. Count actual allocated blocks and
unallocated promises only once. If the source is in the image, include
its existing physical usage in the free-space check and separately
bound any remaining import allocation to one 128 MiB source. An import
may not begin outside this same preflight or overlap another active
operation. For a clean layout, the 768 MiB local payload ceiling plus
128 MiB source and 256 MiB free margin needs 1,152 MiB available
before those allocations. Filesystem metadata and temporary allocation
are measured in the synthetic run. The 256 MiB margin is a proposal,
subject to the measured write/high-water results. Do not release it
for payload. Stop the sole writer on a failed preflight or low water
mark, and reconcile partial bytes before accepting more work.

After allocating the intake image, require 4 GiB available on the outer
SSD after reserving any remaining VM backing growth under the approved
profile, and at least 1 GiB available independently in each guest root
and data filesystem at start and after the bounded job. These are
proposed operational floors. SSD availability alone cannot reserve
VM disk space. Measure the physical allocations on the SSD and the
guest filesystems before, at peak and after stress. Enforce a physical
VM growth budget outside the intake image by preallocating any guest
backing growth used by the profile on a separate operator test instance.
Bound all persistent writes, including VM/container logs, and verify
that host writes stop at their limit even under full guest allocation
or low space. The existing scanner evidence records logical 8 GiB root
and 12 GiB data disks, and a separate 512 MiB disposable tmpfs fill.
It does not establish guest free space, backing allocation or combined
native-tool high-water marks.
[VM evidence](validator/linux-scan-evidence.md).

The worker uses the contract's candidate 2 GiB cgroup memory, zero swap,
512 MiB disposable scratch and 120-second whole-job deadline, with
the SSD also housing tools, disks, caches and logs. Scratch consumes
cgroup memory and must be tested with the scanner and native tools at
the same time. Pin the tools, measure memory and scratch peaks, and
verify bounded termination and worker stop before reuse. No writable
home, internal-disk fallback, network, or APK execution is needed.

Before any real intake, demonstrate the protected backing path on this
host, a recovery copy with separately budgeted space and its restore
procedure, measured host/guest pressure near the proposed floors, and
verified remount cross-UID denial. These requirements remain open.
A smaller payload allowance alone cannot resolve mount ownership,
backing-image protection, interrupted-write recovery or combined
scanner/VM pressure.

## Operator-only synthetic acceptance

1. Use an independently named operator-owned synthetic image and an
   isolated test instance on the SSD. Use a harmless canary and
   synthetic payloads. Leave existing images, drives, ACLs and the
   shared VM as found. Require encryption at rest on the image and
   ownership enabled on the mounted volume. Confirm the actual image,
   backing volume and file identities, mode 0700 on intake directories,
   mode 0600 on files, umask 077 and ACLs with no unintended grant.
2. While mounted, use an existing distinct, unprivileged local UID
   under operator control. Record only that its effective UID differs
   from the operator. From that UID, attempt directory listing,
   direct-path read, file creation, write and rename inside the mount,
   and verify access is denied and the operator can still read the
   original hash. Use a disposable test backing image to verify this UID
   cannot replace or delete the backing file. If the enclosing SSD mode
   cannot enforce this, require a protected backing path before use.
   Do not substitute a second process using the operator's UID.
3. Verify operator readback after detach/reopen and unavailable mount
   handling. Use a distinct wrong passphrase to verify locked images
   reject access. Keep passphrases, real paths and identities out of
   shell history, process arguments, receipts and logs. Exercise loss
   or identity substitution only on the disposable test setup. Restore
   a verified copy and check the retained live canary identity and hash.
4. With a disposable ledger and synthetic live predecessor, admit an
   input exactly at B, reject B+1 before persisting the extra byte,
   and exercise close, quarantine, crash, restart and reconciliation.
   At 128 MiB for each reserved slot, prior owner charges of 536,870,912
   bytes reach Q exactly. Add one byte and reject. At that reservation,
   prior non-probe global charges of 595,591,164 bytes plus the observed
   209,715,204-byte probe balance reach G exactly. Distribute prior
   charges across owners to isolate the global check. Add one byte and
   reject. Exercise two racing admissions and feed a fourth request
   while the original is still unresolved. Exactly one operation may
   occupy the slot. Keep prior live bytes readable and unchanged
   throughout. Unknown writes remain charged and block until fenced.
5. Run the maximum permitted synthetic input through archive guard,
   native manifest/signature checks and scanning under simultaneous
   scratch and VM disk pressure. Exercise the physical space floors
   and one allocation block below each floor on disposable filesystems.
   Verify safe refusal or bounded stop, measured host/guest high-water
   marks, zero leaked writers on restart, and durable readback of the
   predecessor. Record only aggregate bytes, timings, fixed outcomes
   and receipt IDs cleared for internal use.

No mounted cross-UID, preallocation, combined native-tool stress or real
input run was performed in #266. Results here support a policy proposal
and define the data needed before activation.

## Read-only inventory reproduction

Inspect `information_schema.columns` first for the tables below. Run on
`azcade-dev` as an authorized operator. Return aggregates and counts only.
The migration sources define the [probe closure/blocking rule](../../../../supabase/migrations/20261216110000_storage_probe_closures.sql)
and [hosted quota policy](../../../../supabase/migrations/20261215222905_builder_artifacts.sql).

```sql
select count(*) as objects,
       count(*) filter (where (metadata->>'size' ~ '^[0-9]+$') is not true) as unknown_size,
       coalesce(sum(case when metadata->>'size' ~ '^[0-9]+$'
                         then (metadata->>'size')::numeric end), 0) as bytes
from storage.objects;
select count(*) as buckets,
       min(file_size_limit) filter (where id = 'azcade-private-apk-dev' and not public) as cap
from storage.buckets;
select count(*) as uploads, coalesce(sum(staging_charge), 0) as staging,
       coalesce(sum(copy_charge), 0) as copies,
       count(*) filter (where copy_unresolved or expires_at > now()) as active
from azcade_builder.artifact_uploads;
select count(*) as probes, coalesce(sum(p.charge), 0) as charged_bytes,
       count(*) filter (where p.evidence->>'outcome' = 'verified') as verified,
       count(c.probe_id) as closed,
       count(*) filter (
         where p.claimed_at is not null and (p.evidence is null or
           (p.evidence->>'outcome' = 'unknown' and c.probe_id is null))
       ) as blocks_admission
from azcade_builder.storage_probes p
left join azcade_builder.storage_probe_closures c on c.probe_id = p.id;
```
