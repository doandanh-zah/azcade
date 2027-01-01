-- Canonical Admin context from the accepted web-origin cutover. Auth stays dormant.
-- Legacy context values are retained only as history, never rewritten into new
-- credentials. Service-role issue/consume/active functions enforce canonical
-- context; its existing denial of direct table writes remains intact.
begin;

alter table azcade_admin.challenges
 drop constraint challenges_domain_check,
 drop constraint challenges_uri_check,
 add constraint challenges_context_check check (
  (domain='azcade.fun' and uri='https://azcade.fun/admin') or
  (domain='azcade.zahdoan.space' and uri='https://azcade.zahdoan.space/admin')
 ),
 alter column domain set default 'azcade.fun',
 alter column uri set default 'https://azcade.fun/admin';
alter table azcade_admin.sessions
 drop constraint sessions_issuer_check,
 add constraint sessions_issuer_check check (
  issuer in ('https://azcade.fun/admin','https://azcade.zahdoan.space/admin')
 ),
 alter column issuer set default 'https://azcade.fun/admin';

create or replace function azcade_admin.issue_challenge(p_nonce text,p_wallet text,p_message text,p_issued_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
 -- Trusted API builds SIWS with this exact timestamp before calling storage.
 -- Bound server clock skew; do not silently replace timestamps inside a message.
 if p_issued_at is null or p_issued_at>clock_timestamp()
 or p_issued_at<clock_timestamp()-interval '5 seconds' then
  raise exception 'Invalid challenge issue time';
 end if;
 insert into azcade_admin.challenges
 (nonce,wallet,domain,uri,chain,message,issued_at,expires_at)
 values(p_nonce,p_wallet,'azcade.fun','https://azcade.fun/admin',
 'solana:devnet',p_message,p_issued_at,p_issued_at+interval '5 minutes');
end; $$;


create or replace function azcade_admin.consume_and_create_session_with_outcome(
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
    or challenge_row.domain is distinct from 'azcade.fun'
    or challenge_row.uri is distinct from 'https://azcade.fun/admin'
    or challenge_row.chain is distinct from 'solana:devnet'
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
    'https://azcade.fun/admin',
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


create or replace function azcade_admin.active_session(p_hash text,p_issuer text,p_audience text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare identity_row azcade_admin.identities; session_row azcade_admin.sessions; role_list text[]; capability_list text[];
begin
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'Admin authorization requires READ COMMITTED';
 end if;
 if p_issuer is distinct from 'https://azcade.fun/admin'
 or p_audience is distinct from 'azcade-admin' then return null; end if;
 select i.* into identity_row from azcade_admin.identities i
 join azcade_admin.sessions s on s.admin_id=i.id where s.token_hash=p_hash for update of i;
 if not found or not identity_row.active then return null; end if;
 select * into session_row from azcade_admin.sessions where token_hash=p_hash;
 if session_row.issuer is distinct from p_issuer
 or session_row.audience is distinct from p_audience
 or session_row.revoked_at is not null or session_row.issued_at>clock_timestamp()
 or session_row.expires_at<=clock_timestamp() then return null; end if;
 select array_agg(role order by role) into role_list from azcade_admin.roles where admin_id=identity_row.id;
 if role_list is null then return null; end if;
 select array_agg(distinct c order by c) into capability_list from (
 select unnest(case when role='Reviewer' then array['admin:read','artifact:download','audit:read','review:write']
 else array['admin:read','artifact:download','audit:read','distribution:write','publication:write'] end) c
 from azcade_admin.roles where admin_id=identity_row.id) capabilities;
 return jsonb_build_object('id',identity_row.id,'wallet',identity_row.wallet,'roles',role_list,
 'capabilities',capability_list,'sessionId',session_row.id,'expiresAt',session_row.expires_at);
end; $$;
-- CREATE OR REPLACE preserves existing owners and execution ACLs. No new grant,
-- role, key, HTTP route, activation flag or identity mutation is introduced.
commit;
