-- Atomically distinguish Admin proof/challenge failure (401) from missing or
-- inactive Admin authorization (403) without disclosing roles before valid proof.
-- Preserves identities-before-challenges lock ordering and legacy callers.
begin;

create type azcade_admin.login_outcome as enum ('ok', 'invalid_proof', 'forbidden');

-- Trusted API must verify exact issued SIWS bytes and Ed25519 signature FIRST.
-- Challenge is checked before returning authorization status and is consumed
-- atomically only when both proof and current active role checks succeed.
create function azcade_admin.consume_and_create_session_with_outcome(
  p_nonce text,
  p_wallet text,
  p_message text,
  p_session_id uuid,
  p_token_hash text
) returns table (
  outcome azcade_admin.login_outcome,
  session_id uuid,
  expires_at timestamptz,
  admin jsonb
) language plpgsql security definer set search_path = '' as $$
declare
  identity_row azcade_admin.identities;
  challenge_row azcade_admin.challenges;
  role_list text[];
  capability_list text[];
  v_issued_at timestamptz;
  v_expires_at timestamptz;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Admin authorization requires READ COMMITTED';
  end if;

  -- Lock identity row first (if present) to serialize with operator role/status
  -- changes and keep a single lock order (identities -> challenges) across the
  -- schema, while deferring authorization evaluation until challenge validation.
  select * into identity_row
  from azcade_admin.identities
  where wallet = p_wallet
  for update;

  select * into challenge_row
  from azcade_admin.challenges
  where nonce = p_nonce
  for update;

  if not found
    or challenge_row.wallet is distinct from p_wallet
    or challenge_row.message is distinct from p_message
    or challenge_row.consumed_at is not null
    or challenge_row.issued_at > clock_timestamp()
    or challenge_row.expires_at <= clock_timestamp()
  then
    return query select
      'invalid_proof'::azcade_admin.login_outcome,
      null::uuid,
      null::timestamptz,
      null::jsonb;
    return;
  end if;

  if identity_row.id is null or not identity_row.active then
    return query select
      'forbidden'::azcade_admin.login_outcome,
      null::uuid,
      null::timestamptz,
      null::jsonb;
    return;
  end if;

  select array_agg(r.role order by r.role)
    into role_list
  from azcade_admin.roles r
  where r.admin_id = identity_row.id;

  if role_list is null then
    return query select
      'forbidden'::azcade_admin.login_outcome,
      null::uuid,
      null::timestamptz,
      null::jsonb;
    return;
  end if;

  select array_agg(distinct c order by c)
    into capability_list
  from (
    select unnest(
      case when r.role = 'Reviewer'
        then array['admin:read', 'artifact:download', 'audit:read', 'review:write']
        else array['admin:read', 'artifact:download', 'audit:read', 'distribution:write', 'publication:write']
      end
    ) as c
    from unnest(role_list) as r(role)
  ) capabilities;

  v_issued_at := statement_timestamp();
  v_expires_at := v_issued_at + interval '1 hour';

  insert into azcade_admin.sessions(
    id, admin_id, token_hash, issuer, audience, issued_at, expires_at
  ) values (
    p_session_id,
    identity_row.id,
    p_token_hash,
    'https://azcade.zahdoan.space/admin',
    'azcade-admin',
    v_issued_at,
    v_expires_at
  );

  update azcade_admin.challenges
  set consumed_at = clock_timestamp()
  where nonce = p_nonce;

  return query select
    'ok'::azcade_admin.login_outcome,
    p_session_id,
    v_expires_at,
    jsonb_build_object(
      'id', identity_row.id,
      'wallet', identity_row.wallet,
      'roles', role_list,
      'capabilities', capability_list
    );
end;
$$;

-- Preserve existing private caller contract (uuid on success, null on denial).
create or replace function azcade_admin.consume_and_create_session(
  p_nonce text,
  p_wallet text,
  p_message text,
  p_session_id uuid,
  p_token_hash text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  res record;
begin
  select outcome, session_id into res
  from azcade_admin.consume_and_create_session_with_outcome(
    p_nonce, p_wallet, p_message, p_session_id, p_token_hash
  );
  if res.outcome = 'ok' then
    return res.session_id;
  end if;
  return null;
end;
$$;

revoke all on type azcade_admin.login_outcome from public, anon, authenticated, service_role;
grant usage on type azcade_admin.login_outcome to service_role;

revoke all on function azcade_admin.consume_and_create_session_with_outcome(text, text, text, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function azcade_admin.consume_and_create_session_with_outcome(text, text, text, uuid, text)
  to service_role;

revoke all on function azcade_admin.consume_and_create_session(text, text, text, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function azcade_admin.consume_and_create_session(text, text, text, uuid, text)
  to service_role;

commit;
