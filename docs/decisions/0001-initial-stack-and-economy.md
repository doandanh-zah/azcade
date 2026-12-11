# 0001: Initial stack and economy

Status: accepted
Date: 2026-12-12

## Context

JetPaint must ship a real-time onchain canvas on Seeker for a Solana hackathon, with the lightest possible stack, and win on real usage metrics.

## Decision

- Stack as listed in `docs/TECH_STACK.md`: Anchor 1.0 program, MagicBlock Ephemeral Rollups for the canvas, React Native + Expo app, Hono API on Supabase Edge Functions, Unity C# SDK, Helius RPC.
- Economy as listed in `docs/PRODUCT.md`: paint is a non-transferable counter, no project token, cosmetic Season Pass split 60/40, in-game purchases 90/10, one Seeker = one player via SGT.
- No sponsor dependency before the hackathon.

## Options considered

- Tradable paint token: rejected, invites farming and speculation, and turns the canvas into a market instead of a game.
- Pinocchio or Quasar instead of Anchor: fewer compute units but slower to build. Revisit only if compute becomes the bottleneck.
- Rust Axum API: kept as fallback only. Edge Functions are enough and share TypeScript types with the app.

## Consequences

- Paint has no market value, so the loop must be fun on its own. The Canvas War test validates this.
- The API holds `paint_authority`, so the daily cap onchain is the main safety limit.
