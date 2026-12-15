# Frontend integration with ONCHAIN v3

This is the frontend work checklist for the merged [ONCHAIN v3 proposal](ONCHAIN.md)
and [decision 0008](decisions/0008-paint-token-and-canvas-onchain.md), following
[decision 0007](decisions/0007-store-first-no-factions-paint-token.md).
Decision 0008 is still marked proposed. Its merge is not proof of program deployment,
validated custody or approval to enable real transactions.

## Current implementation and hold

The shipped mobile store and builder portal use explicit mock behavior.
`apps/mobile/features/data/client.ts` rejects the `api` data source because the real
client is not implemented. Preserve that hold until the relevant feature has its
agreed contract, implementation and acceptance evidence. This document adds no
runtime flag, endpoint, credential, dependency or transaction path.

The current Canvas is read-only. Its world and city illustrations have separate mock
coordinate systems. It has no production geographic adapter, live subscription or
spray submission UI. `SprayResult` describes terminal outcomes only.
`finishMockRound` and `unlockMockAchievement` are Gate 1 simulation helpers.
`features/profile/purchase.ts` currently catches every confirmation error as failed.
These are integration tasks, not proof of real identity, play, payment or chain state.

## Owner coordination

| Work | Owner and dependency |
|---|---|
| Product wording and this checklist | Frontend, [#86](https://github.com/doandanh-zah/azcade/issues/86) |
| Stack, environment and public/server configuration alignment | Backend [#83 / PR #85](https://github.com/doandanh-zah/azcade/pull/85), coordinating #40 and #54 |
| Wire contract reconciliation | Backend, [API.md](API.md) and #68 through #73 |
| Wallet binding, ATA, grants, chunks, lifecycle and devnet evidence | Contract, [ONCHAIN.md](ONCHAIN.md), #12 through #18 |
| Real SGT verification and store data | Backend #69 and #70, frontend adapter acceptance |
| Verified round and achievement handoff | Backend #71 and SDK #74 |
| Real Seeker API acceptance | Backend #76 and frontend integration |

The current API, stack, environment and role docs still contain ER/router assumptions.
Their owners must reconcile them with the proposed Solana path before real integration.
This checklist does not override either contract. Resolve an inconsistency through
the owning lane before enabling the affected operation.

## Wallet binding, Paint and sponsorship

- [ ] Explain the proposed one-wallet-per-SGT and reverse binding before onboarding.
      Season 0 has no wallet rotation or recovery by reassignment. A different wallet
      cannot take over the existing player's Paint.
- [ ] Coordinate a distinguishable binding-conflict response with backend. Keep it
      separate from `NO_SGT`, wallet cancellation and inconclusive verification.
      The current retry-with-another-wallet path must not imply unsupported recovery.
- [ ] Verify the authenticated SGT and bound wallet against the configured devnet
      program and canonical Paint mint/ATA before wallet operations. Program ID and
      RPC configuration must agree with the owning contracts and environment docs.
- [ ] Read the confirmed wallet-owned Token-2022 ATA amount for Paint. Verify actual
      wallet visibility, wallet authorization and sponsored operation on a real Seeker.
      Never reconstruct the balance from grants or a mock counter.
- [ ] Refresh after external burns, grants and landed sprays. External burns grant
      no pixels or ranking credit and do not restore allowance. Daily mint usage
      covers rounds and achievements and survives season changes.
- [ ] Explain that the sponsor covers the proposed player network fees and supported
      account rent, subject to budget. Wallet authorization remains required for
      player-signed operations such as onboarding and spray. `grant_paint` requires
      the `paint_authority` signature only under ONCHAIN v3.
      Sponsor exhaustion must be recoverable without a false success message.
      Sponsorship never pays a game price or enables paid checkout.

## Geographic grid and rendering

- [ ] Obtain authoritative `CanvasGrid` bounds, dimensions and chunk size through
      the reconciled API. The v3 testing proposal is 4096 by 2048 cells, 64 by 64
      chunks and display zoom 0 through 12. These are not production defaults or
      values to copy from the mock. Confirm the outstanding frontend/Zah approval.
- [ ] Implement and test the specified linear longitude/latitude mapping, north/south
      orientation, longitude seam normalization and south-pole clamping. Transform
      coordinates for the selected map provider's projection separately. Display zoom
      must not change a cell's stored coordinates.
- [ ] Decode base64 chunks into `Uint8Array` and validate chunk coordinates, exact
      byte length and palette values. Preserve row-major positions, colors 0 through
      31 and empty byte 255. Missing unopened chunks are empty only under the agreed
      contract, not as a substitute for a failed snapshot read.
- [ ] Replace the Figma image-origin assumptions with sparse visible-chunk loading
      and rendering. Measure memory, pan, zoom and subscription load on Seeker.
      Keep the viewport stable when other players update pixels.
- [ ] Resolve map provider, attribution and geographic field definitions through
      the relevant design and contract decisions. Do not invent tiles, endpoints or
      a new dependency. Validate painted/empty pixel details against the same grid.

## Spray approval, pending and partial results

- [ ] Build from the approved spray frames and show the total Paint cost before
      approval. Accept at most 32 distinct selected cells total per confirmation.
      Group absolute coordinates into one transaction per touched chunk.
- [ ] Track each group as pending, confirmed or failed in an operation view model.
      Keep terminal `ChunkSpray.ok` and `SprayResult` separate from unresolved groups.
      Neither a built transaction nor a wallet signature proves a landed spray.
- [ ] Preserve the original operation, per-chunk intent association, signed bytes
      and signature as required by the coordinated contract. Recover tracking after
      navigation or restart. Reconcile the original signature before deciding that
      an uncertain group failed or can be attempted again.
- [ ] Show first-use chunk creation as confirmation pending. First-use rent or
      sponsor failure must not be reported as a completed spray. Burn and pixel
      writes are atomic per chunk; different chunks can have different outcomes.
- [ ] Update landed pixels, confirmed ATA Paint and ranks from confirmed outcomes.
      Do not replay successful or uncertain groups as fresh burns. A definite failure
      spends no Paint for that group; the sponsor may still incur a network fee.
      Refresh the remaining confirmed state after partial success.
- [ ] Exercise cold and warm chunks, cancellation, budget exhaustion, insufficient
      Paint, duplicate positions, lost responses, reconnect, partial success and
      stale seasons on the validated devnet program before activation.

## Solana reads and live recovery

- [ ] Use the agreed Solana devnet read/send/subscription configuration. Remove
      active ER/Magic Router/delegation assumptions for this path. No automatic ER
      fallback, deferred cross-ledger burn or hybrid settlement is permitted.
- [ ] Establish a snapshot baseline and subscription handoff that can detect missed
      updates. Recover after disconnects or gaps, deduplicate repeated events and
      reconcile against authoritative account state at the agreed commitment.
- [ ] Invalidate stale pixel attribution, time and rank information after forks or
      moderation. Retain null when metadata is unavailable. Slot is not a timestamp.
      Keep confirmed interactive views distinct from finalized season archives.
- [ ] Preserve the user's viewport while refreshing. Validate reconnect and season
      rollover behavior, including a pending operation from an earlier season.
      Retire ER commit/quota assumptions through backend #73 and the lifecycle spec.

## API, SDK and payment boundaries

- [ ] Apply the agreed `GameDto` conversion recursively, using slug IDs, URL art and
      approved theme keys. Map null to `[TBD]` only for `OrTbd` display fields.
      Preserve semantic nulls and reject missing balances, prices or entitlements.
- [ ] Keep base-unit amounts exact. Paint/count conversions must remain safe integers;
      a wider representation needs a coordinated wire and client change.
- [ ] Keep installation flags, local history, device-game opt-in and inventory on
      the phone. Agree store links and local app identifiers before real Get/Open.
- [ ] Replace mock gameplay evidence with the verified SDK handoff. Retain the nonce
      in the SDK/session adapter, reconcile the same pending result and show actual
      confirmed awards. An achievement ID alone cannot unlock or mint in production.
- [ ] Keep currency and paid-game settlement blocked. Before enabling checkout,
      replace the current catch-all failure conversion so timeouts remain uncertain.
      Preserve quote/signature recovery and grant ownership only after confirmed
      payment. Wallet signing and sponsored fees do not establish payment success.

## Activation evidence

For each enabled feature, record the exact FE, API, program and IDL versions, the
configured devnet target, the accepted decision status and the physical Seeker
results. Include negative cases and cold/warm confirmation, sponsor-cost, transaction
fit and contention measurements required by [ONCHAIN v3](ONCHAIN.md).

Keep simulated receipts visibly marked and keep real transactions disabled until
the corresponding contracts, owner guidance and required checks agree. A docs merge,
health response or mock screenshot is not activation evidence. Gate declarations
still follow [WORKFLOW.md](WORKFLOW.md) and maintainer confirmation.
