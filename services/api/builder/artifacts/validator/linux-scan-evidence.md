# SSD Linux scanner evidence (#194)

Measured 2026-12-16. Actual sample scans ran in a separate SSD-backed Linux VM
with container resource limits. This does not activate uploads, establish
malware safety or complete lease/scanner integration.

## Provisioning and corrected path incident

Existing tools were Colima 0.10.1 (ed905203afdbc6fd4eae6cc301918099ff31e86e),
Lima 2.1.0 and Docker. The external volume had 862 GiB available at preflight.
No tool was installed internally and no default profile was operated.

The first owned profile, `p194`, used COLIMA_CACHE_HOME without XDG_CACHE_HOME.
That was incorrect for installed Colima 0.10.1: it reused an internal cache
image whose modification time was 2026-10-26 and mounted that cache read-only.
The profile was stopped immediately; no scanner image was pulled there. The
existing internal cache was not modified, moved or deleted. This first attempt
is not counted as SSD-only proof.

Pinned
[Colima 0.10.1 configuration source](https://github.com/abiosoft/colima/blob/v0.10.1/config/files.go)
uses XDG_CACHE_HOME for its cache. Its
[disk-image code](https://github.com/abiosoft/colima/blob/v0.10.1/environment/vm/lima/disk.go)
validates an explicit local image against the embedded SHA-512. This avoids the
separate
[Lima remote-download cache](https://github.com/lima-vm/lima/blob/v2.1.0/pkg/downloader/downloader.go).
Colima disables Lima's containerd download path and uses the existing bundled
Linux guest agent.

The corrected profile `p194b` used explicit external paths under
`$AZCADE_SSD_ROOT/.az194`: COLIMA_HOME=colima, LIMA_HOME=lima,
XDG_CACHE_HOME=cache, DOCKER_CONFIG=docker, TMPDIR=tmp. COLIMA_CACHE_HOME was
also supplied but is not the controlling override in this version. HOME was not
changed. Startup used activate=false, ssh-config=false, mount=none,
port-forwarder=none, VZ, two CPUs, 4 GiB VM RAM, 8 GiB root and 12 GiB data
disk. The VM allowance is distinct from the scan's hard 1 GiB limit.

A copy of the existing cached base image was placed on SSD and supplied through
--disk-image. Its SHA-512 matched Colima's embedded expected value:
`9bfcd83dadc9bef46aaf44374624986bab4c948428ff7d4146a854f2bb77a2fc4f16ebd96e7c5ff1a855a70458c44e89da05f79c2d501525e6113d9ae9efa7da`.
The generated Lima YAML selected that local SSD image, only the external cache
read-only mount, and containerd system/user=false. Root/data disks, sockets,
logs, Docker client context and guest Docker layers/volumes were on SSD. No HOME
or internal temporary directory was mounted in the corrected profile. Both owned
profiles were stopped afterward; owned disks remain for review.

## Engine and official databases

The
[official ClamAV container](https://docs.clamav.net/manual/Installing/Docker.html)
`clamav/clamav:1.5.5_base-debian13-slim` was pulled for linux/arm64 from the
upstream namespace. The registry digest was
`sha256:e0fd14a48dc3188cf87fd366c444492257525066d4ab37b9b6a2d4365104be80`;
subsequent commands used that immutable digest. clamscan reported 1.5.5. This
records authenticated registry origin/content identity, not a separate image
code-signing attestation.

FreshClam downloaded official databases into the owned azcade194-db volume; its
database tests passed. sigtool --info independently reported Verification OK for
all three. At the scan time, the daily database was about 4 h 36 min old. Older
main/bytecode build dates are recorded, not presented as freshly built.

| Database | Version | Build UTC        | SHA-256                                                          |
| -------- | ------- | ---------------- | ---------------------------------------------------------------- |
| daily    | 28213   | 2026-12-16 06:28 | 83698ee91f3bdaa1351acfbed158ae82dd4659c83aee5ff706137631c56c2703 |
| main     | 63      | 2025-12-16 23:18 | 0b2182d229f46981ec8f535382222f7c9dfdd656b250ad47988b910a8d302365 |
| bytecode | 339     | 2025-09-11 12:29 | 6d4aa01f219e988060fc419f495d07f27e0cdf1a2cccc065971da922c76f7ffb |

## Actual bounded scan and controls

The scan container used network=none, read-only root/input/database, UID/GID
1000, cap-drop=ALL, no-new-privileges and a single 512 MiB noexec/nosuid/nodev
scratch tmpfs. No provider or app secrets were passed. Observed cgroup values:

- memory.max=1073741824, memory.swap.max=0;
- cpu.max=200000 100000 (two CPU equivalents), pids.max=64;
- scratch filesystem size=524288 KiB.

A harmless no-code synthetic APK was built and signed using the existing Android
37.0.0/JDK17 toolchain on SSD. The test key password existed only in child
environment, and the ephemeral private key was removed after signing. APK/dex
code was never executed. Standard EICAR and ZIP-wrapped EICAR controls were
placed in the owned read-only input volume.

At 11:03:41 UTC, timeout 120 invoked clamscan with database=/db, tempdir=/work,
alert-exceeds-max=yes, alert-encrypted=yes, max-filesize=50M and
max-scansize=200M. The APK reported OK; both EICAR controls were detected. Exit
1 was the expected infected-control outcome, not a clean aggregate result.
Engine summary: three files, two detections, 3,628,208 signatures, 5.946
seconds. Cgroup memory.peak was 1,005,703,168 bytes, with oom/oom_kill=0. This
is cgroup peak usage, not a process maximum-RSS measurement.

Separate controls under the same flags denied an outside-root write and an input
write (exit 1), denied a direct TCP connection (exit 1), and timeout 1 sleep 3
returned 124. The cgroup values establish configured hard memory/CPU/PID bounds;
no deliberate OOM or PID-exhaustion stress was run. The tested timeout uses
SIGTERM; an uncatchable kill deadline for an unresponsive process was not proven
and remains a production prerequisite. Scratch size was inspected, not filled to
exhaustion. No maximum-size 50 MiB APK, malformed/encrypted/archive bomb,
stale-database or all-app workload acceptance was tested. The measured memory
peak leaves limited headroom and does not prove all allowed inputs fit.

An independent review restart did not reach verified readiness within its
60-second observation window; the reviewer then force-stopped the owned VM.
Restart readiness and a repeat scan were therefore not independently verified.
That bounded observation establishes neither a conclusive startup failure nor a
successful scan rerun; the historical sample measurements above remain
unchanged.

Incomplete scans, limit alerts, OOM, timeout or stale update state must remain
unavailable/pending, never clean. Future work must define database update-age
policy and skipped/encrypted/archive failure mapping, bind these observations to
immutable bytes and the leased worker, and review scanner evidence/security
result protocol. No Artifact is passed, no distribution is authorized and no
resource budget was increased by this investigation.
