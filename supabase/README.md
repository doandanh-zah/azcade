# supabase

Postgres migrations and Supabase config.

Status: not scaffolded yet.

## Local rules

- Schema changes only through migrations. Never edit the remote DB by hand.
- Row Level Security on every table that the app can reach.
- No personal data beyond what the API contract needs (wallet, SGT mint, session data).
