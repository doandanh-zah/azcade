-- Backend-only storage. Wallet proof and token hashing happen in the API.
begin;
create schema azcade_builder;
revoke all on schema azcade_builder from public, anon, authenticated;
grant usage on schema azcade_builder to service_role;

create table azcade_builder.identities (
  id uuid primary key default gen_random_uuid(),
  wallet text not null unique check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  created_at timestamptz not null default now()
);
create table azcade_builder.capabilities (
  builder_id uuid not null references azcade_builder.identities(id),
  capability text not null check (capability in ('review', 'publish')),
  primary key (builder_id, capability)
);
create table azcade_builder.challenges (
  nonce text primary key check (nonce ~ '^[A-Za-z0-9]{16,128}$'),
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  domain text not null check (length(domain) > 0),
  uri text not null check (uri like 'https://%'),
  message text not null check (length(message) > 0),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  check (expires_at = issued_at + interval '5 minutes')
);
create table azcade_builder.sessions (
  id uuid primary key,
  builder_id uuid not null references azcade_builder.identities(id),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  issuer text not null check (issuer like 'https://%'),
  audience text not null check (audience in ('azcade-builder', 'azcade-admin')),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at = issued_at + interval '1 hour'),
  check (revoked_at is null or revoked_at >= issued_at)
);
create index on azcade_builder.sessions (builder_id);

alter table azcade_builder.identities enable row level security;
alter table azcade_builder.capabilities enable row level security;
alter table azcade_builder.challenges enable row level security;
alter table azcade_builder.sessions enable row level security;
revoke all on all tables in schema azcade_builder from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema azcade_builder to service_role;
-- Supabase service_role bypasses RLS. No browser role receives a policy/grant.

-- Call only AFTER exact SIWS context and Ed25519 proof validation in the API.
-- DELETE rechecks the predicate after a concurrent delete/update waits.
create function azcade_builder.consume_challenge(
  expected_nonce text, expected_wallet text, expected_domain text,
  expected_uri text, expected_message text,
  expected_issued_at timestamptz, expected_expires_at timestamptz
) returns setof azcade_builder.challenges
language sql volatile security invoker set search_path = '' as $$
  delete from azcade_builder.challenges
  where nonce = expected_nonce and wallet = expected_wallet
    and domain = expected_domain and uri = expected_uri
    and message = expected_message and issued_at = expected_issued_at
    and expires_at = expected_expires_at
    and issued_at <= clock_timestamp() and expires_at > clock_timestamp()
  returning *;
$$;

-- Signature, issuer and audience cryptographic checks still belong to the API.
-- Admin access additionally needs a current capability lookup, never a token role.
create function azcade_builder.active_session(
  expected_hash text, expected_issuer text, expected_audience text
) returns setof azcade_builder.sessions
language sql volatile security invoker set search_path = '' as $$
  select * from azcade_builder.sessions
  where token_hash = expected_hash and issuer = expected_issuer
    and audience = expected_audience and revoked_at is null
    and issued_at <= clock_timestamp() and expires_at > clock_timestamp();
$$;
revoke all on all functions in schema azcade_builder from public, anon, authenticated;
grant execute on all functions in schema azcade_builder to service_role;
commit;
