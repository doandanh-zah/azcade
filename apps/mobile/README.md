# apps/mobile

React Native + Expo app for Seeker: game hub, live canvas, wallet sign-in.

Status: not scaffolded yet.

## Scaffold (when approved)

Use the official Solana Mobile Expo template. Record pinned versions in `docs/TECH_STACK.md`.

## Local rules

- Figma first: build only screens approved in Figma (`docs/DESIGN.md`). Use tokens from `docs/design/tokens.json`, never hardcoded colors or sizes.

- Wallet: Mobile Wallet Adapter only. Never handle private keys in the app.
- Canvas: `@shopify/react-native-skia`. Subscribe to `CanvasChunk` accounts on the ER endpoint for live updates, use `GET /v1/canvas/:seasonId/snapshot` for first load.
- Program transactions go through the Magic Router (`MAGIC_ROUTER_URL`).
- Paint balance is read from the onchain `Player` account, not trusted from the API.
- Only `EXPO_PUBLIC_*` env vars may reach the app bundle. Never ship secrets.
