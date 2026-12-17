\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. No real wallet or associated signing key.
-- After loading with -v admin_race=1, run synthetic_admin_login() from two
-- connections: exactly one nonnull UUID and one null; one session/consumption.
begin;
insert into azcade_admin.identities(id,wallet) values
 ('00000000-0000-4000-8000-000000000291',repeat('1',32)),
 ('00000000-0000-4000-8000-000000000292',repeat('2',32));
insert into azcade_admin.roles values('00000000-0000-4000-8000-000000000291','Reviewer');
-- Even a legacy builder record with an admin-shaped audience is unrelated.
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-4000-8000-000000000291',repeat('1',32));
insert into azcade_builder.sessions values
 (gen_random_uuid(),'00000000-0000-4000-8000-000000000291',repeat('d',64),
 'https://azcade.zahdoan.space/admin','azcade-admin',now(),now()+interval '1 hour',null);
set local role service_role;
select azcade_admin.issue_challenge(repeat('a',64),repeat('1',32),'synthetic admin proof',clock_timestamp());
select azcade_admin.issue_challenge(repeat('b',64),repeat('2',32),'synthetic unprovisioned',clock_timestamp());
do $$ begin
 begin
  perform azcade_admin.issue_challenge(repeat('a',64),repeat('1',32),'replacement proof',clock_timestamp());
  raise exception 'nonce overwrite';
 exception when unique_violation then null; end;
 if azcade_admin.consume_and_create_session(repeat('a',64),repeat('1',32),null,gen_random_uuid(),repeat('a',64)) is not null then raise exception 'null proof'; end if;
 if azcade_admin.consume_and_create_session(repeat('a',64),repeat('1',32),'wrong',gen_random_uuid(),repeat('a',64)) is not null then raise exception 'bad proof'; end if;
 if azcade_admin.consume_and_create_session(repeat('b',64),repeat('2',32),'synthetic unprovisioned',gen_random_uuid(),repeat('b',64)) is not null then raise exception 'no role accepted'; end if;
 begin
  perform azcade_admin.consume_and_create_session(repeat('a',64),repeat('1',32),'synthetic admin proof',gen_random_uuid(),'bad');
  raise exception 'invalid token hash accepted';
 exception when check_violation then null; end;
 if azcade_admin.consume_and_create_session(repeat('a',64),repeat('1',32),'synthetic admin proof','00000000-0000-4000-8000-000000000293',repeat('a',64)) is null then raise exception 'valid login failed or failed insert consumed challenge'; end if;
 if azcade_admin.consume_and_create_session(repeat('a',64),repeat('1',32),'synthetic admin proof',gen_random_uuid(),repeat('c',64)) is not null then raise exception 'replay'; end if;
 if azcade_admin.active_session(repeat('a',64),'https://azcade.zahdoan.space/admin','azcade-admin')->'roles' <> '["Reviewer"]'::jsonb then raise exception 'wrong roles'; end if;
 if azcade_admin.active_session(repeat('a',64),'https://azcade.zahdoan.space/admin','azcade-admin')->'capabilities' ? 'publication:write' then raise exception 'publisher escalation'; end if;
 if azcade_admin.active_session(repeat('a',64),'https://azcade.zahdoan.space/','azcade-admin') is not null then raise exception 'builder issuer'; end if;
 if azcade_admin.active_session(repeat('a',64),'https://azcade.zahdoan.space/admin','azcade-builder') is not null then raise exception 'builder audience'; end if;
 if azcade_admin.active_session(repeat('d',64),'https://azcade.zahdoan.space/admin','azcade-admin') is not null then raise exception 'unknown token'; end if;
end $$;
reset role;
delete from azcade_admin.roles where admin_id='00000000-0000-4000-8000-000000000291';
do $$ begin
 if azcade_admin.active_session(repeat('a',64),'https://azcade.zahdoan.space/admin','azcade-admin') is not null then raise exception 'revoked role accepted'; end if;
