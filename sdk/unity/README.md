# sdk/unity

Unity C# SDK that partner games integrate. Talks to the `/v1/sdk/*` routes in `docs/API.md`.

Status: not scaffolded yet.

## Scope for the hackathon

- Start session, report result, show paint earned.
- Open the JetPaint app for sign-in and purchases (deep link). The SDK never signs transactions itself.

## Local rules

- No blocking calls on the main thread. Async APIs return `Task`.
- No secrets in the SDK. The game key is public by design, anti-cheat runs on the server.
