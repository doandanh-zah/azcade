# Android installation QA fixture

Issue #389. This offline native test APK exercises R2 delivery, SHA-256 verification,
PackageInstaller callbacks, `com.azcade.GAME` discovery and launch on Seeker. It is
QA data, with no gameplay, SDK authentication, payments or rewards. Its single
TextView uses Android system defaults and contains no product design styles.

Package: `com.azcade.qa.fixture`; version: `0.0.1-qa` (code 1). Minimum Android API
24, target API 36. Pure Java/Dex, with no native libraries or architecture restriction.
The exported activity supports launcher and `com.azcade.GAME` DEFAULT intents.
No permissions, including Internet access, are declared.

## Build and verify

Use the already installed macOS JDK 17 and Android API/build-tools 36.0.0 on the
external SSD. No Gradle, package download or new dependency is needed. Set
`AZCADE_SSD_ROOT`, `ANDROID_HOME`, `JAVA_HOME`, `QA_KEYSTORE`, `QA_KEY_ALIAS`,
`QA_STORE_PASSWORD` and `QA_KEY_PASSWORD` in the process environment. Keep signing
material and passwords outside the repo and never log them. Reuse the same private
QA key for subsequent upgrades; this is not store release signing.

Run `bash apps/mobile/qa/install-fixture/build.sh` from the repository root.
The script compiles with Java lint warnings as errors, verifies the APK signature,
dumps package/launch metadata, and prints SHA-256 and byte length. Generated files
remain in the ignored `build/` directory. Record signing certificate metadata
privately using the installed `apksigner verify --print-certs` command.

For end-to-end acceptance, submit the exact APK through Builder/R2, approve its
verified revision, then download and install through Lobby on the target Seeker.
Do not substitute direct ADB installation for that acceptance path. Test publication
must be labeled QA. A successful fixture run does not establish five real Season 0
games, SDK handoff or reward eligibility. Device acceptance remains pending until
actual callbacks, discovery and launch are observed.
