# com.azcade.sdk 0.1.0

UPM foundation for Unity 2022.3 or later. Android IL2CPP ARM64 is the intended target, not yet device-validated. Newtonsoft JSON is pinned to Unity package 3.2.1.

## Install

Use Package Manager > Add package from disk and select this folder's package.json, or use the repository Git URL with `?path=/sdk/unity` pinned to a reviewed commit. Keep the Unity project and package cache on the external SSD.

Create an AZCADE/Config asset named `AzcadeConfig` inside your game's `Assets/Resources`. Set GameID and GameSlug from the catalog. ApiBaseUrl defaults to the hosted dev API. The public game identity is not a credential. Never add private keys or signing secrets.

The linker callback explicitly registers Runtime/link.xml through IUnityLinkerProcessor because Unity 2022.3 does not automatically discover package link.xml files.

The Android Gradle callback adds `com.azcade.GAME` discovery and `azcade-game://<gameSlug>` VIEW filters to the Unity launcher activity. It replaces its own filters on rebuild, preserves other integrations and rejects `QUERY_ALL_PACKAGES` in generated manifests. Custom launchers without exactly one MAIN/LAUNCHER activity in unityLibrary fail with an actionable build error. Check the final merged APK manifest too: later Gradle dependencies can contribute permissions after this callback.

## Validation

In the host project's Packages/manifest.json, add `com.azcade.sdk` to `testables`, and install the host's approved Unity Test Framework version 1.3.8 or newer (required for async Task tests). Open Window > General > Test Runner and run EditMode tests in Azcade.Editor.Tests. Tests cover idempotent intent injection, changed slug, forbidden permissions, malformed slug, missing launcher and missing identity.

Batch command from the host project (keep logs and results on SSD):

```sh
"$UNITY_EDITOR" -batchmode -projectPath "$UNITY_PROJECT" -runTests -testPlatform EditMode -testResults "$UNITY_PROJECT/TestResults.xml" -logFile "$UNITY_PROJECT/TestRun.log"
```

Build Android with IL2CPP and ARM64, inspect the merged manifest, then test cold/warm deep links on a Seeker. Unity 6000.3.31f1 compilation, EditMode 30/30, IL2CPP ARM64, final manifest/signature and Seeker technical install/cold startup have passed; see Tests~/SeekerGame/ACCEPTANCE.md. Real handoff/round and native device acceptance remain pending. Manual exchange and rounds are implemented in source; native login and SKU commerce remain unavailable.

## Runtime rules

Async APIs return Task. Never block Unity's main thread. Tokens and server nonces stay in memory, never in PlayerPrefs or logs. SDK never signs transactions. Server verifies gameplay and determines rewards; client claims are untrusted.

## Runtime contract

The approved contract is docs/API.md (#398, #423). `Azcade(config)` supports explicit `AcceptHandoffAsync(code)` with an injected ISdkTransport for tests. LoginAsync, PurchaseAsync and HasOwnedAsync return typed unsupported errors with cancellation checked first. Native login remains disabled until full BE/FE/native/device acceptance. No automatic URI sign-in exists.

Invoke from Unity's main thread. UnitySdkTransport disables redirects, sends the public game header, keeps bearer only in memory and does not retry exchange/start. Concurrent same-code calls share one exchange; uncertain/used codes require a fresh handoff. The current EditMode suite has executed in Unity, 30/30 passed. These tests do not establish live round or native lifecycle acceptance.

## Editor tools

AZCADE > Seeker Preflight checks target, IL2CPP/ARM64, config, linker registration and custom manifests before build. Credential-like asset filename detection is heuristic. The Gradle callback validates discovery/deep-link injection; inspect the final merged APK manifest as a separate acceptance step.

AZCADE > Mock Simulator exercises synthetic manual exchange and SGT/non-SGT/cap/rejected round results. It does not simulate a working native LoginAsync or SKU purchase and never contacts the API. Sample amounts are illustrative fixtures.

AZCADE > Create Manager Prefab and Sample creates one integration kit without overwriting existing assets. Configure its Resources/AzcadeConfig then add its manager prefab to the starting scene. Export Integration Kit exports only an unconfigured kit into the host Assets folder. The recipient must install the same reviewed UPM package separately. See llms-sdk.txt for the concise integration guide. Chill Night integration and timing remain unverified.

## Gated native bridge source

The Android library and internal C# candidate-channel adapter implement the #423 explicit pinned Lobby Activity Result direction. This source is intentionally disconnected from public LoginAsync. The internal integration now exchanges a candidate, compares state/version and reads current registration with the tentative bearer, then checks its own current package/certificate before installing any session. Public LoginAsync remains unavailable; internal integration is not an activation gate bypass. Backend registry/version enforcement is live in dev api v36 with native login explicitly OFF. FE Lobby Activity, actual game/Lobby signing evidence, operator provisioning, reviewed trust bundle, named package visibility and device acceptance are still required. No pin or debug bypass is supplied.

Pending requests live in a process coordinator. A recreated Activity retains the same attempt ID and OS result channel. A fresh process has no pending request; cancel/expiry invalidates it; late or duplicate results cannot replace the candidate. These are source behaviors, not measured Android lifecycle results. Android API 26+ is required by the bridge's java.time parsing.

Executed: javac compilation against Android API 36 plus pure PendingLogin assertions, see Tests~/Native/README.md. Executed follow-up: Unity compilation, EditMode 30/30, IL2CPP ARM64 and Seeker technical startup. Not executed: real handoff/round and native Activity lifecycle/trust acceptance. Public LoginAsync remains LOGIN_HANDOFF_UNAVAILABLE.

Native bridge minification is currently unsupported: preflight rejects minifyDebug/minifyRelease until JNI keep rules are integrated and validated. C# and Java deadlines both use Android elapsedRealtime, including device sleep. No public LoginAsync enablement is added.

## API v36 integration status

Backend #434/#435 is live, but SDK_NATIVE_LOGIN_ENABLED remains false. The SDK final-registration integration is source-only in #436: no operator registration, real Lobby pin, signed SDK game build or FE Activity acceptance has been established here. Manual AcceptHandoff still rejects native-bound codes and cannot downgrade them.

A new SSD Unity host and real SDK game have now been built; see Tests~/SeekerGame/ACCEPTANCE.md for commit and actual APK/certificate hashes. Unity compilation, EditMode, IL2CPP, manifest/signature and technical Seeker startup pass. Real-identity versionCode2 has now been built and inspected, preserving the signing key. R2 review/publication, provisioning, live rounds and native Seeker trust/lifecycle remain pending. See the v2 acceptance report; do not substitute the archived placeholder APK.
