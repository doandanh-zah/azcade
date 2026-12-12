# AZCADE

**Many games. One world.** A community-powered mobile game publisher for Solana Mobile. Player app: Azcade Lobby.

Win a verified round in any game in the hub, earn paint, and spray it on one live onchain canvas for your faction. Indie devs get their Android games published on the Solana dApp Store and paid in USDC, with full credit.

> Status: pre-alpha. Docs and contracts first, code next. Devnet only.

## How it works

1. Sign in on a Seeker. One Seeker Genesis Token = one player.
2. Join a faction for the season.
3. Play games in the hub. Wins earn paint (daily cap, enforced onchain).
4. Spray paint on the shared canvas. Updates are live for everyone, powered by MagicBlock Ephemeral Rollups.
5. Season ends: factions get results, players get a badge, devs get paid from the Season Pass pool.

No token. Paint cannot be bought, sold or transferred. Season Pass is cosmetic only.

## Repo layout

| Path | What |
|---|---|
| `apps/mobile` | React Native + Expo app for Seeker |
| `programs/azcade` | Anchor program |
| `services/api` | Hono API on Supabase Edge Functions |
| `supabase` | Database migrations and config |
| `sdk/unity` | Unity SDK for partner games |
| `docs` | Product, architecture, API and onchain contracts, decisions |

## Docs

- [Product and economy rules](docs/PRODUCT.md)
- [Strategy, competitors, timeline](docs/STRATEGY.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Tech stack](docs/TECH_STACK.md)
- [API contract](docs/API.md)
- [Onchain contract](docs/ONCHAIN.md)
- [Environments and endpoints](docs/ENVIRONMENTS.md)
- [Design rules](docs/DESIGN.md)
- [Team workflow: orchestrators, gates, issues, PRs](docs/WORKFLOW.md)
- [Backlog](docs/BACKLOG.md)
- [Decision records](docs/decisions/)

## Working in this repo

Humans and coding agents follow the same rules: [AGENTS.md](AGENTS.md). Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Code is MIT licensed (see `LICENSE`). The AZCADE name, logo and brand assets are not covered by the license.
