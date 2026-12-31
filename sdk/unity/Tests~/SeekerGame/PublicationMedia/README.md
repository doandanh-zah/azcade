# SDK Verification v2 publication media

This package is supplied for FE/maintainer review and approved hosting. It is NOT an already-approved asset registry entry. FE hosting approval/deployment is recorded in #549 (main c065aec). SDK independently verified all three canonical URLs with default curl GET: HTTP200, image/png, immutable and exact SHA-256. URLs/readback are in v2/manifest.json. BE/operator registry role approval remains separate.

## Sources and usage

- icon.png, 512x512: original geometric target artwork rendered by render-art.m, created specifically for this project. No third-party images, logos, game art or asset packs were imported.
- key-art.png, 1280x720: original promotional illustration for the developer verification game, rendered from the same source. It is NOT a gameplay screenshot and makes no live/native acceptance claim.
- screenshot-v2.png: unedited adb screencap from a Seeker after installing the exact real-identity versionCode2 APK and confirming installed version2 plus focused game package. It depicts the initial unauthenticated verification screen. No handoff code or player account is entered. It is a fresh v2 capture, not a reused v1 or Chill Night image.

The project may use the original geometric icon/key art and capture for this game's catalog metadata, hosting and distribution without attribution required by this asset source. This is source/provenance documentation, not a claim of exclusive copyright or maintainer publication approval. System typography uses locally installed platform rendering; no font file is redistributed.

## Bound APK and capture evidence

GameID ec87f9d6-18af-4d77-acca-3750620eb903; slug sdk-target-verification.
Package com.azcade.sdkverification; versionCode2; APK source a3a3b946e38706d0a40c95a27b43a009621d3005.
APK SHA256 0e103ffa947f7c4b41de71a2a26bec3d3726a1030313db33fb1362783b5691c7.
Current signing certificate SHA256 05b3343b8d8748348d415fa824837a5e20abd0a3c24ce520b30f3674dd28a571.
The exact APK was rehashed before reinstall/capture. Seeker install and cold launch succeeded; package manager versionCode2 and foreground focus verified before capture. Screenshot is unmodified and contains no private code/token/wallet.

All media file hashes and sizes are in v2/manifest.json. Artwork preview must be approved separately. No image is silently relabeled as real target gameplay: targets are inaccessible until accepted handoff and round start. Live round/SGT/native lifecycle remain NOT RUN. LoginAsync stays unavailable.

## FE/BE next step

FE: verify owner draft load independently, then provide approved hosting URLs corresponding to these exact image bytes. BE: independently verify hashes/roles and perform reviewed asset-registry approval before selecting metadata. No arbitrary URL placeholder, unapproved registry write or publication action is included here.

## Reproduce original artwork

Compile render-art.m with the macOS AppKit framework, place the executable/cache on SSD and run it with the v2 output directory. The failed Swift toolchain experiment is not part of this package. Only PNG images are serving assets; renderer source is provenance/reproduction material.

## Current status after FE hosting handoff

FE reports authenticated owner GET /v1/dev/games/ec87f9d6-18af-4d77-acca-3750620eb903 returns403, preflight204; error code/request-id not captured and revision read unverified. SDK does not infer ownership or change authorization. BE must resolve this and return approved registry IDs/roles/URLs. All registryApproval values remain PENDING_OPERATOR.

A default Python urllib icon GET hit Cloudflare1010/403; default curl GET independently returned200 and exact bytes for all three assets. This public-asset transport difference is not the authenticated owner403. No WAF setting or credentials were changed.
