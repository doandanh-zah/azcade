\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. All fixtures are synthetic, with no associated keypair.
begin;

set local role service_role;

do $$
declare
  p1 azcade_player.profiles;
  p2 azcade_player.profiles;
  p_other azcade_player.profiles;
  upgraded azcade_player.profiles;
  preserved azcade_player.profiles;
  loaded azcade_player.profiles;
begin
  -- 1. Non-SGT wallet creation (sgt_mint is null) for multiple distinct wallets.
  p1 := azcade_player.upsert_player_profile(null, repeat('1', 32));
  if p1.wallet <> repeat('1', 32) or p1.sgt_mint is not null or p1.display_name is not null then
    raise exception 'non-SGT profile create failed';
  end if;

  p_other := azcade_player.upsert_player_profile(null, repeat('2', 32));
  if p_other.wallet <> repeat('2', 32) or p_other.sgt_mint is not null then
    raise exception 'second non-SGT profile create failed';
  end if;

  -- 2. Idempotent re-login for non-SGT wallet.
  p2 := azcade_player.upsert_player_profile(null, repeat('1', 32));
  if p2.wallet <> p1.wallet or p2.sgt_mint is not null or p2.created_at <> p1.created_at then
    raise exception 'non-SGT idempotent upsert failed';
  end if;

  -- 3. get_player_profile_by_wallet works for non-SGT profile.
  select * into loaded from azcade_player.get_player_profile_by_wallet(repeat('1', 32));
  if not found or loaded.wallet <> repeat('1', 32) or loaded.sgt_mint is not null then
    raise exception 'get_player_profile_by_wallet failed for non-SGT';
  end if;

  if exists (select 1 from azcade_player.get_player_profile_by_wallet(repeat('9', 32))) then
    raise exception 'unknown wallet returned profile';
  end if;

  -- 4. Seamless upgrade from non-SGT to SGT.
  upgraded := azcade_player.upsert_player_profile(repeat('D', 32), repeat('1', 32));
  if upgraded.wallet <> repeat('1', 32) or upgraded.sgt_mint <> repeat('D', 32) or upgraded.created_at <> p1.created_at then
    raise exception 'upgrade from non-SGT to SGT failed';
  end if;

  select * into loaded from azcade_player.get_player_profile(repeat('D', 32));
  if not found or loaded.wallet <> repeat('1', 32) then
    raise exception 'get_player_profile failed after upgrade';
  end if;

  select * into loaded from azcade_player.get_player_profile_by_wallet(repeat('1', 32));
  if not found or loaded.sgt_mint <> repeat('D', 32) then
    raise exception 'get_player_profile_by_wallet failed after upgrade';
  end if;

  -- 5. 1:1 cross-wallet conflicts raise P0001 WALLET_BINDING_CONFLICT.
  -- 5a. Existing non-SGT wallet attempting to upgrade to already-bound SGT.
  begin
    perform azcade_player.upsert_player_profile(repeat('D', 32), repeat('2', 32));
    raise exception 'cross-wallet SGT upgrade allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'WALLET_BINDING_CONFLICT' then raise; end if;
  end;

  -- 5b. Brand-new wallet attempting to bind already-bound SGT.
  begin
    perform azcade_player.upsert_player_profile(repeat('D', 32), repeat('3', 32));
    raise exception 'cross-wallet SGT bind allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'WALLET_BINDING_CONFLICT' then raise; end if;
  end;

  -- 5c. Already-SGT-bound wallet attempting to bind a different SGT.
  begin
    perform azcade_player.upsert_player_profile(repeat('E', 32), repeat('1', 32));
    raise exception 'different SGT rebind allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'WALLET_BINDING_CONFLICT' then raise; end if;
  end;

  -- 6. Non-erasure of existing SGT on p_sgt_mint is null.
  preserved := azcade_player.upsert_player_profile(null, repeat('1', 32));
  if preserved.wallet <> repeat('1', 32) or preserved.sgt_mint <> repeat('D', 32) then
    raise exception 'existing sgt_mint was erased by null upsert';
  end if;

  -- 7. Null wallet and malformed sgt_mint are rejected.
  begin
    perform azcade_player.upsert_player_profile(null, null);
    raise exception 'null wallet allowed';
  exception when sqlstate '22004' then null;
  end;

  begin
    perform azcade_player.upsert_player_profile('bad-mint', repeat('4', 32));
    raise exception 'malformed sgt_mint allowed';
  exception when check_violation then null;
  end;

  -- Direct table access from service_role remains denied.
  begin
    perform * from azcade_player.profiles;
    raise exception 'service_role direct profiles read allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

-- 8. Role isolation and RLS checks.
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'azcade_player.get_player_profile_by_wallet(text)', 'EXECUTE') then
      raise exception 'browser get_player_profile_by_wallet exposed to %', r;
    end if;
    if has_function_privilege(r, 'azcade_player.upsert_player_profile(text,text)', 'EXECUTE') then
      raise exception 'browser upsert_player_profile exposed to %', r;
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
    perform * from azcade_player.get_player_profile_by_wallet(repeat('1', 32));
    raise exception 'anon get_player_profile_by_wallet succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role authenticated;
do $$ begin
  begin
    perform * from azcade_player.get_player_profile_by_wallet(repeat('1', 32));
    raise exception 'authenticated get_player_profile_by_wallet succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
\echo 'player auth optional SGT assertions passed'
