# 0011: Milestone 1 is publish, review and install

Status: accepted
Date: 2026-12-18

## Context

Work is spread across the canvas, Paint, the private SSD intake, the admin protocol and the builder portal, but no player can yet install a real game from AZCADE on a Seeker. Zah set the order in chat on 2026-12-18: first a builder deploys a game, an admin reviews it, and the AZCADE Lobby (on the Solana dApp Store, or a temporary APK) lists published games and installs them. The canvas stays a prototype and is built last.

This record narrows [0009](0009-apk-catalog-pilot.md) Stage 1 to a concrete route. It does not change 0009's acceptance checks.

## Decision

### Scope

Milestone 1 (M1) is done when, with a real validated test APK:

1. A signed-in builder creates a game, uploads an APK and submits it for review.
2. An admin reviews that exact revision, then approves and publishes it, rejects it with a reason, or withdraws it later.
3. The Lobby on a physical Seeker lists the published games, downloads the approved APK, checks it, installs it after the player agrees, and opens it.

Out of M1: canvas, Paint or AZC rewards, Season Pass, paid games, the Unity SDK, any program deployment. Their screens stay hidden in the M1 Lobby build, and no mock data ships in it.

### Lobby distribution

- First M1 build: a signed release APK shared directly (sideload pilot). Submission to the Solana dApp Store follows once the flow works on a Seeker.
- The [Solana Mobile Publisher Policy](https://solanamobile.com/publisher-policy-web) (version dated Jul 21, 2026, read on 2026-12-18) restricts "dApps that install other dApps or any other Content on a device without the user's prior consent". The Lobby therefore asks for consent before every download and install, explains the Android "install unknown apps" setting plainly, and never installs silently.
- The policy is part of the dApp Store Developer Agreement, which has not been reviewed. Before submitting the Lobby to the dApp Store, review that agreement and get written confirmation from Solana Mobile, as 0009 requires.

### Install and launch on Android

- Download from the published object (storage in [0012](0012-apk-storage-cloudflare-r2.md)), then check byte length and SHA-256 against the catalog record before handing the file to `PackageInstaller`. A mismatch deletes the file and shows an error.
- The Lobby needs `REQUEST_INSTALL_PACKAGES`. It must not declare `QUERY_ALL_PACKAGES`.
- Android 11 and later hide other packages unless the app declares them in `<queries>`. A changing catalog cannot be listed there, so installed state and the Play button need a tested route:
  - record installs the Lobby completed itself, from the `PackageInstaller` session result;
  - for games with the AZCADE SDK (later milestone), use an intent filter the SDK declares, queried by intent in `<queries>`;
  - run a spike on a physical Seeker to confirm which games the Lobby can see and launch after it installed them. Do not rely on any visibility rule until that spike records its result.
- Showing games installed from other sources is not promised in M1 or in pitch material.

### Review

M1 review is manual: the admin checks metadata, signature (`apksigner verify`), byte length and hash, and installs the build on a test device. Automated malware scanning is not claimed anywhere until it exists and is tested.

## Options considered

- Finish rewards and canvas first: keeps players unable to install anything.
- Deep link only to the dApp Store or Google Play: no help for builders who cannot publish there, which is the problem AZCADE addresses.
- Wait for dApp Store approval before any player test: blocks pilot feedback; a sideload pilot gives earlier evidence.

## Consequences

- Backend, frontend and storage work is reordered around the three M1 steps. `docs/TODO.md` tracks it.
- The canvas, Paint and SDK items in `docs/BACKLOG.md` move behind M1. Their decisions stay as they are.
- Pitch and marketing copy must describe M1 status as it is: built, in progress or planned.
