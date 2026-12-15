# AZCADE

**Many games. One world.** A community-powered mobile game publisher for Solana Mobile. Player app: Azcade Lobby.

Find games in the Azcade Lobby store, play, earn paint, and spray it on one live onchain world map that every player shares. Indie devs ship their Android games through the builder web portal, get them published on the Solana dApp Store and paid in USDC, with full credit.

> Status: pre-alpha. Docs and contracts first, code next. Devnet only.

## How it works

1. Sign in on a Seeker. One Seeker Genesis Token = one player.
2. Discover games in the store.
3. Play. Verified rounds and achievements earn paint (daily cap, enforced onchain).
4. Spray paint on the shared world map in any of 32 colors. Updates are live for everyone, powered by MagicBlock Ephemeral Rollups.
5. Season ends: players are ranked by pixels sprayed and get a badge, devs get paid from the Season Pass pool.

Paint is a non-transferable token in your wallet: it cannot be bought, sold or transferred. There is no tradable token. Season Pass is cosmetic only.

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
