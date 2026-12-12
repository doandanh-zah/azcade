# Architecture

## Components

```mermaid
flowchart LR
  subgraph Seeker["Seeker phone"]
    App["AZCADE app<br/>(React Native + Expo)"]
    Game["Partner game<br/>(Unity + AZCADE SDK)"]
    Wallet["Seed Vault wallet<br/>(MWA)"]
  end

  API["AZCADE API<br/>(Hono on Supabase Edge Functions)"]
  DB[("Supabase Postgres")]
  Helius["Helius RPC + DAS"]
  Router["MagicBlock Magic Router"]
  ER["Ephemeral Rollup<br/>(canvas + players during season)"]
  Solana["Solana devnet<br/>(azcade program)"]

  App -- sign in, tx signing --> Wallet
  App -- REST --> API
  Game -- SDK session + result --> API
  API --> DB
  API -- SGT check --> Helius
  API -- grant_paint, co-sign --> Router
  App -- spray pixels --> Router
  App -- live canvas subscription --> ER
  Router --> ER
  Router --> Solana
  ER -- commit / undelegate --> Solana
```

## Who owns what

| Data | Lives in | Notes |
|---|---|---|
| Paint balance, daily counter | `Player` account (onchain, delegated to ER during season) | Source of truth for paint |
| Live season status and totals | `SeasonState` account (onchain, delegated to ER during season) | Gate for every ER instruction. `Season` itself is never delegated |
| Canvas pixels | `CanvasChunk` accounts (onchain, delegated to ER during season) | Committed back to Solana on a schedule and at season end |
| Faction scores | `Faction` accounts | Updated in the same instruction that writes pixels |
| Season Pass purchases, USDC | `Season` vault token account | Split at settlement |
| Paint generated per game | `GameSeasonStats` accounts | Drives the 60% dev pool split |
| Game sessions, anti-cheat signals | Postgres | Raw events, never the source of truth for paint |
| Dev submissions, review status | Postgres | Offchain workflow |
| Sessions, nonces | Postgres | Short-lived |

## Key flows

### Sign in

1. App asks API for a challenge (`POST /v1/auth/challenge`).
2. User signs it with MWA (Sign-In With Solana).
3. API verifies the signature and checks that the wallet holds a Seeker Genesis Token via Helius.
4. API returns a session token. If no `Player` account exists, API returns a co-signed `init_player` + `delegate_player` transaction for the app to submit, so the `Player` is on the ER from the start.

### Earn paint

1. Game calls the SDK, which opens a session (`POST /v1/sdk/sessions`).
2. Game reports the result (`POST /v1/sdk/sessions/:id/result`).
3. API runs anti-cheat checks (min duration, rate limits, per-game rules).
4. API, as `paint_authority`, sends `grant_paint` through the Magic Router. The program enforces the daily cap.

### Spray

1. App builds a `spray_pixels` transaction and the player signs it with MWA.
2. Transaction goes through the Magic Router to the Ephemeral Rollup.
3. Every app subscribed to the canvas chunks sees the change in milliseconds.

### Season end

1. Admin calls `close_season` on the ER in batches: the season is marked Ended, canvas, factions, stats and players are committed and undelegated back to Solana.
2. Admin calls `end_season` on Solana once every account is back.
3. Season 1 onward: admin calls `settle_season` (the vault splits into dev pool and platform share), devs call `claim_dev_payout`, players receive their badge.

## Trust model

- The API is trusted to report game results honestly (it holds `paint_authority`). The program limits damage with the daily cap per player.
- Players never trust the API for paint balance: they read it from the `Player` account.
- The API never holds user keys. Users sign their own transactions with MWA.
