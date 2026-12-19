-- Milestone 1 optional SGT login for Player Auth.
-- Promotes wallet to primary key so non-SGT Seeker wallets can create a profile
-- with sgt_mint = null (seekerVerified = false) and seamlessly upgrade when an
-- SGT is later verified, while preserving strict 1:1 uniqueness for non-null SGT mints.
begin;

alter table azcade_player.profiles
  drop constraint profiles_pkey,
  drop constraint if exists profiles_sgt_mint_check,
  alter column sgt_mint drop not null,
  add constraint profiles_sgt_mint_check
    check (sgt_mint is null or sgt_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  drop constraint if exists profiles_wallet_key,
  add constraint profiles_pkey primary key (wallet);

create unique index profiles_sgt_mint_unique_idx
  on azcade_player.profiles (sgt_mint)
  where sgt_mint is not null;

-- Idempotently create, read, or upgrade a player profile.
-- When p_sgt_mint is non-null: enforces 1:1 (sgt_mint, wallet) binding and upgrades
-- an existing non-SGT wallet row (sgt_mint is null) to bind p_sgt_mint.
-- When p_sgt_mint is null: creates (wallet, null) if missing, or returns the existing
-- row without erasing an already-bound sgt_mint.
create or replace function azcade_player.upsert_player_profile(
  p_sgt_mint text,
  p_wallet text
) returns azcade_player.profiles
language plpgsql volatile security definer set search_path = '' as $$
declare
  existing_by_mint azcade_player.profiles;
  existing_by_wallet azcade_player.profiles;
  result_row azcade_player.profiles;
begin
  if p_wallet is null then
    raise exception 'Invalid player identity' using errcode = '22004';
  end if;

  if p_sgt_mint is not null then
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
      if existing_by_wallet.sgt_mint is null then
        begin
          update azcade_player.profiles
          set sgt_mint = p_sgt_mint,
              updated_at = clock_timestamp()
          where wallet = p_wallet
          returning * into result_row;
          return result_row;
        exception when unique_violation then
          raise exception 'WALLET_BINDING_CONFLICT' using errcode = 'P0001';
        end;
      end if;
      if existing_by_wallet.sgt_mint is distinct from p_sgt_mint then
        raise exception 'WALLET_BINDING_CONFLICT' using errcode = 'P0001';
      end if;
      return existing_by_wallet;
    end if;

    begin
      insert into azcade_player.profiles (wallet, sgt_mint)
      values (p_wallet, p_sgt_mint)
      returning * into result_row;
      return result_row;
    exception when unique_violation then
      select * into result_row
      from azcade_player.profiles
      where wallet = p_wallet
        and sgt_mint = p_sgt_mint;
      if found then
        return result_row;
      end if;

      select * into existing_by_wallet
      from azcade_player.profiles
      where wallet = p_wallet
      for update;

      if found and existing_by_wallet.sgt_mint is null then
        begin
          update azcade_player.profiles
          set sgt_mint = p_sgt_mint,
              updated_at = clock_timestamp()
          where wallet = p_wallet
          returning * into result_row;
          return result_row;
        exception when unique_violation then
          raise exception 'WALLET_BINDING_CONFLICT' using errcode = 'P0001';
        end;
      end if;

      raise exception 'WALLET_BINDING_CONFLICT' using errcode = 'P0001';
    end;
  end if;

  select * into existing_by_wallet
  from azcade_player.profiles
  where wallet = p_wallet
  for update;

  if found then
    return existing_by_wallet;
  end if;

  begin
    insert into azcade_player.profiles (wallet, sgt_mint)
    values (p_wallet, null)
    returning * into result_row;
    return result_row;
  exception when unique_violation then
    select * into result_row
    from azcade_player.profiles
    where wallet = p_wallet;
    if found then
      return result_row;
    end if;
    raise exception 'WALLET_BINDING_CONFLICT' using errcode = 'P0001';
  end;
end;
$$;

create function azcade_player.get_player_profile_by_wallet(
  p_wallet text
) returns setof azcade_player.profiles
language sql stable security definer set search_path = '' as $$
  select *
  from azcade_player.profiles
  where wallet = p_wallet;
$$;

revoke all on function
  azcade_player.upsert_player_profile(text, text),
  azcade_player.get_player_profile_by_wallet(text)
from public, anon, authenticated, service_role;

grant execute on function
  azcade_player.upsert_player_profile(text, text),
  azcade_player.get_player_profile_by_wallet(text)
to service_role;

commit;
