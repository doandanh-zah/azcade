# Decision records

Any change to the stack, the economy rules, PDA seeds or the hard rules in `AGENTS.md` needs a decision record here, approved by the maintainer.

File name: `NNNN-short-title.md` (for example `0002-use-pass-receipt-pda.md`).

## Index

| Record | Title | Status |
|---|---|---|
| [0001](0001-initial-stack-and-economy.md) | Initial stack and economy | accepted |
| [0002](0002-azcade-scope-and-rename.md) | Rename to AZCADE and lock the hackathon scope | accepted, partly replaced by 0003 and 0007 |
| [0003](0003-season0-scope-and-er-delegation.md) | Season 0 build scope and Ephemeral Rollup delegation fixes | accepted, partly replaced by 0007 |
| [0004](0004-orchestrators-gates-and-license.md) | Area orchestrators, build gates, license | accepted |
| [0005](0005-er-findings-and-program-versions.md) | Ephemeral Rollup findings and program versions for Season 0 | accepted, item 5 replaced by 0007 |
| [0006](0006-sgt-read-only.md) | Allow mainnet reads only for Seeker Genesis Token verification | proposed |
| [0007](0007-store-first-no-factions-paint-token.md) | Store first, no factions, world map canvas, Paint token, achievements | accepted |
| [0008](0008-paint-token-and-canvas-onchain.md) | Paint custody and world canvas execution | proposed |
| [0009](0009-apk-catalog-pilot.md) | Android APK catalog pilot before Season integration | proposed |
| [0010](0010-zero-cost-large-apk-pilot.md) | Zero-cost large APK pilot feasibility | proposed, replaced by 0012 |
| [0011](0011-milestone-1-publish-review-install.md) | Milestone 1 is publish, review and install | accepted |
| [0012](0012-apk-storage-cloudflare-r2.md) | Store APKs on Cloudflare R2 | accepted |
| [0013](0013-builder-login-privy-players-siws.md) | Privy for builder login, SIWS and SGT for players | accepted |
| [0014](0014-backend-on-supabase-edge-web-on-vercel.md) | API stays on Supabase Edge Functions, web on Vercel | accepted |
| [0015](0015-azc-reward-unit-and-checkout-split.md) | AZC reward unit and checkout split | proposed |

## Template

```markdown
# NNNN: Title

Status: proposed | accepted | replaced by NNNN
Date: YYYY-MM-DD

## Context
What problem, and what constraint forces a decision.

## Decision
What we will do.

## Options considered
What else we looked at and why not.

## Consequences
What gets easier, what gets harder, what must be migrated.
```
