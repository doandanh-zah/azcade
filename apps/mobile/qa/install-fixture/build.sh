#!/usr/bin/env bash
# Uses installed tools only. Signing material remains outside the repository.
set -euo pipefail
: "${AZCADE_SSD_ROOT:?Set the mounted external SSD code root}"
: "${ANDROID_HOME:?Set the Android SDK on the external SSD}"
: "${JAVA_HOME:?Set the macOS JDK on the external SSD}"
: "${QA_KEYSTORE:?Set an existing private QA signing keystore outside the repo}"
: "${QA_KEY_ALIAS:?Set its key alias}"
: "${QA_STORE_PASSWORD:?Set its store password without logging it}"
: "${QA_KEY_PASSWORD:?Set its key password without logging it}"
fixture_dir="$(cd "$(dirname "$0")" && pwd -P)"
ssd_dir="$(cd "$AZCADE_SSD_ROOT" && pwd -P)"
case "$fixture_dir/" in "$ssd_dir/"*) ;; *) echo 'Fixture must live on the external SSD' >&2; exit 1 ;; esac
# The supplied Android SDK may be a sibling of the code root on the same SSD.
volume_dir="$(df -P "$ssd_dir" | tail -1 | awk '{for(i=6;i<=NF;i++) printf "%s%s", $i, (i<NF ? " " : "")}')"
for location in "$ANDROID_HOME" "$JAVA_HOME" "$(dirname "$QA_KEYSTORE")"; do
  resolved="$(cd "$location" && pwd -P)"
  case "$resolved/" in "$volume_dir/"*) ;; *) echo 'Tools and signing material must stay on the external SSD' >&2; exit 1 ;; esac
done
repo_dir="$(git -C "$fixture_dir" rev-parse --show-toplevel)"
case "$QA_KEYSTORE" in "$repo_dir/"*) echo 'Keep signing keys outside the repository' >&2; exit 1 ;; esac
export PATH="$JAVA_HOME/bin:$PATH"
output_dir="$fixture_dir/build"
mkdir -p "$output_dir/classes" "$output_dir/dex" "$output_dir/tmp"
export TMPDIR="$output_dir/tmp"
export JAVA_TOOL_OPTIONS="-Djava.io.tmpdir=\"$TMPDIR\""
tools="$ANDROID_HOME/build-tools/36.0.0"
platform="$ANDROID_HOME/platforms/android-36/android.jar"
"$tools/aapt2" link -I "$platform" --manifest "$fixture_dir/AndroidManifest.xml" -o "$output_dir/resources.apk"
"$JAVA_HOME/bin/javac" -Xlint:all -Werror -source 8 -target 8 -Xlint:-options -bootclasspath "$platform" -d "$output_dir/classes" "$fixture_dir/src/com/azcade/qa/fixture/MainActivity.java"
"$tools/d8" --min-api 24 --lib "$platform" --output "$output_dir/dex" "$output_dir/classes/com/azcade/qa/fixture/MainActivity.class"
cp "$output_dir/resources.apk" "$output_dir/unsigned.apk"
(cd "$output_dir/dex" && zip -q "$output_dir/unsigned.apk" classes.dex)
"$tools/zipalign" -f -p 4 "$output_dir/unsigned.apk" "$output_dir/aligned.apk"
"$tools/apksigner" sign --ks "$QA_KEYSTORE" --ks-key-alias "$QA_KEY_ALIAS" --ks-pass env:QA_STORE_PASSWORD --key-pass env:QA_KEY_PASSWORD --out "$output_dir/azcade-qa-fixture.apk" "$output_dir/aligned.apk"
"$tools/apksigner" verify --verbose "$output_dir/azcade-qa-fixture.apk"
"$tools/aapt2" dump badging "$output_dir/azcade-qa-fixture.apk"
shasum -a 256 "$output_dir/azcade-qa-fixture.apk"
wc -c < "$output_dir/azcade-qa-fixture.apk"
