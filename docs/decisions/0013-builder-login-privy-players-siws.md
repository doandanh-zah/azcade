# 0013: Privy for builder login, SIWS and SGT for players

Status: accepted
Date: 2026-12-18

## Context

The builder portal already has real sign-in with Phantom (SIWS) on the stable portal origin. Many target builders are Web2 or AI-assisted developers without a Solana wallet. Zah prefers Privy for login. Players on a Seeker already have a wallet, and 0006 defines how their Seeker Genesis Token (SGT) is verified. `docs/TECH_STACK.md` does not allow wallets-as-a-service that hold user keys without a decision record.

## Decision

- Builder portal: add Privy login (email, Google, external Solana wallet). Embedded wallet creation stays off, so Privy does not hold keys for builders. Builder identity on the server is the Privy user ID, verified from the Privy access token on every request. Admin capabilities stay server-side and separate from login.
- Order: Privy is part of Milestone 1. Most target builders have no Phantom wallet, so real uploads open only once Privy sign-in works on the portal. The existing Phantom sign-in may stay as a fallback during the pilot until builder records are migrated.
- Players (mobile Lobby): keep SIWS with MWA and the SGT check in 0006. No Privy on mobile in M1.
- If payouts to builders are added later, the payout wallet is a separate, explicitly linked address.

## Options considered

- Privy on web and mobile: adds a second login stack to the Lobby without a player need in M1, and the SGT proof still needs a signed wallet message.
- Turnkey: Zah has more experience with Privy.
- Keep Phantom only: excludes builders without a wallet.
- Add Privy after Milestone 1: the first builders to test uploads would need a wallet they do not have. Zah chose Privy in Milestone 1 on 2026-12-18.

## Consequences

- New dependencies (Privy web SDK, server token verification) need approval and pinned versions in `docs/TECH_STACK.md`.
- `docs/API.md` gets the builder auth change in a backend PR. Existing builder records need a migration plan from wallet identity to Privy user ID.
- AGENTS.md section 1.2 and decision 0006 are unchanged.
