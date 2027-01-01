\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. Normal mode runs after all migrations.
-- Upgrade mode: apply earlier migrations, then psql -v admin_context_upgrade=1
-- -f this file to retain synthetic legacy rows across the forward migration.
begin;
insert into azcade_admin.identities(id,wallet) values
 ('00000000-0000-4000-8000-000000000555',repeat('Z',32)),
 ('00000000-0000-4000-8000-000000000556',repeat('Y',32));
insert into azcade_admin.roles values
 ('00000000-0000-4000-8000-000000000555','Reviewer'),
 ('00000000-0000-4000-8000-000000000555','Publisher');
insert into azcade_admin.challenges values
 (repeat('555e',16),repeat('Z',32),'azcade.zahdoan.space',
 'https://azcade.zahdoan.space/admin','solana:devnet','legacy proof',
 now(),now()+interval '5 minutes',null);
-- Sample timestamps once to keep the original exact-lifetime constraint.
insert into azcade_admin.sessions
 select '00000000-0000-4000-8000-000000000557',
 '00000000-0000-4000-8000-000000000555',repeat('555e',16),
 'https://azcade.zahdoan.space/admin','azcade-admin',t,t+interval '1 hour',null
 from (select statement_timestamp() t) s;
create temporary table context_history as
 select 'identities' name,jsonb_agg(to_jsonb(t) order by id) value from azcade_admin.identities t
 union all select 'roles',jsonb_agg(to_jsonb(t) order by admin_id,role) from azcade_admin.roles t
 union all select 'audit',jsonb_agg(to_jsonb(t) order by id) from azcade_admin.operator_audit t
 union all select 'challenges',jsonb_agg(to_jsonb(t) order by nonce) from azcade_admin.challenges t
 union all select 'sessions',jsonb_agg(to_jsonb(t) order by id) from azcade_admin.sessions t;
\if :{?admin_context_upgrade}
commit;
\ir ../migrations/20270101050000_admin_canonical_context.sql
begin;
\endif
do $$ declare actual jsonb; r record; begin
 for r in select * from context_history loop
  case r.name
   when 'identities' then select jsonb_agg(to_jsonb(t) order by id) into actual from azcade_admin.identities t;
   when 'roles' then select jsonb_agg(to_jsonb(t) order by admin_id,role) into actual from azcade_admin.roles t;
   when 'audit' then select jsonb_agg(to_jsonb(t) order by id) into actual from azcade_admin.operator_audit t;
   when 'challenges' then select jsonb_agg(to_jsonb(t) order by nonce) into actual from azcade_admin.challenges t;
   when 'sessions' then select jsonb_agg(to_jsonb(t) order by id) into actual from azcade_admin.sessions t;
  end case;
  if actual is distinct from r.value then raise exception 'migration rewrote % history',r.name; end if;
 end loop;
 -- Only an exact legacy pair or exact canonical pair can remain in storage.
 begin
  insert into azcade_admin.challenges values
   (repeat('b',64),repeat('Z',32),'azcade.fun',
   'https://azcade.zahdoan.space/admin','solana:devnet','mixed context',
   now(),now()+interval '5 minutes',null);
  raise exception 'mixed context accepted';
 exception when check_violation then null; end;
end $$;

set local role service_role;
do $$ declare r record; begin
 if azcade_admin.active_session(repeat('555e',16),'https://azcade.fun/admin','azcade-admin') is not null
 or azcade_admin.active_session(repeat('555e',16),'https://azcade.zahdoan.space/admin','azcade-admin') is not null
 then raise exception 'legacy session resurrected'; end if;
 select * into r from azcade_admin.consume_and_create_session_with_outcome(
  repeat('555e',16),repeat('Z',32),'legacy proof',gen_random_uuid(),repeat('b',64));
 if r.outcome is distinct from 'invalid_proof' or r.session_id is not null or r.admin is not null
 then raise exception 'legacy challenge accepted or disclosed roles'; end if;