end $$;
insert into azcade_admin.roles values('00000000-0000-4000-8000-000000000291','Publisher');
do $$ begin
 if not (azcade_admin.active_session(repeat('a',64),'https://azcade.zahdoan.space/admin','azcade-admin')->'capabilities' ? 'publication:write') then raise exception 'current publisher denied'; end if;
end $$;
update azcade_admin.identities set active=false where id='00000000-0000-4000-8000-000000000291';
do $$ begin
 if azcade_admin.active_session(repeat('a',64),'https://azcade.zahdoan.space/admin','azcade-admin') is not null then raise exception 'inactive accepted'; end if;
end $$;
update azcade_admin.identities set active=true where id='00000000-0000-4000-8000-000000000291';
set local role service_role;
do $$ begin
 if not azcade_admin.revoke_session(repeat('a',64)) or not azcade_admin.revoke_session(repeat('a',64)) then raise exception 'logout not idempotent'; end if;
 if azcade_admin.active_session(repeat('a',64),'https://azcade.zahdoan.space/admin','azcade-admin') is not null then raise exception 'revoked session accepted'; end if;
end $$;
reset role;
insert into azcade_admin.sessions values(gen_random_uuid(),'00000000-0000-4000-8000-000000000291',repeat('e',64),'https://azcade.zahdoan.space/admin','azcade-admin',now()-interval '2 hours',now()-interval '1 hour',null);
update azcade_admin.challenges set issued_at=now()-interval '10 minutes',expires_at=now()-interval '5 minutes' where nonce=repeat('b',64);
insert into azcade_admin.roles values('00000000-0000-4000-8000-000000000292','Reviewer');
set local role service_role;
do $$ begin
 if azcade_admin.active_session(repeat('e',64),'https://azcade.zahdoan.space/admin','azcade-admin') is not null then raise exception 'expired accepted'; end if;
 if azcade_admin.consume_and_create_session(repeat('b',64),repeat('2',32),'synthetic unprovisioned',gen_random_uuid(),repeat('f',64)) is not null then raise exception 'expired challenge'; end if;
 begin insert into azcade_admin.roles values('00000000-0000-4000-8000-000000000291','Reviewer'); raise exception 'runtime self provision'; exception when insufficient_privilege then null; end;
 begin update azcade_admin.sessions set revoked_at=null; raise exception 'runtime unrevoked'; exception when insufficient_privilege then null; end;
 begin update azcade_admin.operator_audit set action='erased'; raise exception 'runtime audit edit'; exception when insufficient_privilege then null; end;
 begin perform * from azcade_admin.challenges; raise exception 'runtime table read'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ declare r text; begin
 foreach r in array array['anon','authenticated'] loop
  if has_schema_privilege(r,'azcade_admin','USAGE') then raise exception 'browser schema'; end if;
  if has_function_privilege(r,'azcade_admin.active_session(text,text,text)','EXECUTE') then raise exception 'browser function'; end if;
 end loop;
 if exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='azcade_admin' and c.relkind='r' and not c.relrowsecurity) then raise exception 'missing RLS'; end if;
 if (select count(*) from azcade_admin.operator_audit)<6 then raise exception 'missing operator audit'; end if;
 begin delete from azcade_admin.operator_audit; raise exception 'audit deletion'; exception when raise_exception then if sqlerrm='audit deletion' then raise; end if; end;
end $$;
rollback;
\echo 'admin identity assertions passed'
\if :{?admin_race}
insert into azcade_admin.identities(id,wallet) values('00000000-0000-4000-8000-000000000291',repeat('1',32));
insert into azcade_admin.roles values('00000000-0000-4000-8000-000000000291','Reviewer');
select azcade_admin.issue_challenge(repeat('c',64),repeat('1',32),'synthetic race',clock_timestamp());
create function public.synthetic_admin_login() returns uuid language sql security invoker as $$
 select azcade_admin.consume_and_create_session(repeat('c',64),repeat('1',32),'synthetic race',gen_random_uuid(),repeat('c',64));
$$;
grant execute on function public.synthetic_admin_login() to service_role;
\endif
