-- Dedicated Admin storage, inactive until a reviewed signature-verifying adapter exists.
-- No builder/player identity, token, role or key is imported. Only the database
-- owner provisions identities/roles. service_role receives function execution only.
begin;
create schema azcade_admin;
revoke all on schema azcade_admin from public, anon, authenticated, service_role;
grant usage on schema azcade_admin to service_role;
create table azcade_admin.identities (
 id uuid primary key default gen_random_uuid(),
 wallet text not null unique check(wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
 active boolean not null default true
);
create table azcade_admin.roles (
 admin_id uuid not null references azcade_admin.identities(id),
 role text not null check(role in ('Reviewer','Publisher')),
 primary key(admin_id,role)
);
create table azcade_admin.operator_audit (
 id bigint generated always as identity primary key,
 admin_id uuid not null references azcade_admin.identities(id),
 action text not null,
 operator_name text not null,
 created_at timestamptz not null default clock_timestamp()
);
create table azcade_admin.challenges (
 nonce text primary key check(nonce ~ '^[0-9a-f]{64}$'),
 wallet text not null check(wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
 domain text not null check(domain='azcade.zahdoan.space'),
 uri text not null check(uri='https://azcade.zahdoan.space/admin'),
 chain text not null check(chain='solana:devnet'),
 message text not null check(octet_length(message) between 1 and 2048),
 issued_at timestamptz not null,
 expires_at timestamptz not null check(expires_at=issued_at+interval '5 minutes'),
 consumed_at timestamptz
);
create table azcade_admin.sessions (
 id uuid primary key,
 admin_id uuid not null references azcade_admin.identities(id),
 token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
 issuer text not null check(issuer='https://azcade.zahdoan.space/admin'),
 audience text not null check(audience='azcade-admin'),
 issued_at timestamptz not null,
 expires_at timestamptz not null check(expires_at=issued_at+interval '1 hour'),
 revoked_at timestamptz
);
create index on azcade_admin.sessions(admin_id);

-- Serialize operator changes with runtime authorization checks on the identity row.
create function azcade_admin.audit_operator_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare subject uuid; event text;
begin
 if tg_table_name='identities' then
  subject:=new.id;
  event:=case when tg_op='INSERT' then 'identityProvision' else 'identityChange' end;
 else
  subject:=case when tg_op='DELETE' then old.admin_id else new.admin_id end;
  if tg_op='UPDATE' then raise exception 'Role records must be granted or revoked'; end if;
  perform 1 from azcade_admin.identities where id=subject for update;
  event:=case when tg_op='DELETE' then 'roleRevoke:'||old.role else 'roleProvision:'||new.role end;
 end if;
 insert into azcade_admin.operator_audit(admin_id,action,operator_name)
 values(subject,event,session_user);
 if tg_op='DELETE' then return old; end if;
 return new;
end; $$;
create trigger identity_audit after insert or update on azcade_admin.identities
 for each row execute function azcade_admin.audit_operator_change();
create trigger role_audit before insert or update or delete on azcade_admin.roles
 for each row execute function azcade_admin.audit_operator_change();
create function azcade_admin.immutable_audit() returns trigger
language plpgsql set search_path='' as $$ begin raise exception 'Audit is append only'; end; $$;
create trigger immutable_audit before update or delete or truncate on azcade_admin.operator_audit
 for each statement execute function azcade_admin.immutable_audit();

create function azcade_admin.issue_challenge(p_nonce text,p_wallet text,p_message text,p_issued_at timestamptz)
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
 values(p_nonce,p_wallet,'azcade.zahdoan.space','https://azcade.zahdoan.space/admin',
 'solana:devnet',p_message,p_issued_at,p_issued_at+interval '5 minutes');
end; $$;

-- Trusted API must verify exact issued SIWS bytes and Ed25519 proof FIRST.
-- The DB stores no signature or key. Failure rolls back both consumption/session.
create function azcade_admin.consume_and_create_session(
 p_nonce text,p_wallet text,p_message text,p_session_id uuid,p_token_hash text
) returns uuid language plpgsql security definer set search_path='' as $$
declare subject uuid; challenge azcade_admin.challenges;
begin
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'Admin authorization requires READ COMMITTED';
 end if;
 select id into subject from azcade_admin.identities where wallet=p_wallet and active for update;
 if subject is null or not exists(select from azcade_admin.roles where admin_id=subject) then return null; end if;
 select * into challenge from azcade_admin.challenges where nonce=p_nonce for update;
 if not found or challenge.wallet is distinct from p_wallet or challenge.message is distinct from p_message
  or challenge.consumed_at is not null or challenge.issued_at>clock_timestamp()
  or challenge.expires_at<=clock_timestamp() then return null; end if;
 insert into azcade_admin.sessions(id,admin_id,token_hash,issuer,audience,issued_at,expires_at)
 values(p_session_id,subject,p_token_hash,'https://azcade.zahdoan.space/admin','azcade-admin',
 statement_timestamp(),statement_timestamp()+interval '1 hour');
 update azcade_admin.challenges set consumed_at=clock_timestamp() where nonce=p_nonce;
 return p_session_id;
end; $$;

-- Cryptographic JWT verification remains mandatory in the future trusted API.
-- Lock is held until transaction end; callers can authorize a mutation in that
-- same READ COMMITTED transaction, serialized against operator role changes.
create function azcade_admin.active_session(p_hash text,p_issuer text,p_audience text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare identity_row azcade_admin.identities; session_row azcade_admin.sessions; role_list text[]; capability_list text[];
begin
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'Admin authorization requires READ COMMITTED';
 end if;
 if p_issuer is distinct from 'https://azcade.zahdoan.space/admin'
 or p_audience is distinct from 'azcade-admin' then return null; end if;
 select i.* into identity_row from azcade_admin.identities i
 join azcade_admin.sessions s on s.admin_id=i.id where s.token_hash=p_hash for update of i;
 if not found or not identity_row.active then return null; end if;
 select * into session_row from azcade_admin.sessions where token_hash=p_hash;
 if session_row.revoked_at is not null or session_row.issued_at>clock_timestamp()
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
create function azcade_admin.revoke_session(p_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
declare subject uuid;
begin
 select i.id into subject from azcade_admin.identities i join azcade_admin.sessions s
 on s.admin_id=i.id where s.token_hash=p_hash for update of i;
 if subject is null then return false; end if;
 update azcade_admin.sessions set revoked_at=coalesce(revoked_at,clock_timestamp())
 where token_hash=p_hash and issued_at<=clock_timestamp() and expires_at>clock_timestamp();
 return found;
end; $$;

alter table azcade_admin.identities enable row level security;
alter table azcade_admin.roles enable row level security;
alter table azcade_admin.operator_audit enable row level security;
alter table azcade_admin.challenges enable row level security;
alter table azcade_admin.sessions enable row level security;
revoke all on all tables in schema azcade_admin from public,anon,authenticated,service_role;
revoke all on all sequences in schema azcade_admin from public,anon,authenticated,service_role;
revoke all on all functions in schema azcade_admin from public,anon,authenticated,service_role;
grant execute on function azcade_admin.issue_challenge(text,text,text,timestamptz),
 azcade_admin.consume_and_create_session(text,text,text,uuid,text),
 azcade_admin.active_session(text,text,text),azcade_admin.revoke_session(text) to service_role;
commit;
