# com.azcade.sdk 0.1.0

UPM foundation for Unity 2022.3 or later. Android IL2CPP ARM64 is the intended target, not yet device-validated. Newtonsoft JSON is pinned to Unity package 3.2.1.

## Install

Use Package Manager > Add package from disk and select this folder's package.json, or use the repository Git URL with `?path=/sdk/unity` pinned to a reviewed commit. Keep the Unity project and package cache on the external SSD.

Create an AZCADE/Config asset named `AzcadeConfig` inside your game's `Assets/Resources`. Set GameID and GameSlug from the catalog. ApiBaseUrl defaults to the hosted dev API. The public game identity is not a credential. Never add private keys or signing secrets.

The linker callback explicitly registers Runtime/link.xml through IUnityLinkerProcessor because Unity 2022.3 does not automatically discover package link.xml files.

The Android Gradle callback adds `com.azcade.GAME` discovery and `azcade-game://<gameSlug>` VIEW filters to the Unity launcher activity. It replaces its own filters on rebuild, preserves other integrations and rejects `QUERY_ALL_PACKAGES` in generated manifests. Custom launchers without exactly one MAIN/LAUNCHER activity in unityLibrary fail with an actionable build error. Check the final merged APK manifest too: later Gradle dependencies can contribute permissions after this callback.

## Validation

In the host project's Packages/manifest.json, add `com.azcade.sdk` to `testables`, and install the host's approved Unity Test Framework. Open Window > General > Test Runner and run EditMode tests in Azcade.Editor.Tests. Tests cover idempotent intent injection, changed slug, forbidden permissions, malformed slug, missing launcher and missing identity.

Batch command from the host project (keep logs and results on SSD):

```sh
"$UNITY_EDITOR" -batchmode -projectPath "$UNITY_PROJECT" -runTests -testPlatform EditMode -testResults "$UNITY_PROJECT/TestResults.xml" -logFile "$UNITY_PROJECT/TestRun.log"
```

Build Android with IL2CPP and ARM64, inspect the merged manifest, then test cold/warm deep links on a Seeker. No Unity Editor is available in the current worker environment, so compilation, EditMode tests and IL2CPP/device acceptance are pending. This package does not yet provide login, rewards or purchases.

## Runtime rules

Async APIs return Task. Never block Unity's main thread. Tokens and server nonces stay in memory, never in PlayerPrefs or logs. SDK never signs transactions. Server verifies gameplay and determines rewards; client claims are untrusted.

## Contract gaps (status:needs-spec)

- LoginAsync cannot initiate Lobby login: no Lobby sign-in entry route, callback correlation or cancellation contract is documented. Existing handoff/create is player-authenticated and runs in Lobby; Unity cannot call it before authentication.
- PurchaseAsync(itemId): checkout quote accepts a game identity with a player token, not SKU itemId or sdkToken. A callback alone cannot prove payment; SDK needs a receipt verification contract.
- HasOwnedAsync(itemId): no SDK-authenticated item entitlement endpoint exists.
- SubmitRoundAsync(roundId, object evidence): wire format also requires outcome, score and durationMs. Define the public submission object before implementing this signature; do not fabricate a score or result.

Dependent runtime work must wait for backend specification. Editor mock outcomes will be explicitly simulated and must not establish live readiness. No real integration time has been measured.

Unity references: [Newtonsoft package changelog](https://docs.unity3d.com/Packages/com.unity.nuget.newtonsoft-json@3.2/changelog/CHANGELOG.html), [Gradle callback](https://docs.unity.com/en-us/engine/6000.6/script-reference/unityeditor/android/ipostgenerategradleandroidproject/onpostgenerategradleandroidproject).
