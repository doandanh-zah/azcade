# Real SDK Seeker verification game

Small tap-target game for SDK/device verification, not a published catalog game. It references the real local com.azcade.sdk sources, not a mock transport. Native LoginAsync remains unavailable and SKU commerce unsupported.

## Prepare and run on the SSD

Unity 6000.3.31f1 Apple Silicon and Android modules install under `$AZCADE_SSD_ROOT/.unity-toolchain/Editors`. The runner keeps UPM, Gradle, temporary files, signing material and build outputs on the SSD. It regenerates the absolute local UPM reference, so no machine-specific dependency path is committed.

From this folder:

```sh
python3 run.py prepare
python3 run.py tests
python3 run.py build
```

An active Unity license is required. The runner creates a private verification keystore outside Git. It never prints the password or commits signing material. Do not change identity between acceptance builds without rebuilding and re-verifying the APK.

BE must supply an actual catalog GameID and GameSlug through AZCADE_TEST_GAME_ID and AZCADE_TEST_GAME_SLUG before the live acceptance build. Explicit environment values are reapplied on every prepare. The default UUID is a clearly synthetic build-only placeholder, not a server registration or entitlement; an APK containing it is not live-round acceptance evidence.

## Controls and real SDK flow

1. Deliberately obtain a fresh auth handoff for the configured game through the approved Lobby/manual flow. Enter its one-use code in the password field and select Accept explicit Lobby code. No unsolicited URI auto-signs in.
2. Start server round. Tap ten moving targets, then submit. Score/evidence reflect the actual taps; active duration is measured by the SDK. Server policy remains authoritative and may reject an insufficient-duration round.
3. Confirmed/rejected/cap comes only from server response. A non-SGT identity may legitimately earn zero. Do not claim evidence is independently verified anti-cheat proof.
4. Lost exchange requires a fresh code. Lost start is unknown and is not automatically retried. Only an identical frozen submit can be explicitly retried while this process lives. A process restart loses SDK credentials and round state.

## Evidence required

Record SDK and game commit, package `com.azcade.sdkverification`, versionCode, actual APK SHA-256 and current signing certificate SHA-256 after build. Bind/provision only the exact verified live artifact through normal BE/Admin flow. A locally generated certificate is not proof of published catalog registration.

Keep separate results for Unity compilation, EditMode XML, Android IL2CPP ARM64, final merged manifest, Seeker manual handoff/round and native lifecycle/trust. Java-only checks and distribution QA APKs do not substitute for any of these.

Installation and compilation were still in progress when this source was first committed. No APK or device PASS is asserted here. Build logs and test XML are written to ignored Build/; inspect/redact before sharing. Never place a real handoff code, bearer, player wallet or signing password in evidence.

After a successful build, run `python3 inspect_apk.py` to verify the APK signature, extract actual hashes, inspect ABI/IL2CPP and write `Build/apk-identity.json` plus `Build/merged-manifest.txt`. Source commit is captured at build start, not inferred from a later checkout. This structural inspection does not establish catalog provisioning or Seeker acceptance.

## Executed verification

Unity compilation PASS after fixing the real test-assembly Newtonsoft reference; EditMode 30/30 PASS; IL2CPP ARM64, signed APK structural inspection and Seeker technical install/cold startup PASS. See ACCEPTANCE.md for exact source/hash/certificate and limitations. This placeholder-configured APK must be rebuilt against a real game identity before BE publication/provisioning or real rounds.
