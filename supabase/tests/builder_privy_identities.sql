\set ON_ERROR_STOP on
-- Disposable database only. All fixtures are synthetic.
begin;

-- 1. Existing wallet-based builder identities continue to work and reject null wallet.
set local role service_role;
insert into azcade_builder.identities (id, wallet) values
  ('00000000-0000-4000-8000-000000000326', repeat('1', 32));

do $$
declare
  v_id_a uuid;
  v_id_b uuid;
  v_id_other uuid;
begin
  -- Wallet provider with null wallet is rejected.
  begin
    insert into azcade_builder.identities (wallet) values (null);
    raise exception 'null wallet allowed for wallet provider';
  exception when check_violation then null;
  end;

  -- Privy provider with non-null wallet is rejected.
  begin
    insert into azcade_builder.identities (auth_provider, wallet)
    values ('privy', repeat('2', 32));
    raise exception 'non-null wallet allowed for privy provider';
  exception when check_violation then null;
  end;

  -- Invalid privy_user_id formats are rejected.
  begin
    perform azcade_builder.resolve_privy_identity(null);
    raise exception 'null privy_user_id accepted';
  exception when invalid_parameter_value then null;
  end;

  begin
    perform azcade_builder.resolve_privy_identity('did:privy:short');
    raise exception 'short privy_user_id accepted';
  exception when invalid_parameter_value then null;
  end;

  begin
    perform azcade_builder.resolve_privy_identity('not-a-did:12345678');
    raise exception 'non-privy did accepted';
  exception when invalid_parameter_value then null;
  end;

  begin
    perform azcade_builder.resolve_privy_identity('did:privy:bad$chars123');
    raise exception 'invalid char privy_user_id accepted';
  exception when invalid_parameter_value then null;
  end;

  -- Direct table access to privy_identities is denied even to service_role.
  begin
    perform * from azcade_builder.privy_identities;
    raise exception 'service_role direct read of privy_identities succeeded';
  exception when insufficient_privilege then null;
  end;

  -- Idempotent provisioning returns the exact same identity_id.
  v_id_a := azcade_builder.resolve_privy_identity('did:privy:syntheticBuilder001');
  v_id_b := azcade_builder.resolve_privy_identity('did:privy:syntheticBuilder001');
  if v_id_a is null or v_id_a <> v_id_b then
    raise exception 'resolve_privy_identity not idempotent';
  end if;

  -- Distinct Privy users receive distinct identity_ids.
  v_id_other := azcade_builder.resolve_privy_identity('did:privy:syntheticBuilder002');
  if v_id_other is null or v_id_other = v_id_a then
    raise exception 'distinct privy users collided';
  end if;

  -- Provisioned identity exists in azcade_builder.identities with auth_provider = privy and null wallet.
  if not exists (
    select 1 from azcade_builder.identities
    where id = v_id_a and auth_provider = 'privy' and wallet is null
  ) then
    raise exception 'provisioned privy identity row invalid';
  end if;

  -- Multiple privy identities with null wallets coexist cleanly.
  if (select count(*) from azcade_builder.identities where auth_provider = 'privy') <> 2 then
    raise exception 'expected two privy identities';
  end if;

  -- Default capabilities remain empty for Privy builders.
  if exists (select 1 from azcade_builder.capabilities where builder_id = v_id_a) then
    raise exception 'unexpected default capability for privy builder';
  end if;
end $$;

reset role;

-- 2. Verify RLS, security definer search_path, and role isolation.
do $$
declare
  r text;
begin
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'azcade_builder'
      and c.relname = 'privy_identities'
      and c.relrowsecurity
  ) then
    raise exception 'privy_identities missing RLS';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'azcade_builder'
      and p.proname = 'resolve_privy_identity'
      and p.prosecdef
      and ('search_path=""' = any(p.proconfig) or 'search_path=' = any(p.proconfig))
  ) then
    raise exception 'resolve_privy_identity missing security definer or empty search_path';
  end if;

  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(r, 'azcade_builder.privy_identities', 'SELECT,INSERT,UPDATE,DELETE') then
      raise exception 'privy_identities table exposed to %', r;
    end if;
  end loop;

  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'azcade_builder.resolve_privy_identity(text)', 'EXECUTE') then
      raise exception 'resolve_privy_identity exposed to %', r;
    end if;
  end loop;

  if not has_function_privilege('service_role', 'azcade_builder.resolve_privy_identity(text)', 'EXECUTE') then
    raise exception 'resolve_privy_identity missing service_role execute grant';
  end if;
end $$;

set local role anon;
do $$ begin
  begin
    perform azcade_builder.resolve_privy_identity('did:privy:syntheticBuilder003');
    raise exception 'anon execute succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role authenticated;
do $$ begin
  begin
    perform azcade_builder.resolve_privy_identity('did:privy:syntheticBuilder003');
    raise exception 'authenticated execute succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
\echo 'builder privy identities assertions passed'
