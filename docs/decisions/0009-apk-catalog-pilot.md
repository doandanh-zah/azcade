# 0009: Android APK catalog pilot before Season integration

Status: proposed
Date: 2026-12-15

## Context

Zah selected Android/Unity APKs and AZCADE catalog first in chat, with immediate progress based on dependencies rather than a fixed delivery date. The current mobile and builder portal mock flows do not provide durable submission, review or publication. Backend planning is tracked in [#90](https://github.com/doandanh-zah/azcade/issues/90), frontend scope in [#91](https://github.com/doandanh-zah/azcade/issues/91), and publication design in [#92](https://github.com/doandanh-zah/azcade/issues/92).

The selected direction does not resolve artifact distribution permissions or make the existing third-party dApp Store publishing model approved. This record remains proposed until its activation policy is reviewed; do not infer permission to enable downloads or real transactions from its presence.

## Decision

### Stage 1: submission, review and AZCADE catalog publication

Prioritize native Android APKs, including Unity builds. Preserve builder ownership and credit. Authenticate builders separately from player SGT, with server-enforced ownership and explicit reviewer/publisher capabilities. The auth provider and session policy remain for the owning backend API proposal.

Store artifacts privately and bind submitted metadata and validated bytes to an immutable revision. Review that exact revision, retain feedback, and create a new revision for changes. Approval is separate from publication. Catalog reads must point only to the approved published revision, never a mutable draft or an upload that has merely completed.

Expose Draft, In review, Changes requested, Rejected with reason, Approved awaiting publication, Publishing, Publication failed, Live on AZCADE and Withdrawn as distinct user-visible outcomes. Backend defines their wire representation and permitted operations. Pending/failure must survive reload. Retain the prior live revision while a replacement is prepared or reviewed. Withdrawal removes the public pointer while retaining review and publication history; permissions and audit belong in the API contract.

AZCADE catalog publication is not Solana dApp Store approval, reward eligibility or proof of SDK integration. Before third-party activation, verify builder rights and applicable written consent, and retain the current requirement for written Solana Mobile confirmation. APK/catalog-first does not silently waive that requirement. A controlled artifact download or different distribution route needs its own explicit approved policy and validation before enabling it. Do not execute arbitrary uploads or expose private drafts.

Backend owns concrete artifact bounds, validation, retention, storage and launch contracts. Player metadata must identify the exact published revision and validated APK identity; never infer Android package identifiers from catalog slugs. Exact DTOs, distribution target and download/install/open behavior remain `[TBD: reviewed API contract]`. No auth provider, file limit, external approval or production URL is invented here.

### Stage 2: verified play, Paint and canvas

Submission and catalog publication have no mandatory onchain or payment dependency. Keep verified gameplay evidence, Unity SDK integration, sponsored Paint mint/burn, geographic canvas rendering and reconciliation in Stage 2. Existing binding rules, authority checks, daily caps and validation gates still apply. Real transactions remain disabled until the proposal status and integration prerequisites are resolved and the required devnet and physical Seeker checks pass.

Create reward-eligible GameSeasonStats while the season is Pending and freeze the eligible game roster before activating the season, as required by the current ONCHAIN contract. Later catalog additions do not automatically become reward-eligible games in the active season.

## Options considered

- Finish the full rewards/canvas loop before builder submission: delays a useful catalog pilot behind unrelated program dependencies.
- Start with web games: not selected; remote WebView execution and web hosting are outside this APK pilot.
- Treat internal approval as external store publication: rejected because AZCADE cannot grant Solana dApp Store approval.

## Consequences

Stage 1 needs real ownership, artifact custody, immutable revisions, review audit, publication/withdrawal and failure recovery before it can be called a working MVP. Existing mock screens are reusable views, not implementation evidence. Stage 1 acceptance requires evidence of the complete flow with a real validated test APK:

1. An authenticated builder submits an immutable revision.
2. A separately authorized admin reviews that exact artifact and metadata, then publishes the approved revision to the AZCADE catalog.
3. The player catalog resolves the exact approved APK destination under the validated distribution policy; install and open that build on a physical Seeker.
4. Withdrawal removes the public catalog pointer while preserving history.
5. Unauthorized and cross-owner access is denied; reviewed bytes/metadata cannot be replaced; pending/failed publication survives reload and a replacement draft does not hide the previous live revision.

A catalog entry alone does not satisfy this acceptance while its launch path is unresolved. Record actual revision/hash, device and outcome evidence without inventing participating teams or artifacts. Existing mocks and these documents do not establish MVP completion.

This proposal adds no dependency, payment settlement, economy change, gate declaration or fixed delivery date. Existing gates and Season dates are not changed. API, ONCHAIN, TECH_STACK and ENVIRONMENTS changes remain in their owning lanes. Figma approval is required before building new publication UI.
