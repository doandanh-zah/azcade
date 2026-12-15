# Builder auth storage checks

The migration adds a private `azcade_builder` schema. It is intentionally not a
PostgREST RPC surface. Only backend `service_role` has schema, table and function
privileges. Browser `anon` and `authenticated` roles have neither privileges nor
RLS policies. Capabilities have no default grants. A later trusted API adapter
must verify wallet signatures before atomic challenge consumption, cryptographically
validate tokens before session lookup, and authorize current capabilities for
admin operations. This migration does not implement HTTP or authenticate users.

Sessions retain only a server-computed SHA-256 token hash. They expire after one
hour and can be revoked independently of signature validity. Session issuer and
audience are bound at lookup. Use different signing secrets and audiences for
builder and admin tokens. No player SGT identity or Paint state is involved.
Challenge consumption compares every stored proof context field, checks database
wall-clock expiry and atomically deletes once. Invalid expected fields preserve
the challenge. A failed downstream operation does not restore a consumed nonce.
Request a fresh challenge after such failure.

## Disposable PostgreSQL test

Use installed PostgreSQL server binaries, not the libpq-only `initdb` symlink.
The commands below were verified with PostgreSQL 15.15. No dependencies are added.
Use a new, empty test directory and an unused port. Never point these commands at
an existing cluster or a remote database. All data, sockets and logs stay on SSD.

```bash
export AZCADE_TEST_ROOT="$AZCADE_SSD_ROOT/.azcade-tests/97"
export AZCADE_PG_BIN=/opt/homebrew/opt/postgresql@15/bin
mkdir -p "$AZCADE_TEST_ROOT/socket"
"$AZCADE_PG_BIN/initdb" -D "$AZCADE_TEST_ROOT/data" --auth-local=trust --auth-host=reject > "$AZCADE_TEST_ROOT/init.log"
"$AZCADE_PG_BIN/pg_ctl" -D "$AZCADE_TEST_ROOT/data" -l "$AZCADE_TEST_ROOT/postgres.log" -o "-k '$AZCADE_TEST_ROOT/socket' -p 55997 -c listen_addresses=''" start
export PGHOST="$AZCADE_TEST_ROOT/socket" PGPORT=55997 PGDATABASE=postgres
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -c 'create role anon; create role authenticated; create role service_role bypassrls;'
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215180000_builder_auth.sql -f supabase/tests/builder_auth.sql
```

The SQL assertions roll back their synthetic fixtures. They check uniqueness,
exact lifetimes, context mismatch, replay, expiry, issuer/audience binding,
revocation, RLS flags, security-invoker functions and denied browser reads/role
self-assignment. Test roles emulate Supabase privilege names only. The cluster
is socket-only with rejected TCP authentication. Local trust is suitable only
for this disposable developer cluster, never a production configuration.

## Two-connection consume race

While the disposable cluster is running, seed one synthetic challenge and run
this from the same shell. Expect first result `1` and second result `0`.

```bash
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -c "insert into azcade_builder.challenges values ('syntheticRace0001',repeat('1',32),'builder.example.invalid','https://builder.example.invalid','race',now(),now()+interval '5 minutes');"
AZCADE_RACE_SQL="set role service_role; select count(*) from azcade_builder.challenges c cross join lateral azcade_builder.consume_challenge(c.nonce,c.wallet,c.domain,c.uri,c.message,c.issued_at,c.expires_at) consumed where c.nonce='syntheticRace0001';"
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -Atq -c "begin; $AZCADE_RACE_SQL select pg_sleep(1); commit;" > "$AZCADE_TEST_ROOT/race-first.log" &
AZCADE_FIRST_PID=$!
sleep 0.2
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -Atq -c "$AZCADE_RACE_SQL" > "$AZCADE_TEST_ROOT/race-second.log"
wait "$AZCADE_FIRST_PID"
cat "$AZCADE_TEST_ROOT/race-first.log" "$AZCADE_TEST_ROOT/race-second.log"
"$AZCADE_PG_BIN/pg_ctl" -D "$AZCADE_TEST_ROOT/data" stop
```

The first transaction holds the deleted row until commit. The second reader can
see its earlier version but cannot successfully delete it after the first
commits. This was run against real local PostgreSQL. It does not establish a
Supabase deployment, PostgREST exposure, Helius verification or device acceptance.
The API store adapter and durable identity/session integration remain separate.
