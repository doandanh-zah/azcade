# Gate 1 physical Seeker verification

Status: verification in progress, maintainer confirmation pending.

Runtime source: `edd43dc54e831629cd8a19c6c72fb3e97fc0a2cf` on `main`.
The APK contains mock data. Authentication, game results and payments are simulated.
No real wallet signature, payment, installed-app scan or backend call is part of this run.

## Build and device

- The full documented `pnpm run ci` passes 107 tests, typecheck, lint and formatting.
- Native project generated with the documented `pnpm run android:build`.
- Standalone variant command: see [README](../README.md#standalone-mock-build-for-seeker).
- APK hash and final physical results are recorded after the build completes.

## Checklist

- [ ] Installable standalone mock APK opens without Metro.
- [ ] Connect, sign in, verify and retry after a missing-Seeker result.
- [ ] Device-game opt in and saved revocation.
- [ ] Home full scroll, free, paid and installed Game detail.
- [ ] Mock round, earned paint, pending and daily cap.
- [ ] Achievement overlay and list.
- [ ] Purchase success, insufficient balance and failed payment.
- [ ] Library sorting and opt-in states, Search and Categories.
- [ ] Canvas pan, two-pointer pinch and painted or empty pixel info.
- [ ] Ranks, Profile and Settings.
- [ ] Screen recording and device metrics preserved on the external SSD.

## Evidence and limits

Earlier issue-specific physical runs and approved screenshots are preserved under
`azcade-handoff/seeker-28`, `seeker-29`, `seeker-30`, `seeker-31` and `seeker-50`
on the external SSD. Their checkpoints identify exact candidates and temporary mock
scenario overrides. The final merged-source run is `azcade-handoff/seeker-32`.

These tests exercise the Gate 1 mock client. The real API, SGT verification, wallet
signing, game launches and payments require later integration gates.
No Gate 1 completion is declared in this checklist.
