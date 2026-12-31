# SDK verification game acceptance

APK SDK/game source commit: `906fa45e9ee4eafebbcf88f1ce8ac79cc7cc9e3d` (same repository).
Editor: Unity 6000.3.31f1 Apple Silicon installed on external SSD; Personal license active.

| Check | Result | Evidence |
|---|---|---|
| Unity compilation | PASS after fix | First attempt failed missing Newtonsoft test reference; fixed, prepare exited 0 |
| EditMode | PASS | 30 passed, 0 failed, 0 skipped |
| IL2CPP ARM64 APK | PASS | Build result Success; only arm64-v8a; libil2cpp.so present |
| APK signature / merged manifest | PASS | Single current signer, correct scheme/host/categories, non-exported bridge, no QUERY_ALL_PACKAGES |
| Seeker intent discovery | PASS, technical only | Android com.azcade.GAME query includes verification package |
| Seeker install and cold startup | PASS, technical only | adb install Success; launch Status ok; process running, focused/resumed; screenshot; startup exception scan 0 |
| Real handoff/exchange/start/submit | NOT RUN | Maintainer confirmed no real GameID/slug yet |
| SGT award and FE /v1/me refresh | NOT RUN | No accepted real round |
| Native Activity recreation / process death | NOT RUN | No activated/provisioned native login request |
| Cancel / timeout / late / duplicate / unsolicited | NOT RUN on Seeker | Unit/Java checks are separate evidence |
| Wrong package/certificate, stale/revoked registration | NOT RUN on Seeker | No real registration provisioned |

## Actual APK identity

- Package: `com.azcade.sdkverification`
- versionCode: `1`
- APK SHA-256: `af62ca04dd51266d848dad55cf517b5a49af4756180566fda5d5d72f33150c90`
- Current certificate SHA-256: `05b3343b8d8748348d415fa824837a5e20abd0a3c24ce520b30f3674dd28a571`
- Configured slug: `sdk-target-verification`
- Configured GameID: `00000000-0000-4000-8000-000000000001`, BUILD-ONLY PLACEHOLDER.

Do not provision this placeholder-configured artifact for live round acceptance. BE must first create a real draft game identity, then rebuild with that GameID/slug, verify its new APK hash/current signer and publish/provision the exact new artifact through the normal flow. Keep the same private external signing key unless a separately reviewed registration change is intended.

Public LoginAsync remains unavailable; no backend native flag was changed. SKU purchase/ownership unsupported. No real handoff, token, wallet balance or reward was fabricated.

## Local SSD artifacts (ignored by Git)

- `Build/azcade-sdk-verification.apk`
- `Build/apk-identity.json`, `Build/merged-manifest.txt`, `Build/acceptance-summary.json`
- `Build/seeker-startup.png`, `Build/device-startup.json`
- `Build/sanitized/EditMode.xml`, `prepare-first-fail.log`, `prepare.log`, `tests.log`, `build.log`, `device-install.log`, `device-launch.log`, `device-app.log`

Raw logs may contain environment/licensing metadata; share only sanitized evidence after review. No signing keys/passwords are committed. The cold-start observation is not SDK happy-path or native trust acceptance.