end $$;
select azcade_admin.issue_challenge(repeat('b',64),repeat('Z',32),'canonical proof',clock_timestamp());
select azcade_admin.issue_challenge(repeat('c',64),repeat('Y',32),'roleless proof',clock_timestamp());
select azcade_admin.issue_challenge(repeat('d',64),repeat('Z',32),'expired proof',clock_timestamp());
select azcade_admin.issue_challenge(repeat('e',64),repeat('Z',32),'rollback proof',clock_timestamp());
reset role;
do $$ begin
 if exists(select 1 from azcade_admin.challenges where nonce<>repeat('555e',16)
  and (domain<>'azcade.fun' or uri<>'https://azcade.fun/admin' or chain<>'solana:devnet'))
 then raise exception 'issue function wrote legacy context'; end if;
 if (select consumed_at from azcade_admin.challenges where nonce=repeat('555e',16)) is not null
 then raise exception 'legacy refusal consumed challenge'; end if;
end $$;
update azcade_admin.challenges set issued_at=now()-interval '10 minutes',
 expires_at=now()-interval '5 minutes' where nonce=repeat('d',64);
set local role service_role;
do $$ declare r record; begin
 select * into r from azcade_admin.consume_and_create_session_with_outcome(
  repeat('c',64),repeat('Y',32),'wrong proof',gen_random_uuid(),repeat('b',64));
 if r.outcome is distinct from 'invalid_proof' then raise exception 'proof-before-role lost'; end if;
 select * into r from azcade_admin.consume_and_create_session_with_outcome(
  repeat('c',64),repeat('Y',32),'roleless proof',gen_random_uuid(),repeat('b',64));
 if r.outcome is distinct from 'forbidden' then raise exception 'roleless identity accepted'; end if;
 select * into r from azcade_admin.consume_and_create_session_with_outcome(
  repeat('d',64),repeat('Z',32),'expired proof',gen_random_uuid(),repeat('b',64));
 if r.outcome is distinct from 'invalid_proof' then raise exception 'expired challenge accepted'; end if;
 begin
  perform * from azcade_admin.consume_and_create_session_with_outcome(
   repeat('e',64),repeat('Z',32),'rollback proof',gen_random_uuid(),'invalid hash');
  raise exception 'bad hash accepted';
 exception when check_violation then null; end;
 select * into r from azcade_admin.consume_and_create_session_with_outcome(
  repeat('b',64),repeat('Z',32),'canonical proof',
  '00000000-0000-4000-8000-000000000558',repeat('b',64));
 if r.outcome is distinct from 'ok' or r.session_id is distinct from '00000000-0000-4000-8000-000000000558'
 or r.admin->'roles' is distinct from '["Publisher","Reviewer"]'::jsonb
 or r.admin->'capabilities' is distinct from
 '["admin:read","artifact:download","audit:read","distribution:write","publication:write","review:write"]'::jsonb
 then raise exception 'canonical consume failed'; end if;
 select * into r from azcade_admin.consume_and_create_session_with_outcome(
  repeat('b',64),repeat('Z',32),'canonical proof',gen_random_uuid(),repeat('c',64));
 if r.outcome is distinct from 'invalid_proof' then raise exception 'replay accepted'; end if;
 if azcade_admin.active_session(repeat('b',64),'https://azcade.fun/admin','azcade-admin')->>'sessionId'
 is distinct from '00000000-0000-4000-8000-000000000558' then raise exception 'canonical session denied'; end if;
 if azcade_admin.active_session(repeat('b',64),'https://azcade.zahdoan.space/admin','azcade-admin') is not null
 or azcade_admin.active_session(repeat('b',64),'https://azcade.fun/admin','azcade-builder') is not null
 then raise exception 'caller context mismatch accepted'; end if;
