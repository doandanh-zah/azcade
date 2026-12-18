-- Privy Web Builder Portal identity mapping.
-- Backend-only storage. Privy ES256 JWT verification happens in the API.
-- Mobile players keep MWA + SIWS + SGT and never use this table or function.
begin;

alter table azcade_builder.identities
  add column auth_provider text not null default 'wallet'
    check (auth_provider in ('wallet', 'privy')),
  alter column wallet drop not null,
  add constraint identities_provider_wallet_check check (
    (auth_provider = 'wallet' and wallet is not null)
    or (auth_provider = 'privy' and wallet is null)
  );

create table azcade_builder.privy_identities (
  privy_user_id text primary key
    check (privy_user_id ~ '^did:privy:[a-zA-Z0-9_-]{8,128}$'),
  identity_id uuid not null unique
    references azcade_builder.identities(id),
  created_at timestamptz not null default clock_timestamp()
);

alter table azcade_builder.privy_identities enable row level security;
revoke all on table azcade_builder.privy_identities
  from public, anon, authenticated, service_role;

-- Call only AFTER cryptographic ES256 Privy JWT verification in the API.
-- Serializes first-time provisioning per Privy user ID to avoid duplicate key
-- failures or orphaned identity rows under concurrent first logins.
create function azcade_builder.resolve_privy_identity(
  p_privy_user_id text
) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_identity_id uuid;
begin
  if p_privy_user_id is null
    or p_privy_user_id !~ '^did:privy:[a-zA-Z0-9_-]{8,128}$' then
    raise exception 'Invalid privy_user_id' using errcode = '22023';
  end if;

  select identity_id into v_identity_id
  from azcade_builder.privy_identities
  where privy_user_id = p_privy_user_id;

  if found then
    return v_identity_id;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('azcade_builder.privy_identity:' || p_privy_user_id, 0)
  );

  select identity_id into v_identity_id
  from azcade_builder.privy_identities
  where privy_user_id = p_privy_user_id;

  if found then
    return v_identity_id;
  end if;

  insert into azcade_builder.identities (auth_provider, wallet)
  values ('privy', null)
  returning id into v_identity_id;

  insert into azcade_builder.privy_identities (privy_user_id, identity_id)
  values (p_privy_user_id, v_identity_id);

  return v_identity_id;
end;
$$;

revoke all on function azcade_builder.resolve_privy_identity(text)
  from public, anon, authenticated, service_role;
grant execute on function azcade_builder.resolve_privy_identity(text)
  to service_role;

commit;
