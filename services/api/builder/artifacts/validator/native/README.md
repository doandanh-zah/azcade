# Isolated native APK structural inspection

Issue #169. `inspectApk` returns structural identity only. It has no HTTP,
queue, lease, database, scanner, deployment or publication integration. It never
sets Artifact validationStatus. Scanner policy, quarantine, full validator
operational proof and activation remain outstanding. Identity establishes no
malware clearance, Unity provenance, rights or distribution consent.

Trusted server callers supply canonical absolute paths within a private SSD job
directory, declared claims and an explicit cap at most 52,428,800 bytes. These
paths/configuration must never come from a request. The job directory and its
ancestors must be server controlled, without concurrent writers. Prior package,
signer and version bindings come only from persisted accepted server state. The
inspector rejects symlink/path aliases, streams and bounds the actual bytes into
its own private read-only snapshot, and hashes that snapshot while copying.
Native tools inspect exactly this copy. Successful results contain actual
byteLength, sha256, packageName, versionName, positive safe versionCode and
exactly one signingCertificateSha256. Unknown manifest/signature formats fail
closed; certificate rotation is unsupported.

`ManifestIdentity.java` uses AndroidBinXmlParser from the existing pinned
apksigner JAR. Java 17 source-file launch compiles only this trusted helper in
private scratch inside the same sandbox, never APK code. It validates root,
attribute namespace/type/resource ID in both directions, inspecting protected
resource IDs before ignoring unknown names. Case aliases, mismatched namespaces,
names or IDs and duplicate protected IDs fail closed. VersionCode combines the
unsigned low 32-bit field and optional major field, with a positive safe-integer
bound checked before shifting; zero major applies only when its protected ID is
absent. Exact binary attribute strings use strict UTF-8 encoding and Base64
framing; quotes, backslashes and Unicode cannot inject alternate key/value
fields. Human-readable aapt2 badging is not an identity source. The helper is a
fourth source file authorized in the issue revision plan; no dependency was
added.

`InspectionFailure.code` separates retryable infrastructure `unavailable` from
`path`, `size`, `hash`, `manifest`, `signature`, `package`, `signer`, `version`.
Do not expose native output or paths in public errors. Unsupported hosts or
changed/missing pinned tool binaries fail unavailable, without fallback. Only
exact helper `INVALID_MANIFEST` and the measured unsigned APK diagnostic are
definitive native rejections. Unknown nonzero exits, compiler/launcher errors
and resource exhaustion remain unavailable. Other invalid signature forms may
therefore need investigation rather than a permanent failed-game classification.
This intentionally conservative distinction never passes them.

## Measured local platform

Verified 2026-12-16 with the installed SDK and JDK, no downloads/dependencies:

- SSD SDK build-tools 37.0.0, actual aapt2 `2.20-15087165`, apksigner `0.9`.
- Java 17 at `/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home`.
- Executable aapt2, apksigner JAR and Java executable SHA-256 pins are in
  inspect.ts. JDK libraries/SDK files are trusted administrator-owned runtime
  prerequisites, not untrusted job contents. Pins identify this installation;
  they are not an upstream provenance attestation.
- `/usr/bin/sandbox-exec` denies network and default filesystem access, allows
  read-only system/runtime/tool files plus the snapshot, and permits writes only
  to exact private scratch (plus `/dev/null`). macOS additionally requires
  directory metadata and literal `/` reads for dyld startup. These grant no user
  file contents. Broad mach lookup is needed by the platform runtime.
- Child env uses clearEnv with only TMPDIR and C locale; cwd, Java user.home and
  java.io.tmpdir use scratch. HOME is not repurposed. No credentials are read or
  forwarded. Java heap is 128 MiB. Each invocation has 15-second deadline and 64
  KiB per pipe; timeout, signal or output overflow kills the child and returns
  unavailable. No APK/dex code or shell command is executed.

## Reproduce

From SSD checkout with Deno 2.9.8:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno test -A --config supabase/functions/api/deno.json services/api/builder/artifacts/validator/native/inspect.test.ts
deno check --config supabase/functions/api/deno.json services/api/builder/artifacts/validator/native/inspect.ts
deno lint --config supabase/functions/api/deno.json services/api/builder/artifacts/validator/native
deno fmt --check --config supabase/functions/api/deno.json services/api/builder/artifacts/validator/native
```

Native tests need filesystem, subprocess and loopback listener permission. They
generate synthetic signed APKs via existing aapt2/android.jar/keytool and
apksigner. Ephemeral synthetic key passwords use memory/child env, never argv;
keys and binaries stay in private SSD test directories and are removed in
finally. They never use service credentials or real user APKs. Tests cover
same-signer version increase, actual different-package/signer fixtures,
unsigned/corrupt bytes, claim mismatches, path alias/escape, missing sandbox,
actual re-signed binary string-pool/resource-map alias mutations (including
versionCodeMajor renamed with its resource ID retained), protected name/ID and
namespace mismatches, combined safe major versions and unsafe major rejection,
exact apostrophe/space, double-quote, backslash, Unicode and key-injection
version names, real Java heap exhaustion/launch failure, time/output bounds,
empty child env, canary denial and live loopback denial (with a successful
unconfined control). This is native unit evidence, not full upload activation or
a live provider end-to-end test.

Current official references read for this implementation:
[apksigner](https://developer.android.com/tools/apksigner) and
[AAPT2](https://developer.android.com/tools/aapt2). Binary output is verified
against actual fixtures rather than inferred from SDK package labels.
