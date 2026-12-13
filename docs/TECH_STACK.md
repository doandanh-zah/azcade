# Tech stack

Goal: the lightest stack that ships a real-time onchain canvas on Seeker. Only the tools below are allowed. Adding or swapping anything needs a decision record in `docs/decisions/` and maintainer approval.

Exact versions are pinned in lockfiles when each package is scaffolded. Record the pinned versions in the table below in the same PR.

| Layer | Choice | Why | Pinned version |
|---|---|---|---|
| Onchain program | Rust + Anchor 1.0 | Fast to build and audit, IDL for clients | 1.0.2 (decision 0005, lockfile at scaffold) |
| Real-time canvas | MagicBlock Ephemeral Rollups (`ephemeral-rollups-sdk`, Anchor feature) | Free, millisecond pixel writes, state commits back to Solana | 0.18.2, `anchor` feature (decision 0005, lockfile at scaffold) |
| Mobile app | React Native + Expo (Solana Mobile template) | Official path for Seeker and the dApp Store | [TBD at scaffold] |
| Wallet | Solana Mobile Wallet Adapter (MWA) | Native Seeker wallet flow | [TBD at scaffold] |
| Canvas rendering | `@shopify/react-native-skia` | GPU drawing for a large pixel grid | [TBD at scaffold] |
| Device identity | Seeker Genesis Token check (Helius DAS / token accounts) + Sign-In With Solana | One device = one player | n/a |
| API | TypeScript + Hono, deployed as a Supabase Edge Function (Deno) | Small, fast, one deploy target | [TBD at scaffold] |
| Database | Supabase Postgres | Sessions, games, dev submissions, analytics | n/a |
| Game SDK | Unity C# package | Most indie mobile games are Unity | [TBD at scaffold] |
| RPC | Helius (devnet) | DAS API for SGT checks, reliable RPC | n/a |
| Web (landing, dev portal later) | Vercel | Static and light pages only | n/a |
| Package manager (TS) | pnpm workspaces | One lockfile for TS packages | [TBD at scaffold] |
| Tests | `anchor test` (program), Vitest (TS), `deno test` (edge functions), Unity Test Framework (SDK) | Native test runner per layer | n/a |
| Lint and format | ESLint + Prettier (TS), `cargo fmt` + `cargo clippy` (Rust) | Standard per language | n/a |

## Not allowed without a decision record

- Other chains or EVM tooling
- A separate backend server (Express, NestJS, Rust Axum service). Rust Axum stays the documented fallback only if Edge Functions hit a hard limit.
- Other state libraries or UI kits in the app beyond what the Expo template ships
- Web3 game engines or wallets-as-a-service that hold user keys
- Pinocchio or Quasar for the program (fewer compute units, but slower to build; revisit only if compute is a real bottleneck)

## Why not Rust everywhere

The program is Rust. The API is TypeScript because it shares types with the mobile app and deploys to Supabase with no servers to manage. If an API hot path ever needs Rust, it gets its own decision record.
