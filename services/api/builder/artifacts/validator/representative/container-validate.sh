#!/usr/bin/env bash
set -u

INPUT_PATH="${INPUT_PATH:-/input/sample.apk}"
EXPECTED_SHA256="${EXPECTED_SHA256:-}"
MAX_FILE_BYTES="${MAX_FILE_BYTES:-134217728}"
MAX_ENTRIES="${MAX_ENTRIES:-4096}"
MAX_ENTRY_BYTES="${MAX_ENTRY_BYTES:-134217728}"
MAX_DECODED_BYTES="${MAX_DECODED_BYTES:-469762048}"
MAX_DB_AGE_SECONDS="${MAX_DB_AGE_SECONDS:-259200}"
PIN_JAVA_SHA256="${PIN_JAVA_SHA256:-d084299892bd3e7475539f726b3296b5a0cbc69c03de356ec2a6f30eee35edb2}"
PIN_APKSIGNER_SHA256="${PIN_APKSIGNER_SHA256:-2defad215d7ff52968a409cde528cdaef7918b115e276b8e3378ca7a178e4180}"
DB_DIR="${DB_DIR:-/db}"
TC_DIR="${TC_DIR:-/tc}"
WORK_DIR="${WORK_DIR:-/work}"

export TMPDIR="$WORK_DIR"
export LANG=C
export LC_ALL=C

emit_cgroup() {
  local peak="unknown"
  local oom="unknown"
  if [ -r /sys/fs/cgroup/memory.peak ]; then
    peak="$(cat /sys/fs/cgroup/memory.peak 2>/dev/null || echo unknown)"
  fi
  if [ -r /sys/fs/cgroup/memory.events ]; then
    oom="$(awk '$1=="oom_kill"{print $2}' /sys/fs/cgroup/memory.events 2>/dev/null || echo unknown)"
  fi
  echo "CGROUP memory_peak=${peak} oom_kill=${oom}"
}
trap emit_cgroup EXIT

reject() {
  echo "OUTCOME=REJECT REASON=$1"
  exit 10
}

indeterminate() {
  echo "OUTCOME=INDETERMINATE REASON=$1"
  exit 20
}

# 0. Verify pinned tools exist and match expected SHA-256
JAVA_BIN="$TC_DIR/jdk/bin/java"
APKSIGNER_JAR="$TC_DIR/lib/apksigner.jar"
ZIP_GUARD_SRC="$TC_DIR/src/ZipBoundsGuard.java"
MANIFEST_SRC="$TC_DIR/src/ManifestIdentity.java"

for f in "$JAVA_BIN" "$APKSIGNER_JAR" "$ZIP_GUARD_SRC" "$MANIFEST_SRC"; do
  [ -r "$f" ] || indeterminate "TOOL_MISSING"
done
command -v clamscan >/dev/null 2>&1 || indeterminate "CLAMSCAN_MISSING"
command -v sigtool >/dev/null 2>&1 || indeterminate "SIGTOOL_MISSING"

ACTUAL_JAVA_SHA="$(sha256sum "$JAVA_BIN" | awk '{print $1}')"
[ "$ACTUAL_JAVA_SHA" = "$PIN_JAVA_SHA256" ] || indeterminate "TOOL_PIN_MISMATCH"
ACTUAL_SIGNER_SHA="$(sha256sum "$APKSIGNER_JAR" | awk '{print $1}')"
[ "$ACTUAL_SIGNER_SHA" = "$PIN_APKSIGNER_SHA256" ] || indeterminate "TOOL_PIN_MISMATCH"

[ -f "$INPUT_PATH" ] && [ ! -L "$INPUT_PATH" ] || indeterminate "INPUT_MISSING"

# Bind immutable bytes before running stages
INPUT_SIZE="$(stat -c %s "$INPUT_PATH" 2>/dev/null || echo -1)"
[ "$INPUT_SIZE" -gt 0 ] 2>/dev/null || reject "INVALID_ZIP"
if [ "$INPUT_SIZE" -gt "$MAX_FILE_BYTES" ]; then
  reject "FILE_TOO_LARGE"
