# SSD Linux scanner preflight (#194)

Measured on 2026-12-16. This attempt stops before VM creation because the
standard downloader's SSD-only storage requirement is not established. No
scanner, signature database, container resource control or APK validation has
run. This document grants no upload activation or malware clearance.

## Observed host and path behavior

- The external volume was mounted at `/Volumes/Extreme SSD`; `df -h` reported
  862 GiB available at preflight. This is host free space, not provider
  capacity.
- Existing binaries: Colima 0.10.1 (commit
  `ed905203afdbc6fd4eae6cc301918099ff31e86e`), Lima 2.1.0 and Docker under
  `/opt/homebrew/bin`. No tool was installed or upgraded.
- `colima start --help` documents `--activate=false`, `--ssh-config=false`,
  `--mount none` and `--port-forwarder none`. These were inspected, not used to
  launch a VM. The existing default profile was not started or changed.
- A read-only `limactl info --yq '.limaHome, .limaCacheDir'` with external
  `COLIMA_HOME`, `COLIMA_CACHE_HOME`, `LIMA_HOME`, `XDG_CACHE_HOME` and
  `DOCKER_CONFIG` returned the requested external Lima home and `null` for the
  nonexistent cache-info field. The null is not evidence of cache relocation. No
  HOME override or internal symlink was made.

The proposed operational root was `$AZCADE_SSD_ROOT/.azcade-tools/linux194`,
with distinct `colima`, `cache`, `lima`, `xdg-cache` and `docker` subpaths.
Supplying those variables alone does not prove all downloads stay there.

## Downloader blocker

[Colima's configuration documentation](https://www.colima.run/docs/configuration/)
describes its home override. Its
[FAQ](https://github.com/abiosoft/colima/blob/main/docs/FAQ.md) also documents
Colima cache and Docker-client directories. Lima has a separate download cache:
its [internal-layout documentation](https://lima-vm.io/docs/dev/internals/)
identifies the macOS path as `~/Library/Caches/lima`, without an XDG override.

The installed version's upstream source confirms the distinction:

- [Lima v2.1.0 DownloadFile](https://github.com/lima-vm/lima/blob/v2.1.0/pkg/fileutils/download.go)
  selects `downloader.WithCache()` for remote files.
- [Lima v2.1.0 WithCache](https://github.com/lima-vm/lima/blob/v2.1.0/pkg/downloader/downloader.go)
  obtains `os.UserCacheDir()` and appends `lima`; it does not consult the Colima
  cache override. A separate programmatic `WithCacheDir` exists, but this
  invocation path does not select it.

Therefore the standard remote-image provisioning path was not launched. No
internal cache was moved, patched or redirected, and no default VM, Docker
context, mount or SSH configuration was modified. No owned VM exists to stop.
This identifies the inspected path's blocker, not impossibility of every
SSD-backed Linux provisioning method. A future attempt needs a separately
verified local-image/dependency path that avoids that cache, or an approved
runtime whose complete storage paths can be controlled.

## Explicitly unrun

The
[official ClamAV Docker guidance](https://docs.clamav.net/manual/Installing/Docker.html)
and official image registry were consulted, but no image was pulled or selected
by digest. No image provenance, signed database freshness or engine identity was
verified locally. No synthetic APK, EICAR or archived-EICAR scan ran.

The required 1 GiB RAM without swap, two CPU, 120-second wall timeout, 512 MiB
total writable scratch and 50 MiB input controls remain untested. Network
denial, read-only input/root, unprivileged execution, PID limits, archive
limits, RSS and cgroup peaks also remain unmeasured. No limit was raised to
obtain a passing result. The existing macOS structural inspector and
package-signature evidence do not substitute for these checks. Lease/scanner
evidence integration, quarantine policy and publication permissions remain
separate prerequisites.
