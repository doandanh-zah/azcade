# Tech stack

Goal: the lightest stack that ships a real-time onchain canvas on Seeker. Only the tools below are allowed. Adding or swapping anything needs a decision record in `docs/decisions/` and maintainer approval.

Exact versions are pinned in lockfiles when each package is scaffolded. Record the pinned versions in the table below in the same PR.

| Layer | Choice | Why | Pinned version |
|---|---|---|---|
| Onchain program | Rust + Anchor 1.0 | Fast to build and audit, IDL for clients | Anchor CLI and `anchor-lang` 1.0.2, Solana CLI 3.1.10, platform-tools v1.52, host Rust 1.89.0 ([lockfile](../programs/azcade/Cargo.lock), [local checks](../programs/azcade/README.md)) |
| Earlier canvas execution, legacy/inactive | MagicBlock Ephemeral Rollups (`ephemeral-rollups-sdk`, Anchor feature) | Historical 0005 input, no current runtime integration or ER fallback | 0.18.2, `anchor` feature, historical pin only |
| Mobile app | React Native + Expo (Solana Mobile template) | Official path for Seeker and the dApp Store | Expo SDK 58 (`expo` 58.1.3), React Native 0.88.2, React 19.3.0. Template `expo-kit-minimal` from `solana-mobile` CLI 0.7.0 |
| Wallet | Solana Mobile Wallet Adapter (MWA) | Native Seeker wallet flow | `@solana-mobile/seeker-connect-react-native` 0.2.0 (the template's wallet SDK, built on MWA); MWA protocol `@solana-mobile/mobile-wallet-adapter-protocol` and `-protocol-kit` 3.0.3 through `@wallet-ui/react-native-kit` 4.4.2 |
| Canvas rendering | `@shopify/react-native-skia` | GPU drawing for a large pixel grid | 2.14.0 |
| Device identity | Server SIWS proof + genuine Token-2022 SGT ownership over isolated Helius mainnet reads (decision 0006) | Player keyed by verified SGT mint. Development test identities remain isolated | Verification policy and dependencies reviewed before auth integration |
| API | TypeScript + Hono, deployed as a Supabase Edge Function (Deno) | Small, fast, one deploy target | Hono 5.0.3 (`supabase/functions/api/deno.lock`), local Deno 2.9.8, Supabase CLI 3.6.0. Postgres.js 4.3.0 for the private builder store. Native Deno check, test, lint and fmt for the Edge foundation |
| Database | Supabase Postgres | Sessions, games, dev submissions, analytics | n/a |
| Game SDK | Unity C# package | Most indie mobile games are Unity | [TBD at scaffold] |
| RPC | Helius devnet for program activity, isolated read-only mainnet client for SGT ownership | Mainnet exception covers only the SIWS-verified wallet's SGT check. DAS metadata alone is insufficient | n/a |
| Web (landing, builder portal, admin pages) | Vercel | Static and light pages only. The API stays on Supabase Edge Functions (decision 0014) | n/a |
| APK storage | Cloudflare R2, presigned uploads, immutable published keys (decision 0012) | Large files never pass through the API | S3 signing library: [TBD at approval] |
| Builder login | Privy, embedded wallets off, web only (decision 0013) | Builders without a Solana wallet can sign in | [TBD at approval] |
| Package manager (TS) | pnpm | Season 0: one lockfile per app (`apps/mobile/pnpm-lock.yaml`), because the area guard blocks root workspace files (frontend orchestrator decision on #25) | 12.17.0 (`apps/mobile`) |
| Tests | `cargo test --locked` (local program smoke tests), Vitest (TS), `deno test` (edge functions), Unity Test Framework (SDK) | Native test runner per layer | Vitest 5.1.2 (`apps/mobile`) |
| Lint and format | ESLint + Prettier (TS), `cargo fmt` + `cargo clippy` (Rust) | Standard per language | ESLint 9.39.5 + `eslint-config-expo` 58.0.4, Prettier 3.10.2, TypeScript 6.0.3 (`apps/mobile`) |

## Not allowed without a decision record

- Other chains or EVM tooling
- A separate backend server (Express, NestJS, Rust Axum service). Rust Axum stays the documented fallback only if Edge Functions hit a hard limit.
- Other state libraries or UI kits in the app beyond what the Expo template ships
- Web3 game engines or wallets-as-a-service that hold user keys
- Pinocchio or Quasar for the program (fewer compute units, but slower to build; revisit only if compute is a real bottleneck)

## Why not Rust everywhere

The program is Rust. The API is TypeScript because it shares types with the mobile app and deploys to Supabase with no servers to manage. If an API hot path ever needs Rust, it gets its own decision record.

## Identity and execution boundaries

[Environment guidance](ENVIRONMENTS.md) separates sign-in identity from the
transaction cluster. The fixed SIWS identity context is `solana:mainnet` because
SGTs exist there. Every program operation and transaction remains on devnet.
Server-only keys, exact deployment domain/URI and production-disabled dev
allowlisting are required. This change adds no dependency.

[Decision 0008](decisions/0008-paint-token-and-canvas-onchain.md) proposes replacing
the earlier ER path with sponsored Solana base-layer execution. The contract
handoff specifies Solana account reads and event indexing, with no ER, Router,
delegation or daily commit cron. The proposal remains marked proposed. Its
presence in the repo does not approve or verify that path. Keep chain integration
blocked until the proposal is approved, coordinated and verified on devnet.
Existing ER version pins are historical inputs, not a runtime fallback.