fi
BOUND_SHA256="$(sha256sum "$INPUT_PATH" | awk '{print $1}')"
if [ -n "$EXPECTED_SHA256" ] && [ "$BOUND_SHA256" != "$EXPECTED_SHA256" ]; then
  reject "HASH_MISMATCH"
fi
echo "INPUT sha256=${BOUND_SHA256} bytes=${INPUT_SIZE}"

JAVA_OPTS=(-Xmx256m -XX:-UsePerfData -XX:ActiveProcessorCount=2 "-Djava.io.tmpdir=$WORK_DIR" "-Duser.home=$WORK_DIR")

# 1. Independent actual ZIP entry count and decoded byte guard
ZIP_OUT="$("$JAVA_BIN" "${JAVA_OPTS[@]}" "$ZIP_GUARD_SRC" "$INPUT_PATH" "$MAX_FILE_BYTES" "$MAX_ENTRIES" "$MAX_ENTRY_BYTES" "$MAX_DECODED_BYTES" "$BOUND_SHA256" 2>&1)"
ZIP_RC=$?
if [ "$ZIP_RC" -eq 2 ] || [ "$ZIP_RC" -eq 3 ]; then
  REASON="${ZIP_OUT#REJECT:}"
  REASON="${REASON%%$'\n'*}"
  reject "${REASON:-INVALID_ZIP}"
elif [ "$ZIP_RC" -ne 0 ]; then
  indeterminate "ZIP_GUARD_ERROR"
fi
echo "$ZIP_OUT"

# 2. Trusted AndroidManifest.xml binary parse
MANIFEST_OUT="$("$JAVA_BIN" "${JAVA_OPTS[@]}" --class-path "$APKSIGNER_JAR" "$MANIFEST_SRC" "$INPUT_PATH" 2>&1)"
MANIFEST_RC=$?
if [ "$MANIFEST_RC" -eq 2 ] && [ "$MANIFEST_OUT" = "INVALID_MANIFEST" ]; then
  reject "INVALID_MANIFEST"
elif [ "$MANIFEST_RC" -ne 0 ]; then
  indeterminate "MANIFEST_TOOL_ERROR"
fi
HEADER="$(printf '%s\n' "$MANIFEST_OUT" | sed -n '1p')"
PKG_B64="$(printf '%s\n' "$MANIFEST_OUT" | sed -n '2p')"
VER_CODE="$(printf '%s\n' "$MANIFEST_OUT" | sed -n '3p')"
VER_NAME_B64="$(printf '%s\n' "$MANIFEST_OUT" | sed -n '4p')"
[ "$HEADER" = "IDENTITY" ] && [ -n "$PKG_B64" ] && [ -n "$VER_CODE" ] && [ -n "$VER_NAME_B64" ] || indeterminate "MANIFEST_PARSE_ERROR"
echo "MANIFEST_OK package_b64=${PKG_B64} version_code=${VER_CODE} version_name_b64=${VER_NAME_B64}"

# 3. APK signature verification
SIG_OUT="$("$JAVA_BIN" "${JAVA_OPTS[@]}" -jar "$APKSIGNER_JAR" verify --verbose --print-certs "$INPUT_PATH" 2>&1)"
SIG_RC=$?
if [ "$SIG_RC" -ne 0 ]; then
  if printf '%s\n' "$SIG_OUT" | grep -q "DOES NOT VERIFY"; then
    reject "INVALID_SIGNATURE"
  fi
  indeterminate "SIGNER_TOOL_ERROR"
fi
SIGNER_COUNT="$(printf '%s\n' "$SIG_OUT" | grep -c '^Number of signers: 1$' || true)"
CERT_SHA="$(printf '%s\n' "$SIG_OUT" | sed -nE 's/^(Signer #1|V3\.0 Signer:) certificate SHA-256 digest: ([a-fA-F0-9]{64})$/\2/p' | head -n 1)"
CERT_LINES="$(printf '%s\n' "$SIG_OUT" | grep -c 'certificate SHA-256 digest:' || true)"
if [ "$SIGNER_COUNT" -ne 1 ] || [ "$CERT_LINES" -ne 1 ] || [ -z "$CERT_SHA" ]; then
  reject "INVALID_SIGNATURE"
