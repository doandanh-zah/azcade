# SSD intake and large-input scan evidence (#259)

Measured 2026-12-17 with synthetic inputs only, using installed tools and the
existing SSD-backed scanner. Decision 0010 remains proposed. The existing
scanner limits do not support the proposed 128 MiB input. No real APK was
copied, scanned, installed, executed or published. No app policy, hosted
service, billing or deployment changed.

## Private storage

The physical external APFS volume reported `Owners: Disabled`,
`Encrypted: No` and 925,246,832,640 bytes of container free space at
preflight. Its POSIX directory modes alone cannot establish private intake.
The existing volume was left as configured.

A new AES-256 encrypted, 2 GiB logical sparse disk image was created on the
SSD. Mounting it with the default mount point and `-owners on -nobrowse`
yielded APFS with ownership enabled and 2,138,984,448 bytes of free space.
The custom mount-point attempt returned permission denied. The mounted APFS
volume itself reported `Encrypted: No`; the enclosing image reported
`encrypted: YES`. The image was encrypted at rest.

With an operator process umask of 077, the intake directory and synthetic
27-byte file reported 0700 and 0600 with the operator as owner. After
detachment an incorrect passphrase failed authentication. Reopening with
the original passphrase returned the same synthetic SHA-256, and the image
was detached again. The passphrase existed only in process memory and was
discarded. Apple documents encrypted disk images and passphrase-based
mounting. [Disk Utility guide](https://support.apple.com/en-ie/guide/disk-utility/dskutl11888/mac)

This establishes operator readback, recorded mount permissions and denied
unlock with an invalid passphrase. The host required authentication to run
a second local UID, so live cross-UID denial while mounted remains untested.
The outer volume's ownership setting also means the image's mode alone
cannot protect the ciphertext from deletion or replacement. The measured
free space is a point-in-time observation, with no reservation, backup,
retention budget, recovery procedure or global quota selected.

## Existing Linux scanner

The SSD-only Lima/VZ instance from [#194](linux-scan-evidence.md) started
from stopped in about 10 seconds, and reached Docker readiness again in 10
seconds after a graceful stop. The VM was stopped after testing. Docker Server 29.2.1 used the existing guest
ext4 data disk backed by the external SSD. The instance retained its two
vCPUs and 4 GiB RAM. The tool image was the cached official ClamAV 1.5.5
Linux arm64 digest recorded in #194. No image was pulled. Existing signature
and sample-input volumes were mounted read-only. Fixture hashes matched on
the SSD host and guest.

At 10:28 UTC, `sigtool --info` returned Verification OK for daily 28213,
main 63 and bytecode 339, with all three SHA-256 values matching #194.
Daily was published 2026-12-16 at 06:28 UTC, 28 hours before verification.
The snapshot met the proposed daily publication age of at most 72 hours
and verification age of at most 24 hours at run time. This was signature
verification of a cached snapshot. A remote refresh and stale-snapshot
handling were outside this test.

Each scan used one container at a time with network disabled, read-only
root/database/input, UID/GID 1000, dropped capabilities, no new privileges,
two CPU equivalents and 64 PIDs. Cgroup swap was zero. It used a disposable
512 MiB tmpfs with noexec/nosuid/nodev and GNU `timeout --signal=KILL 120s`.
A process ignoring SIGTERM was killed with exit 137 at both the
two-second and full 120-second control deadlines. The 120-second run had
zero OOM kills. Filling scratch wrote exactly 536,870,912
bytes before the next write failed with ENOSPC. A new container started with
empty scratch. Attempts to write to root, database and input each failed.
The scratch-fill and kill controls ran separately from ClamAV.

## Existing memory and scan-size limits

128 MiB equals 134,217,728 bytes. Only the test container's scanner
`MaxFileSize` was set to 128 MiB for candidate-input cases. The baseline
kept 50 MiB. All cases in this table kept `MaxScanSize=200M`. Peak is
cgroup memory usage in bytes, including filesystem cache.

| Synthetic case | Memory cap | Result | Scan time | Peak bytes |
| --- | ---: | --- | ---: | ---: |
| 128 MiB raw, 50 MiB file limit | 1024 MiB | Exit 2, MaxFileSize, zero files scanned | 6.356 s | 1,006,768,128 |
| 128 MiB raw, 128 MiB file limit | 1024 MiB | Exit 0, one file scanned | 9.030 s | 1,041,498,112 |
| 128 MiB stored ZIP, one benign entry | 1024 MiB | Exit 137, cgroup recorded one OOM kill | — | 1,073,741,824 |
| Same stored ZIP after VM restart | 1024 MiB | Exit 137, one OOM kill | — | 1,073,741,824 |
| Same stored ZIP | 1536 MiB | Exit 1, MaxScanSize, zero OOM kills | 9.463 s | 1,538,043,904 |
| Approx. 200 KiB ZIP with one 201 MiB deflated entry | 1024 MiB | Exit 137, one OOM kill | — | 1,073,741,824 |
| Same deflated ZIP | 1536 MiB | Exit 0, engine reports 272.84 MiB scanned | 16.298 s | 1,176,268,800 |
| 128 MiB plus one byte | 1536 MiB | Exit 2, MaxFileSize, zero files scanned | 5.637 s | 1,005,563,904 |
| Encrypted ZIP | 1536 MiB | Exit 1, encrypted-archive heuristic | 6.516 s | 1,005,498,368 |
| ZIP-wrapped EICAR | 1536 MiB | Exit 1, known test signature | 5.859 s | 1,005,563,904 |

The 1536 MiB stored-ZIP result left about 69 MiB of cgroup headroom before
the scan-size heuristic stopped the scan. The engine's zero exit for a
201 MiB inflated ZIP entry under the 200 MiB setting shows that the
configured scanner limits cannot serve as hard ZIP expansion bounds.
The engine documents MaxScanSize and MaxFileSize as scanner controls.
[ClamAV scanning guide](https://docs.clamav.net/manual/Usage/Scanning.html)

Adding EICAR as the final member of the 201 MiB expanded control yielded
a detection in 16.817 seconds at 1536 MiB, peak 1,175,990,272 bytes. The
scanner issued no size-limit alert. The byte boundary, encryption heuristic and known
signature were distinct controls.

## Diagnostic candidate container

A separate test configuration used 2048 MiB RAM with zero swap,
`MaxFileSize=128M` and `MaxScanSize=448M`. The CPU, process, 512 MiB
scratch and 120-second settings were unchanged. This tested a potential
budget without changing any live limits. The 699-entry representative ZIP
used harmless random and zero-filled bytes. It measured 105,613,133 bytes
on disk, 329,689,002 expanded bytes and a 58,172,120-byte largest member.
Its synthetic SHA-256 was
`bfd06bd919edb85aaad4812e4a746289d45452cb557a8d56711f6698fc53809e`.

| Synthetic case | Result | Scan time | Peak bytes |
| --- | --- | ---: | ---: |
| Representative 699-entry ZIP | Exit 0 | 16.019 s | 1,227,792,384 |
| Exact 128 MiB stored ZIP | Exit 0 | 13.189 s | 1,310,212,096 |
| 480 MiB expanded ZIP with benign members | Exit 1, MaxScanSize | 13.153 s | 1,132,204,032 |
| 480 MiB expanded ZIP with EICAR as the final member | Exit 1, known test signature, no size-limit alert | 11.843 s | 1,132,191,744 |
| 128 MiB plus one byte | Exit 2, MaxFileSize, zero files scanned | 5.901 s | 1,005,502,464 |
| Encrypted ZIP | Exit 1, encrypted-archive heuristic | 6.146 s | 1,005,498,368 |

The cgroup reported zero OOM kills for these runs. The stored ZIP had
about 799 MiB of memory headroom in this test container. The representative
sample establishes scan feasibility for that byte layout. Android manifest
and signer inspection, a complete native validator job, malformed/nested
archive handling, and combined scratch pressure remain unverified.

Before proposing pilot activation, the intake contract needs stream limits
on compressed bytes, actual expanded bytes, per-entry bytes, entry count
and supported nesting. Header sizes alone cannot enforce those limits.
Reject unsafe or unreadable ZIP structure before treating any scanner
report as complete. Bind verification to the sealed source bytes and keep
unsupported, resource-limited, stale or otherwise incomplete work pending.
The current 1 GiB policy cannot accept the candidate 128 MiB size from this
evidence. The larger diagnostic profile supplies numbers for a separate
review with the archive guard and native parser.
