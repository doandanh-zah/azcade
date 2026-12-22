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

Build Android with IL2CPP and ARM64, inspect the merged manifest, then test cold/warm deep links on a Seeker. No Unity Editor is available in the current worker environment, so compilation, EditMode tests and IL2CPP/device acceptance are pending. This package does not yet provide login, rewards or purchases.

## Runtime rules

Async APIs return Task. Never block Unity's main thread. Tokens and server nonces stay in memory, never in PlayerPrefs or logs. SDK never signs transactions. Server verifies gameplay and determines rewards; client claims are untrusted.

## Runtime contract

The approved contract is docs/API.md (#398, #423). `Azcade(config)` supports explicit `AcceptHandoffAsync(code)` with an injected ISdkTransport for tests. LoginAsync, PurchaseAsync and HasOwnedAsync return typed unsupported errors with cancellation checked first. Native login remains disabled until full BE/FE/native/device acceptance. No automatic URI sign-in exists.

Invoke from Unity's main thread. UnitySdkTransport disables redirects, sends the public game header, keeps bearer only in memory and does not retry exchange/start. Concurrent same-code calls share one exchange; uncertain/used codes require a fresh handoff. Current source includes runtime tests but they have not been executed in Unity.