fi
echo "SIGNATURE_OK signer_sha256=${CERT_SHA}"

# 4. ClamAV DB presence, signature verification, and freshness check
find_db() {
  if [ -r "$DB_DIR/$1.cld" ]; then echo "$DB_DIR/$1.cld"
  elif [ -r "$DB_DIR/$1.cvd" ]; then echo "$DB_DIR/$1.cvd"
  else echo ""; fi
}
DAILY_DB="$(find_db daily)"
MAIN_DB="$(find_db main)"
BYTECODE_DB="$(find_db bytecode)"
[ -n "$DAILY_DB" ] && [ -n "$MAIN_DB" ] && [ -n "$BYTECODE_DB" ] || indeterminate "CLAMAV_DB_MISSING"

NOW_EPOCH="$(date -u +%s)"
for db in "$DAILY_DB" "$MAIN_DB" "$BYTECODE_DB"; do
  INFO="$(sigtool --info "$db" 2>&1)" || indeterminate "CLAMAV_DB_INVALID"
  printf '%s\n' "$INFO" | grep -q '^Verification OK\.$' || indeterminate "CLAMAV_DB_INVALID"
  if [ "$db" = "$DAILY_DB" ]; then
    DAILY_VER="$(printf '%s\n' "$INFO" | awk -F': ' '/^Version:/{print $2}')"
    DAILY_BUILD="$(printf '%s\n' "$INFO" | awk -F': ' '/^Build time:/{print $2}')"
    DAILY_EPOCH="$(date -u -d "$DAILY_BUILD" +%s 2>/dev/null || echo -1)"
    [ "$DAILY_EPOCH" -gt 0 ] || indeterminate "CLAMAV_DB_INVALID"
    DAILY_AGE="$((NOW_EPOCH - DAILY_EPOCH))"
    if [ "$DAILY_AGE" -lt 0 ] || [ "$DAILY_AGE" -gt "$MAX_DB_AGE_SECONDS" ]; then
      echo "DB_STALE daily_version=${DAILY_VER} age_seconds=${DAILY_AGE} max_seconds=${MAX_DB_AGE_SECONDS}"
      indeterminate "CLAMAV_DB_STALE"
    fi
    echo "DB_OK daily_version=${DAILY_VER} age_seconds=${DAILY_AGE}"
  fi
done

# 5. Pinned ClamAV scan on the exact same immutable sealed file
SCAN_OUT="$(clamscan --database="$DB_DIR" --tempdir="$WORK_DIR" --stdout --infected \
  --alert-exceeds-max=yes --alert-encrypted=yes --max-filesize=128M --max-scansize=448M "$INPUT_PATH" 2>&1)"
SCAN_RC=$?
if [ "$SCAN_RC" -eq 0 ]; then
  :
elif [ "$SCAN_RC" -eq 1 ]; then
  if printf '%s\n' "$SCAN_OUT" | grep -q 'Heuristics\.Encrypted'; then
    reject "ENCRYPTED_ARCHIVE"
  elif printf '%s\n' "$SCAN_OUT" | grep -q 'Heuristics\.Limits\.Exceeded'; then
    indeterminate "SCAN_LIMIT_EXCEEDED"
  elif printf '%s\n' "$SCAN_OUT" | grep -q ' FOUND$'; then
    reject "MALWARE_DETECTED"
  else
    indeterminate "SCAN_INCOMPLETE"
  fi
else
  indeterminate "CLAMSCAN_ERROR"
fi

# Re-verify input hash unchanged
FINAL_SHA256="$(sha256sum "$INPUT_PATH" | awk '{print $1}')"
[ "$FINAL_SHA256" = "$BOUND_SHA256" ] || indeterminate "INPUT_MUTATED"

echo "OUTCOME=PASS sha256=${BOUND_SHA256}"
exit 0
