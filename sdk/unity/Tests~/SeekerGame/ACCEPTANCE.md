# Real-identity APK v2 handoff

SDK/game source commit (same monorepo): `a3a3b946e38706d0a40c95a27b43a009621d3005`.
Unity 6000.3.31f1 Apple Silicon, IL2CPP ARM64, external SSD. Existing private test signing key retained.

## Actual rebuilt artifact

- GameID: `ec87f9d6-18af-4d77-acca-3750620eb903`
- GameSlug: `sdk-target-verification`
- BE draft revision: `cde8dd7d-0a30-4461-ac50-ffb8d5b0b970`
- Package: `com.azcade.sdkverification`
- versionCode: **2**, versionName **0.1.1**
- APK bytes: **25880830**
- APK SHA-256: `0e103ffa947f7c4b41de71a2a26bec3d3726a1030313db33fb1362783b5691c7`
- Current certificate SHA-256 measured from this APK: `05b3343b8d8748348d415fa824837a5e20abd0a3c24ce520b30f3674dd28a571`
- Same current signer as technical v1: PASS. APK hash differs from v1: PASS.
- Real GameID directly found in APK data entry `assets/bin/Data/429060b7d906648599c859c40e35f55e`.

## Executed v2 checks

| Check | Result |
|---|---|
| Unity compilation / build | PASS, Unity exit 0, Build result Success |
| EditMode rerun at this source | PASS, 30 passed, 0 failed, 0 skipped |
| IL2CPP ARM64 | PASS, only arm64-v8a, libil2cpp.so present |
| Signature | PASS, exactly one current signer, same certificate as v1 |
| Merged manifest | PASS, discovery action + DEFAULT, VIEW/DEFAULT/BROWSABLE and exact game host, bridge exported=false, no QUERY_ALL_PACKAGES |
| Upload / review / publish / provisioning | NOT DONE, owning BE/Admin flow next |
| Seeker manual handoff / actual round / SGT and /v1/me | NOT RUN with v2, wait for exact-artifact publication and private handoff |
| Native Activity Result lifecycle/trust | NOT RUN, public LoginAsync unavailable |

## Stable local SSD release folder

`Build/releases/v2-0e103ffa/`

- `azcade-sdk-verification-v2.apk`
- `apk-identity.json`
- `signature-verification.txt`
- `merged-manifest.txt`
- `build-sanitized.log`
- `EditMode-sanitized.xml`
- `tests-sanitized.log`

The release folder is an ignored local build artifact, not a GitHub-hosted download. No private key/password/bearer/handoff code/player data is included.

BE independently verifies the exact APK bytes/current signer, uploads via R2, reviews/publishes the immutable revision, then performs any separately required operator provisioning. Do not substitute old APK/hash or infer publication from a configured GameID. Native flag unchanged by this work; public LoginAsync and SKU methods remain unavailable.

Round policy from BE handoff: minDurationMs5000 on both server and SDK active time, JS-safe integer score, explicit actual outcome, evidence within both4096-byte bounds and request16384, requested reward10AZC, daily cap500,30starts/hour. No app economy override. Actual award may be0/capReached. Play actual targets over the minimum active duration, retain private nonce/frozen submit and verify identical retry without double-credit after publication.

## Historical v1 technical observation

Placeholder v1 at source906fa45 previously passed Seeker install/cold startup/focus/discovery with no observed startup exception. Its APK/hash/config were archived under Build/archive-placeholder-v1. Those device observations are NOT presented as v2 live-round or native acceptance.
