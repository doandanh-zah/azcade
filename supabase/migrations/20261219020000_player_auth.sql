-- Backend-only Player Auth storage for MWA + SIWS + Helius SGT verification.
-- One Seeker Genesis Token (SGT) mint = one player, with reverse wallet uniqueness.
-- No browser role receives schema, table or function privileges.
-- service_role receives schema usage and function execution only.
begin;

create schema azcade_player;
revoke all on schema azcade_player from public, anon, authenticated, service_role;
grant usage on schema azcade_player to service_role;

create table azcade_player.challenges (
  nonce text primary key check (nonce ~ '^[0-9a-f]{32}$'),
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  message text not null check (octet_length(message) between 1 and 2048),
  issued_at_ms bigint not null check (issued_at_ms >= 0),
  expires_at_ms bigint not null check (expires_at_ms = issued_at_ms + 300000),
  consumed_at timestamptz
);

create table azcade_player.profiles (
  sgt_mint text primary key check (sgt_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  wallet text not null unique check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  display_name text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

alter table azcade_player.challenges enable row level security;
alter table azcade_player.profiles enable row level security;

revoke all on all tables in schema azcade_player from public, anon, authenticated, service_role;

create function azcade_player.put_challenge(
  p_nonce text,
  p_wallet text,
  p_message text,
  p_issued_at_ms bigint,
  p_expires_at_ms bigint
) returns void
language sql volatile security definer set search_path = '' as $$
  insert into azcade_player.challenges (
    nonce, wallet, message, issued_at_ms, expires_at_ms
  ) values (
    p_nonce, p_wallet, p_message, p_issued_at_ms, p_expires_at_ms
  );
$$;

create function azcade_player.get_challenge(
  p_nonce text
) returns setof azcade_player.challenges
language sql stable security definer set search_path = '' as $$
  select *
  from azcade_player.challenges
  where nonce = p_nonce
    and consumed_at is null;
$$;

-- Call only AFTER exact SIWS context and Ed25519 signature validation in the API.
-- UPDATE rechecks consumed_at is null after a concurrent update waits on the row lock.
create function azcade_player.consume_challenge(
  p_nonce text,
  p_wallet text,
  p_message text,
  p_issued_at_ms bigint,
  p_expires_at_ms bigint
) returns setof azcade_player.challenges
language sql volatile security definer set search_path = '' as $$
  update azcade_player.challenges
  set consumed_at = clock_timestamp()
  where nonce = p_nonce
    and wallet = p_wallet
    and message = p_message
    and issued_at_ms = p_issued_at_ms
    and expires_at_ms = p_expires_at_ms
    and consumed_at is null
  returning *;
$$;

-- Idempotently create or verify a 1:1 (sgt_mint, wallet) binding.
-- Rejects any mismatch in either direction with P0001 WALLET_BINDING_CONFLICT.
create function azcade_player.upsert_player_profile(
  p_sgt_mint text,
  p_wallet text
) returns azcade_player.profiles
language plpgsql volatile security definer set search_path = '' as $$
declare
  existing_by_mint azcade_player.profiles;
  existing_by_wallet azcade_player.profiles;
  result_row azcade_player.profiles;
begin
  if p_sgt_mint is null or p_wallet is null then
    raise exception 'Invalid player identity' using errcode = '22004';
  end if;

  select * into existing_by_mint
  from azcade_player.profiles
  where sgt_mint = p_sgt_mint
  for update;

  if found then
    if existing_by_mint.wallet is distinct from p_wallet then
      raise exception 'WALLET_BINDING_CONFLICT' using errcode = 'P0001';
    end if;
    return existing_by_mint;
  end if;

  select * into existing_by_wallet
  from azcade_player.profiles
  where wallet = p_wallet
  for update;

  if found then
    if existing_by_wallet.sgt_mint is distinct from p_sgt_mint then
      raise exception 'WALLET_BINDING_CONFLICT' using errcode = 'P0001';
    end if;
    return existing_by_wallet;
  end if;

  begin
    insert into azcade_player.profiles (sgt_mint, wallet)
    values (p_sgt_mint, p_wallet)
    returning * into result_row;
    return result_row;
  exception when unique_violation then
    select * into result_row
    from azcade_player.profiles
    where sgt_mint = p_sgt_mint
      and wallet = p_wallet;
    if found then
      return result_row;
    end if;
    raise exception 'WALLET_BINDING_CONFLICT' using errcode = 'P0001';
  end;
end;
$$;

create function azcade_player.get_player_profile(
  p_sgt_mint text
) returns setof azcade_player.profiles
language sql stable security definer set search_path = '' as $$
  select *
  from azcade_player.profiles
  where sgt_mint = p_sgt_mint;
$$;

revoke all on all functions in schema azcade_player from public, anon, authenticated, service_role;
grant execute on function
  azcade_player.put_challenge(text, text, text, bigint, bigint),
  azcade_player.get_challenge(text),
  azcade_player.consume_challenge(text, text, text, bigint, bigint),
  azcade_player.upsert_player_profile(text, text),
  azcade_player.get_player_profile(text)
to service_role;

commit;
