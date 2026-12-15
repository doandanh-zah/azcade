# Gate 1 physical Seeker verification

Mock verification is complete, with maintainer gate confirmation pending.
This document does not declare Gate 1 passed.

## Runtime and artifact

Final runtime source is merged `main` at `77969462bf8fadeae3f68f30ac8d81d3a1001668`.
The QA branch changes this checklist and the app README only.
Authentication, game results, purchases, balances and device games are MOCK.
No real wallet signature, payment, installed-app scan or backend call occurred.

The standalone Android release variant embeds JavaScript and assets and opens without
Metro or USB port forwarding. It uses the template's local debug signing key, matching
the previously installed development app. Existing app data was preserved.

- The artifact is `azcade-mock-7796946-arm64.apk`, arm64, 67,718,745 bytes.
- Its SHA256 is `bb348eb16f4223f97829725f3f2664f54334c978c670ca5cc4f1f8445d83e77e`.
- The APK pulled back from the Seeker matches this hash exactly.
- Use the [standalone mock instructions](../README.md#standalone-mock-build-for-seeker) to build and install.
- Full CI, Android prebuild and release build pass. The final suite contains 110 tests.

The artifact, screenshots, logs and recording remain on the external SSD under
`$AZCADE_SSD_ROOT/azcade-handoff/seeker-32`. The normal flow recording is
`normal-flow.mp4`. Raw screenshots contain system status icons and are kept local.

## Physical checklist and provenance

| Area                  | Verified result and evidence                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in               | Independent final APK startup in `final-signin.png`. Mock connect and returning sign-in verified. Earlier `seeker-28` captures at `b2b19ed` cover missing Seeker, eligible retry, first player and both opt-in choices. These auth files are unchanged in final runtime. Negative wallet URL previews are development-only.                                                                                   |
| Home and Game detail  | `home.png`, `home-scroll.png`, `paid-detail.png`, `free-installed-detail.png`, `detail.png` in `seeker-29` show approved art, full scroll, free, paid and installed variants.                                                                                                                                                                                                                                 |
| Round and paint       | Normal standalone Comet Courier round verified, paint 240 to 255, including 10 round paint and 5 achievement paint. `mock-round.png`, `round-earned.png`, `updated-paint.png`. Earlier exact store candidate `9eeaec1` in `seeker-29` covers pending, leaving pending, confirmation, cap and toast expiry. Store logic is unchanged in final runtime.                                                         |
| Achievements          | Overlay and list verified in the normal release and earlier round captures. `achievements.png` and `seeker-29/achievement.png`.                                                                                                                                                                                                                                                                               |
| Purchases             | `purchase-review.png`, `purchase-success.png`, `purchased-play.png`, `purchased-balance.png` show 2.99 MOCK USDC purchase, Play and balance 12 to 9.01. Earlier `seeker-50` captures at `b67f6f7` and `5acb911` cover insufficient balance, failed payment and Back during approval. Purchase logic is unchanged.                                                                                             |
| Library               | Normal list, Sort and device icons in `library.png`, `library-sort.png`. Temporary QA-only client variants captured empty, error, retry and loading in `library-empty.png`, `library-error.png`, `library-error-retry.png`, `library-loading.png`. Fixed loading bounds are `spinner-fixed-a.png` and `spinner-fixed-b.png`. Earlier `seeker-31` covers opt-in off, allowed, local detail and purchased Play. |
| Search and Categories | `search.png` plus `seeker-31` screenshots cover category filtering, categories list and selected Game detail.                                                                                                                                                                                                                                                                                                 |
| Canvas                | `canvas.png`, `pixel-info.png`, `pinch-before.png`, `pinch-out.png`, `pinch-in.png`. Native Instrumentation injected two actual pointer IDs on the physical Seeker in both directions. Outward input reached pixel zoom and inward input returned to the original image. Before and returned image hashes match. This is synthetic input on the device, not a human finger test.                              |
| Ranks                 | Normal `ranks.png`, temporary QA empty and error captures, and `spinner-fixed-ranks.png` loading skeleton.                                                                                                                                                                                                                                                                                                    |
| Profile and Settings  | `profile.png`, `settings.png`, `achievements.png`, with earlier disconnect and consent-revocation captures in `seeker-28` and `seeker-50`.                                                                                                                                                                                                                                                                    |

The full normal run and successful two-pointer test used merged runtime `edd43dc`.
Only the spinner wrapper and its tests changed between that run and final `7796946`.
The final wrapper was physically verified with the loading QA variant, then all
scenario overrides were restored before building and installing the final normal APK.
Final startup and installed artifact hash were checked again.

The temporary variants override only library, ranks and device-game reads to return
empty data, errors or delayed mock responses. They are not committed or shipped in
the final APK. Their patches, build logs and exact icon hash remain beside the evidence.
Failed helper retries and cache-reuse attempts are identified in `checkpoint.md` and
are excluded from the checklist evidence.

## Seeker measurements

Android reports 1200 x 2670 pixels at density 480, equivalent to 400 x 890 dp.
System inset readings are top status bar 110 px (36.67 dp), bottom navigation
72 px (24 dp), and top cutout 78 px (26 dp). These are system measurements,
not an application `useSafeAreaInsets` trace.

Three 4.2-second horizontal pan samples on the standalone release measured 50.82,
31.10 and 63.06 presented FPS from SurfaceFlinger ring intervals. The corresponding
app gfxinfo sample has 1,176 frames, 153 janky frames (13.01%) and p95 22 ms.
Raw samples are `release-pan1.txt` through `release-pan3.txt`, `release-fps.json`
and `release-gfxinfo.txt`. These short samples vary and do not establish a sustained
guaranteed frame rate. Earlier debug samples are documented on PR #61.

## Findings and remaining scope

The loading verification found the spinner rotating around a stretched wrapper.
Issue #63 and PR #64 fixed the wrapper dimensions. Two physical screenshots one
second apart confirm a stable icon center while its phase changes.

The reviewed build has the following limitations.

- SOL and USDC use the shared wallet glyph while approved currency artwork is unavailable.
- Get on dApp Store remains disabled until a real listing URL is supplied.
- Device game Open is a mock result and does not launch another app.
- Glass uses token-based fills without blur.
- The real API, SGT check, wallet signing, game launches and payments require later gates.

No new unresolved functional defect was found in this run. Maintainer confirmation
is still required before declaring Gate 1 and unblocking the next area.