end $$;
reset role;
do $$ begin
 if (select consumed_at from azcade_admin.challenges where nonce=repeat('e',64)) is not null
 then raise exception 'failed insert consumed nonce'; end if;
 if exists(select 1 from azcade_admin.sessions where token_hash=repeat('b',64)
  and (issuer<>'https://azcade.fun/admin' or audience<>'azcade-admin'))
 then raise exception 'canonical session wrong context'; end if;
end $$;
-- Historical rows cannot gain access under a canonical caller, even with a live identity.
update azcade_admin.sessions set issuer='https://azcade.zahdoan.space/admin' where token_hash=repeat('b',64);
do $$ begin
 if azcade_admin.active_session(repeat('b',64),'https://azcade.fun/admin','azcade-admin') is not null
 then raise exception 'stored issuer mismatch accepted'; end if;
end $$;
update azcade_admin.sessions set issuer='https://azcade.fun/admin' where token_hash=repeat('b',64);
delete from azcade_admin.roles where admin_id='00000000-0000-4000-8000-000000000555';
do $$ begin
 if azcade_admin.active_session(repeat('b',64),'https://azcade.fun/admin','azcade-admin') is not null
 then raise exception 'revoked roles accepted'; end if;
end $$;
insert into azcade_admin.roles values('00000000-0000-4000-8000-000000000555','Reviewer');
update azcade_admin.identities set active=false where id='00000000-0000-4000-8000-000000000555';
do $$ begin
 if azcade_admin.active_session(repeat('b',64),'https://azcade.fun/admin','azcade-admin') is not null
 then raise exception 'inactive identity accepted'; end if;
end $$;
update azcade_admin.identities set active=true where id='00000000-0000-4000-8000-000000000555';
set local role service_role;
do $$ begin
 if not azcade_admin.revoke_session(repeat('b',64)) or not azcade_admin.revoke_session(repeat('b',64))
 then raise exception 'logout lost idempotence'; end if;
 if azcade_admin.active_session(repeat('b',64),'https://azcade.fun/admin','azcade-admin') is not null
 then raise exception 'revoked session accepted'; end if;
 begin perform * from azcade_admin.challenges; raise exception 'runtime direct read';
 exception when insufficient_privilege then null; end;
 begin update azcade_admin.sessions set revoked_at=null; raise exception 'runtime direct write';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ declare r text; begin
 foreach r in array array['anon','authenticated'] loop
  if has_schema_privilege(r,'azcade_admin','USAGE')
  or has_function_privilege(r,'azcade_admin.issue_challenge(text,text,text,timestamptz)','EXECUTE')
  or has_function_privilege(r,'azcade_admin.consume_and_create_session_with_outcome(text,text,text,uuid,text)','EXECUTE')
  or has_function_privilege(r,'azcade_admin.active_session(text,text,text)','EXECUTE')
  then raise exception 'browser privilege expanded'; end if;
 end loop;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='azcade_admin' and c.relkind='r' and not c.relrowsecurity)
 then raise exception 'RLS lost'; end if;
 if (select count(*) from azcade_admin.sessions)<>2 then raise exception 'unexpected session count'; end if;
end $$;
rollback;

begin isolation level repeatable read;
set local role service_role;
do $$ begin
 begin perform * from azcade_admin.consume_and_create_session_with_outcome(
  repeat('b',64),repeat('Z',32),'canonical proof',gen_random_uuid(),repeat('f',64));
  raise exception 'wrong isolation accepted';
 exception when raise_exception then
  if sqlerrm<>'Admin authorization requires READ COMMITTED' then raise; end if;
 end;
 begin perform azcade_admin.active_session(repeat('555e',16),'https://azcade.fun/admin','azcade-admin');
  raise exception 'wrong active isolation accepted';
 exception when raise_exception then
  if sqlerrm<>'Admin authorization requires READ COMMITTED' then raise; end if;
 end;
end $$;
rollback;
\echo 'admin canonical context and retained history assertions passed'
