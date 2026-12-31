# SDK game and native acceptance evidence

SDK source tested: `0e3f46a07ca000a6e18b7dba91e72d6484ea96bb`.
Frontend main observed: `b0637a8bf1b993c22a5cb477df183ad9cd4ab8b1`.
PR #439 is OPEN at this check; its description explicitly excludes Activity/UI/routing changes. Lobby distribution acceptance is reported by FE, not SDK login acceptance.

| Check | Status | Evidence / blocker |
|---|---|---|
| Java bridge source compilation | PASS | JDK 17, Android API 36; local build/acceptance-verification.log |
| Pure pending coordinator assertions | PASS | java -ea; does not execute Android Activity |
| Unity compilation | NOT RUN | Editor not found at known paths or Spotlight |
| EditMode tests | NOT RUN | Unity Editor unavailable |
| IL2CPP ARM64 + merged manifest | NOT RUN | No Unity build |
| Real SDK game handoff/exchange/start/submit | NOT RUN | No newly built SDK-integrated signed game |
| Seeker happy path / SGT balance refresh | NOT RUN | No SDK game acceptance artifact |
| Activity recreation | NOT RUN | Actual Activity/JNI/device test required |
| Process death | NOT RUN | Actual process/device test required |
| Cancel and timeout | NOT RUN | Pure coordinator assertions do not establish device behavior |
| Late/duplicate/unsolicited result | NOT RUN | Real Activity result/device matrix required |
| Wrong package/certificate | NOT RUN | Actual signed APKs and provisioned registry required |
| Stale/revoked/publication invalidation | NOT RUN | Coordinated provisioned-device test required |

## Artifact identity

- SDK commit: as above.
- Game commit, package, versionCode, APK SHA-256, certificate SHA-256: NOT AVAILABLE, no new game build has been produced.
- No operator provisioning or native flag activation performed.
- Public LoginAsync remains unavailable; SKU purchase/ownership unsupported.

## Inputs required

Actual Unity Editor and Unity game-source paths on the mounted external SSD. Historical /Volumes/UnityEditors is absent. Do not substitute the old Chill Night APK or the four distribution-only QA APKs.

FE owns dedicated Activity/caller verification/consent/session revalidation/result delivery. Supply the reviewed Activity integration commit plus verified Lobby package/component/current certificate evidence. BE owns verified artifact registration and controlled activation. Native login remains gated until all acceptance checks pass.

Local logs contain compiler diagnostics and synthetic coordinator output only. No real player token, handoff code, wallet, key or certificate claim is included. Logs and build classes remain in ignored build/ on SSD; this report is tracked.

## Follow-up: real Unity host now executed

See ../SeekerGame/ACCEPTANCE.md for actual source commit, APK hashes and current matrix. Unity compilation now passes after a test-assembly reference fix; EditMode 30/30 passes; IL2CPP ARM64, final manifest/signature and Seeker technical install/cold startup pass. The earlier NOT RUN rows above describe the historical scaffold checkpoint. Real handoff/round/SGT and native lifecycle/trust remain NOT RUN; no real GameID/slug or registration exists yet. Public LoginAsync remains unavailable.
