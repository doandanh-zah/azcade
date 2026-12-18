\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. All fixtures are synthetic, with no associated keypair.
-- After loading with -v player_race=1, run synthetic_player_consume() from two
-- connections: exactly one row consumed and one empty result.
begin;

set local role service_role;

-- 1. Challenge issuance, validation constraints, single-use consume and replay rejection.
select azcade_player.put_challenge(
  repeat('a', 32),
  repeat('1', 32),
  'synthetic player siws challenge',
  1800000000000,
  1800000300000
);

do $$
declare
  c azcade_player.challenges;
  n int;
begin
  -- Duplicate nonce must fail.
  begin
    perform azcade_player.put_challenge(
      repeat('a', 32),
      repeat('1', 32),
      'replacement challenge',
      1800000000000,
      1800000300000
    );
    raise exception 'duplicate nonce allowed';
  exception when unique_violation then null;
  end;

  -- Invalid nonce format must fail.
  begin
    perform azcade_player.put_challenge(
      'short-nonce',
      repeat('1', 32),
      'bad nonce',
      1800000000000,
      1800000300000
    );
    raise exception 'invalid nonce allowed';
  exception when check_violation then null;
  end;

  -- Invalid lifetime (not exactly +300000ms) must fail.
  begin
    perform azcade_player.put_challenge(
      repeat('b', 32),
      repeat('1', 32),
      'bad expiry',
      1800000000000,
      1800000600000
    );
    raise exception 'invalid lifetime allowed';
  exception when check_violation then null;
  end;

  -- get_challenge returns unconsumed challenge.
  select * into c from azcade_player.get_challenge(repeat('a', 32));
  if not found or c.wallet <> repeat('1', 32) or c.consumed_at is not null then
    raise exception 'get_challenge failed';
  end if;

  -- Mismatched context must NOT consume the challenge.
  select count(*) into n
  from azcade_player.consume_challenge(
    c.nonce, c.wallet, 'wrong message', c.issued_at_ms, c.expires_at_ms
  );
  if n <> 0 then raise exception 'wrong message consumed'; end if;

  select count(*) into n
  from azcade_player.consume_challenge(
    c.nonce, repeat('2', 32), c.message, c.issued_at_ms, c.expires_at_ms
  );
  if n <> 0 then raise exception 'wrong wallet consumed'; end if;

  -- Valid consume succeeds once and marks consumed_at.
  select count(*) into n
  from azcade_player.consume_challenge(
    c.nonce, c.wallet, c.message, c.issued_at_ms, c.expires_at_ms
  );
  if n <> 1 then raise exception 'valid consume failed'; end if;

  -- get_challenge no longer returns consumed challenge.
  if exists (select 1 from azcade_player.get_challenge(repeat('a', 32))) then
    raise exception 'consumed challenge still readable';
  end if;

  -- Replay consume must return 0 rows.
  select count(*) into n
  from azcade_player.consume_challenge(
    c.nonce, c.wallet, c.message, c.issued_at_ms, c.expires_at_ms
  );
  if n <> 0 then raise exception 'replay consumed'; end if;
end $$;

-- 2. One Seeker = one player and reverse wallet binding uniqueness.
do $$
declare
  p1 azcade_player.profiles;
  p2 azcade_player.profiles;
  loaded azcade_player.profiles;
begin
  p1 := azcade_player.upsert_player_profile(repeat('A', 32), repeat('1', 32));
  if p1.sgt_mint <> repeat('A', 32) or p1.wallet <> repeat('1', 32) or p1.display_name is not null then
    raise exception 'profile create failed';
  end if;

  -- Idempotent repeat for the exact same binding succeeds.
  p2 := azcade_player.upsert_player_profile(repeat('A', 32), repeat('1', 32));
  if p2.sgt_mint <> p1.sgt_mint or p2.wallet <> p1.wallet or p2.created_at <> p1.created_at then
    raise exception 'idempotent upsert failed';
  end if;

  -- get_player_profile returns the profile.
  select * into loaded from azcade_player.get_player_profile(repeat('A', 32));
  if not found or loaded.wallet <> repeat('1', 32) then
    raise exception 'get_player_profile failed';
  end if;

  -- Same SGT bound to a DIFFERENT wallet must raise P0001 WALLET_BINDING_CONFLICT.
  begin
    perform azcade_player.upsert_player_profile(repeat('A', 32), repeat('2', 32));
    raise exception 'sgt rebinding allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'WALLET_BINDING_CONFLICT' then raise; end if;
  end;

  -- Same wallet bound to a DIFFERENT SGT must raise P0001 WALLET_BINDING_CONFLICT.
  begin
    perform azcade_player.upsert_player_profile(repeat('B', 32), repeat('1', 32));
    raise exception 'wallet rebinding allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'WALLET_BINDING_CONFLICT' then raise; end if;
  end;

  -- Direct table access from service_role must be denied (function execution only).
  begin
    perform * from azcade_player.challenges;
    raise exception 'service_role direct challenges read allowed';
  exception when insufficient_privilege then null;
  end;

  begin
    perform * from azcade_player.profiles;
    raise exception 'service_role direct profiles read allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

-- 3. Role isolation and RLS checks.
do $$
declare
  r text;
  t text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_schema_privilege(r, 'azcade_player', 'USAGE') then
      raise exception 'browser schema exposed to %', r;
    end if;
    foreach t in array array['challenges', 'profiles'] loop
      if has_table_privilege(r, 'azcade_player.' || t, 'SELECT,INSERT,UPDATE,DELETE') then
        raise exception 'browser table % exposed to %', t, r;
      end if;
    end loop;
    if has_function_privilege(r, 'azcade_player.get_player_profile(text)', 'EXECUTE') then
      raise exception 'browser function exposed to %', r;
    end if;
    if has_function_privilege(r, 'azcade_player.consume_challenge(text,text,text,bigint,bigint)', 'EXECUTE') then
      raise exception 'browser consume exposed to %', r;
    end if;
  end loop;

  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'azcade_player'
      and c.relkind = 'r'
      and not c.relrowsecurity
  ) then
    raise exception 'missing RLS on azcade_player table';
  end if;
end $$;

set local role anon;
do $$ begin
  begin
    perform * from azcade_player.profiles;
    raise exception 'anon read succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role authenticated;
do $$ begin
  begin
    perform azcade_player.upsert_player_profile(repeat('C', 32), repeat('3', 32));
    raise exception 'authenticated execute succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
\echo 'player auth assertions passed'

\if :{?player_race}
set role service_role;
select azcade_player.put_challenge(
  repeat('c', 32),
  repeat('1', 32),
  'synthetic player race challenge',
  1800000000000,
  1800000300000
);
reset role;
create function public.synthetic_player_consume() returns int
language sql security invoker as $$
  select count(*)::int
  from azcade_player.consume_challenge(
    repeat('c', 32),
    repeat('1', 32),
    'synthetic player race challenge',
    1800000000000,
    1800000300000
  );
$$;
grant execute on function public.synthetic_player_consume() to service_role;
\endif
