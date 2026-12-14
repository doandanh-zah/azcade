# 0005: Ephemeral Rollup findings and program versions for Season 0

Status: accepted
Date: 2026-12-13

Note (2026-12-14): item 5 (faction accounts in `remaining_accounts`) is replaced by 0007, which removes factions.

## Context

Before scaffolding `programs/azcade`, the current MagicBlock docs (quickstart, Anchor how-to, FAQ, fees and commit economics, runtime limits, Magic Router) and the Anchor 1.0 release notes were read on 2026-12-13. They show problems in `docs/ONCHAIN.md` v1:

- `CanvasChunk` holds a 4,096 byte pixel array. Anchor documents a 4 KB stack limit for `Account<T>`, so this account cannot be deserialized the normal way.
- Without a delegated fee payer, MagicBlock accepts only 10 commits per delegated account. The final commit and undelegate at `close_season` counts too. A frequent commit cron would use the quota and leave accounts stuck on the ER.
- Each delegation session costs 3,000,000 lamports, taken from a deposit paid by the delegation payer (fees page, values checked on 2026-11-19). `docs/ONCHAIN.md` did not say who pays for `init_player` and `delegate_player`. A new Seeker wallet has no devnet SOL.
- Anchor 1.0 rejects the same mutable account passed twice unless marked `dup`. `spray_pixels` can pass the same `Faction` as old and new owner.
- `ephemeral-rollups-sdk` 0.20.x needs `anchor-lang` 1.2.2+ and only works with devnet US (validator 2.0). 0.18.x works with the public ERs, including devnet Asia, and with validator v1 and v2.

## Decision

1. Versions: Anchor 1.0.2, `ephemeral-rollups-sdk` 0.18.2 with the `anchor` feature, ER region devnet Asia. Exact versions are pinned in lockfiles and in `docs/TECH_STACK.md` by the scaffold PR. Upgrade to SDK 0.20.x after Season 0.
2. `paint_authority` is the fee payer, rent payer and delegation payer for the `init_player` + `delegate_player` transaction. Players only sign. Players never need SOL for Season 0.
3. Season 0 commits season accounts once every 24 hours, without a delegated fee payer. `commit_season_accounts` commits every season account in one ER transaction and the program refuses more than 8 mid-season commits per season, so at least 2 commits stay free for `close_season`. `Player` is never committed mid-season, only at `close_season`.
4. `CanvasChunk` becomes a zero-copy account (`#[account(zero_copy)]`, accessed with `AccountLoader`). Its size stays under MagicBlock's 10,240 byte commit limit. It carries an explicit `_padding: u8` so the struct has no implicit padding.
5. `spray_pixels` and `moderate_pixels` write one `CanvasChunk` per transaction and take every `Faction` of the season once, through `remaining_accounts`, ordered by `faction_id`.
6. `commit_season_accounts` can be signed by `paint_authority` (held by the API for its daily cron) or the admin, so the daily cron does not need the admin key. Ending the season (`close_season`, `end_season`) still needs the admin key. The 8 commit cap keeps the final commits free whoever signs.

## Options considered

- SDK 0.20.1 + Anchor 1.2.2 + devnet US: newer, but farther from Vietnam, so higher spray latency. Rejected for Season 0.
- Players pay their own rent and delegation: rejected. It adds a "fund your wallet" step before the first round.
- Hourly commits with a delegated fee payer and `magic_fee_vault`: more durable onchain history, but more accounts and setup the docs do not fully describe. Rejected for Season 0. The app reads the live canvas from the ER, so daily commits do not slow it down.
- Keep `Account<T>` for `CanvasChunk` and use smaller chunks: more accounts to create, delegate and commit. Rejected.
- Mark faction accounts `dup` in fixed slots: works for 2 factions, breaks for 3. Rejected.

## Consequences

- Layout changes before the first deploy: `CanvasChunk` is zero-copy, `SeasonState` gains `faction_count` and `commits_done`. No deployed accounts exist, so no migration.
- The API must hold SOL on the `paint_authority` wallet to onboard players. Cost per player is measured on devnet in the player task: `[TBD: real number]`.
- The API keeps the list of `sgt_mint` values that have a `Player` account. Delegated accounts are owned by the Delegation Program on Solana, so `getProgramAccounts` on our program does not find them, and the Magic Router does not support `getProgramAccounts`.
- The app splits a spray across chunks into one transaction per chunk.
- Open question 1 of `docs/ONCHAIN.md` v1 is answered by the MagicBlock FAQ (every Solana account is readable on the ER, only delegated accounts are writable). Season 0 keeps copying `Config` fields into `SeasonState` anyway.
