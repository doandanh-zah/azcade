# Private scanner feasibility (#186)

Measured on 2026-12-16 on the local macOS host. This investigation is blocked
before engine execution. It supplies no malware scan, clean-APK result, resource
benchmark, signature-database freshness evidence or activation approval.

## Package verification and relocation attempt

The [official downloads page](https://www.clamav.net/downloads) identified
ClamAV 1.5.5 as latest stable. The package was downloaded over HTTPS from
`https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.5.5/clamav-1.5.5.macos.universal.pkg`.
Operational artifacts live only at `$AZCADE_SSD_ROOT/.azcade-tools/scanner186`.
No installer scripts, internal installation or VM change occurred.

Package SHA-256:
`b69eecbfc4eba394d7ee44b07abe9d0215801c14819465876b6e5c739205fb51`. This records
identity; provenance was verified separately:

- `pkgutil --check-signature clamav-1.5.5.pkg` reported an Apple-issued
  distribution certificate, trusted notarization and trusted timestamp
  `2026-11-17 18:07:36 +0000`.
- Installer signer: `Developer ID Installer: Cisco (DE8Y96K9QP)`, chained
  through Developer ID Certification Authority to Apple Root CA. Leaf SHA-256:
  `c59adfccf1102477877f0b2a8355f3441a1365ca3f0b13ca82b8f94e4ef1fa67`.
- `pkgutil --expand-full` extracted payloads into the SSD directory only.
- `codesign --verify --strict --verbose=2` accepted extracted `clamscan`.
  `codesign -d --verbose=4` identified Cisco application signer/team
  `DE8Y96K9QP`, arm64/x86_64 architectures and hardened-runtime flag `0x10000`.

Programs are under
`extracted/clamav-1.5.5.macos.universal-programs.pkg/Payload/usr/local/clamav`;
libraries use the corresponding `universal-libraries.pkg` path. Running the
unmodified extracted `bin/clamscan --version` aborted in dyld:
`Library not loaded: @rpath/libclamav.12.dylib`. `otool -l` reports the absolute
`LC_RPATH` `/usr/local/clamav/lib`. The SSD library symlink exists and points to
`libclamav.12.1.0.dylib`. A retry with `DYLD_LIBRARY_PATH` set to the SSD
library directory still resolved only the internal `/usr/local` location and
aborted. No binary patching, ad-hoc signing or internal symlink was used to
bypass this. This proves failure of the tested relocation, not impossibility of
all methods.

## Unrun checks and operational prerequisite

The engine could not start, so official signature databases were not provisioned
and no APK, EICAR, archived EICAR or malformed-archive scan ran. Maximum RSS,
scan time, archive-limit behavior and sandbox network controls remain
unmeasured. No mocked scan or custom signature database substitutes for these
checks.

The native structural inspector establishes no malware result. Its macOS sandbox
and Java heap configuration do not establish hard ClamAV process RSS/core or
scratch-volume bounds. Combined worker limits of 1 GiB, two cores, 120 seconds,
512 MiB scratch and 50 MiB input remain unproven here.

Next requires a separately reviewed SSD-backed Linux runtime with hard resource
bounds and an authenticated official ClamAV build, or a verified relocation
method preserving upstream identity. No VM was started. Before activation,
obtain verified official signature databases, record versions/age and run actual
synthetic signed APK, EICAR, archive/error/limit controls inside that isolation.
The
[official scanning guide](https://docs.clamav.net/manual/Usage/Scanning.html)
describes ClamScan and signature database prerequisites. Successful exit must
not hide skipped, encrypted, truncated or over-limit content.

Proposed later mapping, not approved policy: known detection quarantines with a
sanitized security failure; incomplete scan, stale database, timeout or
infrastructure uncertainty remains pending for recovery. Only complete scans
with immutable-byte binding and versioned scanner evidence contribute to
validation. No-detection guarantees neither malware safety, gameplay
correctness, ownership nor distribution permission. The current internal report
has no scanner-evidence field or security-specific result code; integration and
quarantine policy require a separate reviewed API change. No Artifact is marked
passed and uploads/publication remain disabled by this work.
