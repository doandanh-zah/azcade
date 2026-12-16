# 0010: Turnkey social login for builder web and the player app

Status: proposed
Date: 2026-12-16

## Context and scope

Zah requested Turnkey social login and finally clarified that it applies to
**both builder web and the player mobile app** ([#204](https://github.com/doandanh-zah/azcade/issues/204)).
Existing Phantom/SIWS stays operational until a reviewed migration. This
proposal does not activate authentication, approve dependencies or change
`docs/API.md`, `docs/ONCHAIN.md`, player binding or distribution policy.

## Proposed decision

Start with Google OAuth on builder web and Android/Seeker through Turnkey's
managed Auth Proxy, framework-neutral core SDK on web and React Native Wallet Kit
on mobile. Use AZCADE's approved UI, not the SDK's stock screen.
Apple and other providers are later scope. Native login/error/link/conflict
frames need Figma approval before implementation. Keep the current external
wallet connection available specifically for Seeker eligibility and signing.

Social sign-in establishes an AZCADE application account, **not** an eligible
SGT player, a chain signer or publisher permission. Builder identity requires
a separate BE-authorized builder session and ownership mapping. Backend
must define a new account/session contract before FE integration. No new route
name or DTO is established by this record.

An embedded wallet is not required merely to identify a social account. Do not
create one by default until provider/sub-organization defaults and their wallet
creation behavior have been verified in a controlled test. Turnkey can supply
Solana wallet/signing capabilities later, but a new wallet does not own the
user's existing SGT. Never import a user's seed/key or move an SGT to solve this.

For Seeker features, require an explicit fresh SIWS proof from the existing
SGT-owning external wallet and server verification under decision 0006. Bind the
verified social account to that existing player only through the reviewed BE
link policy, with both proofs and replay protection. Maintain one wallet per SGT,
no Season 0 rotation, no automatic reassignment and no duplicate player. A
social account without this proof remains unverified and gains no Paint,
rewards or transaction authority. Existing Paint ATA ownership remains intact.
Social recovery must never rotate the onchain wallet implicitly.

## Backend trust and sessions

Turnkey documents a signed session JWT containing `user_id`, `organization_id`,
`public_key`, `session_type` and `exp`. Its backend guide uses
`verifySessionJwtSignature` from `@turnkey/crypto`, then decodes claims, checks
expiry and applies application-specific authorization. These checks are
necessary, not a complete AZCADE integration by themselves.

BE must select and document the token exchange/proof-of-possession mechanism,
validate the enrolled organization/sub-organization and user association against
trusted records, enforce expiry and expected session type, reject replay/cross-app
proofs, and issue an independently scoped AZCADE session. Do not trust a client
user ID, email, wallet address or decoded unsigned JWT. The documented JWT is
metadata referencing a session keypair, not a credential that stamps Turnkey API
requests. JWT signature validity alone does not establish current revocation,
SGT ownership or AZCADE permissions. BE must resolve those checks and key rotation
behavior before acceptance. Never accept builder/admin tokens as player sessions.

Use native secure session storage, not AsyncStorage for secret key material.
Logout must clear local keys/session display and revoke AZCADE sessions; do not
claim deletion of SDK local state revokes all remote credentials. Define expiry,
refresh, lost-device recovery, remote key invalidation and offline logout copy
in the owning contract. On web prefer the documented IndexedDB nonextractable
key mechanism; do not copy private API keys into localStorage. Raw OAuth tokens, session keypairs, social identifiers
and user-to-wallet mappings must not enter public logs or fixtures.

## Dependencies and setup, not approved installation

Official RN quickstart supports Expo/bare RN and requires native modules,
prebuild/autolinking and a matching OAuth deep-link scheme. Expo Go acceptance is
not claimed. npm metadata checked on 2026-12-16 reports:

| Candidate | Version | Role |
|---|---|---|
| `@turnkey/core` | 2.16.0 | Framework-neutral web OAuth/session client |
| `@turnkey/react-native-wallet-kit` | 2.8.0 | Mobile OAuth/session hooks |
| `@turnkey/crypto` | 2.15.0 | Proposed BE JWT signature helper, subject to Deno review |
| `@turnkey/solana` | 1.1.53 | Research only, not needed for initial social login |

The RN package declares React through 19 and RN >=0.70, which includes current
project version ranges but does not prove Expo58/RN0.88 or Seeker compatibility.
Its peers include gesture handler, safe-area context, SVG, in-app browser and
Apple authentication. The quickstart additionally lists native passkey,
keychain, randomness and AsyncStorage dependencies; reconcile actual package
requirements and Android-only configuration in a dependency PR rather than
copying the full example install. Existing lockfile/native-module compatibility,
crypto polyfills, secure storage behavior and release APK deep links require a
build spike. Do not install or pin any dependency through this proposal.

The official core SDK is intended for frontend JavaScript integrations and
requires no React rewrite of the current vanilla portal. Its ESM bundling, CSP,
popup callback, IndexedDB, dependency size and static-host integration still need
a reviewed build spike. Never import a privileged server stamper into the portal.

Zah must own the Turnkey organization/Auth Proxy configuration and Google OAuth
client configuration. Public mobile values are organization ID, Auth Proxy config
ID, provider client ID and reviewed app scheme/redirect. Privileged API keys and
OAuth client secrets stay in their appropriate server/vendor secret stores,
never Expo public variables. Register exact provider redirect/origin per the
current Turnkey guide; existing builder HTTPS origin is not a mobile callback.
Builder web needs its own exact HTTPS origin/redirect and OAuth configuration
for azcade-builder.vercel.app, kept distinct from mobile callbacks. A shared
Turnkey principal may be linked across surfaces only after reviewed audience
and account-linking configuration; it does not share AZCADE privileges.
Provider plan, billing owner, approved budget, quotas and recovery/export policy
remain [TBD: owner-approved configuration]. No paid provisioning is authorized.

## Implementation and acceptance order

1. BE proposes verified player social identity, token exchange, session revocation,
   linking conflicts and migration in API.md. Existing wallet-only player mapping
   cannot be silently replaced. BE must also propose builder social exchange and
   durable principal linking. Preserve the existing builder ID and all game,
   revision, review, artifact and receipt ownership. Link an existing SIWS builder
   only after fresh authenticated proof of both principals with atomic uniqueness
   checks. Never merge by email or wallet address assertions, create replacement
   owner IDs, orphan games or grant admin/reviewer rights. Define conflict,
   rollback and lost-social-account policies, keeping SIWS available meanwhile.
2. FE obtains approved web/mobile login/link/recovery frames and dependency set,
   implements Google login behind disabled configuration, then controlled Seeker
   acceptance. Basic identity should not automatically create a wallet.
3. Test cancellation, browser interruption, cold/warm deep links, invalid callback,
   wrong organization, expired/tampered/replayed JWT, revoked credential, logout
   uncertainty and re-login. Test duplicate Google identity, provider outage,
   no-SGT wallet, already-bound SGT/wallet, another account claiming the same
   player, concurrent linking and social account loss. No email-based auto-merge.
4. Require end-to-end non-admin dev acceptance and rollback preserving existing
   wallet/SGT players and builder ownership. On web additionally verify callback
   origin/state, popup blocking/cancellation, cross-tab logout, reload, CSP and
   duplicate/concurrent linking. Record measured results, not provider claims.

Program has no mandatory change for social-only application identity or the
APK catalog pilot. Program agreement is needed before any proposal changes the
SGT key, wallet signer, binding/recovery rules or Paint ATA. Keep all real
transactions disabled until the existing devnet/integration gates pass. This
record grants no new mainnet reads, production access or publication permission.

## Verified sources

Official documentation and npm metadata were read on 2026-12-16. No SDK was
installed, vendor account provisioned or runtime login tested in this research.

- [Framework-neutral core SDK](https://docs.turnkey.com/solutions/embedded-wallets/integration-guide/typescript/index)
- [Core package metadata](https://registry.npmjs.org/@turnkey/core/2.16.0)
- [RN getting started](https://docs.turnkey.com/solutions/embedded-wallets/integration-guide/react-native/getting-started)
- [RN social login and callback setup](https://docs.turnkey.com/solutions/embedded-wallets/integration-guide/react-native/authentication/social-logins)
- [Backend session verification](https://docs.turnkey.com/features/authentication/backend-setup)
- [Session JWT, keypair and secure storage semantics](https://docs.turnkey.com/features/authentication/sessions/overview)
- [Solana capabilities](https://docs.turnkey.com/features/networks/solana)
- [RN package metadata](https://registry.npmjs.org/@turnkey/react-native-wallet-kit/2.8.0)
- [Crypto metadata](https://registry.npmjs.org/@turnkey/crypto/2.15.0)
- [Solana metadata](https://registry.npmjs.org/@turnkey/solana/1.1.53)
