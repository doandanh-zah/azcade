-- Synthetic hashes only, no raw credentials or provider evidence.
begin;
create function pg_temp.assert_true(ok boolean) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed'; end if; end; $$;
create function pg_temp.expect_failure(command text, expected text) returns void language plpgsql as $$
begin
 begin execute command;
 exception when others then if sqlstate=expected then return; end if; raise; end;
 raise exception 'Expected SQLSTATE %',expected;
end; $$;
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-0000-0000-000000000166',repeat('1',32));
insert into azcade_builder.games(id,owner_id,slug) values
 ('10000000-0000-0000-0000-000000000166','00000000-0000-0000-0000-000000000166','synthetic-worker');
insert into azcade_builder.revisions(id,game_id,metadata) values
 ('20000000-0000-0000-0000-000000000166','10000000-0000-0000-0000-000000000166','{"name":"Synthetic"}');
insert into azcade_builder.artifact_uploads(id,owner_id,game_id,revision_id,cap_bytes,declared_bytes,
 declared_sha256,staging_key,final_key,expires_at,staging_charge,copy_charge)
select id,'00000000-0000-0000-0000-000000000166','10000000-0000-0000-0000-000000000166',
 '20000000-0000-0000-0000-000000000166',1,1,repeat('a',64),'staging/'||id,'final/'||id,
 clock_timestamp()+interval '2 hours',1,1 from
 (values ('30000000-0000-0000-0000-000000000166'::uuid),('30000000-0000-0000-0000-000000000167'::uuid)) v(id);
insert into azcade_builder.artifacts(id,upload_id,game_id,revision_id)
select id,upload_id,'10000000-0000-0000-0000-000000000166','20000000-0000-0000-0000-000000000166'
from (values ('40000000-0000-0000-0000-000000000166'::uuid,'30000000-0000-0000-0000-000000000166'::uuid),
 ('40000000-0000-0000-0000-000000000167'::uuid,'30000000-0000-0000-0000-000000000167'::uuid)) v(id,upload_id);
insert into azcade_builder.artifact_jobs(id,artifact_id) select id,id from azcade_builder.artifacts;
insert into azcade_builder.artifact_workers(id,credential_hash,scopes,created_at,expires_at) values
 ('50000000-0000-0000-0000-000000000166',repeat('a',64),array['validate'],clock_timestamp(),clock_timestamp()+interval '23 hours'),
 ('50000000-0000-0000-0000-000000000167',repeat('b',64),array['probe'],clock_timestamp(),clock_timestamp()+interval '23 hours');
create function pg_temp.claim() returns setof azcade_builder.artifact_leases language sql as $$
 select * from azcade_builder.lease_artifact('50000000-0000-0000-0000-000000000166',repeat('a',64)); $$;
create function pg_temp.report(body jsonb) returns jsonb language sql as $$
 select azcade_builder.report_artifact('50000000-0000-0000-0000-000000000166',repeat('a',64),
 (select id from azcade_builder.artifact_leases order by generation desc limit 1),
 (select generation from azcade_builder.artifact_leases order by generation desc limit 1),body); $$;
-- Controlled definer writes replace broad service ledger DML privileges.
do $$ declare f regprocedure; t text; r text; definition pg_proc; begin
 foreach f in array array['azcade_builder.lease_artifact(uuid,text)'::regprocedure,
  'azcade_builder.report_artifact(uuid,text,uuid,bigint,jsonb)'::regprocedure] loop
  select * into strict definition from pg_proc where oid=f;
  if not definition.prosecdef or definition.proconfig is distinct from array['search_path=""']::text[]
   or pg_get_userbyid(definition.proowner)<>current_user
   or definition.prosrc ~* '\mexecute\M' then raise exception 'Unsafe definer'; end if;
  if exists(select 1 from aclexplode(coalesce(definition.proacl,acldefault('f',definition.proowner)))
   where grantee=0 and privilege_type='EXECUTE') then raise exception 'Public execute'; end if;
  foreach r in array array['anon','authenticated'] loop
   if has_function_privilege(r,f,'EXECUTE') then raise exception 'Browser execute'; end if;
  end loop;
  if not has_function_privilege('service_role',f,'EXECUTE') then raise exception 'Missing service execute'; end if;
 end loop;
 foreach t in array array['artifact_workers','artifact_leases','artifact_reports'] loop
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_table_privilege(r,'azcade_builder.'||t,'INSERT,UPDATE,DELETE') then raise exception 'Direct worker ledger DML'; end if;
  end loop;
 end loop;
end $$;
\if :{?worker_race}
commit;
\else
-- Expired historical lease is immutable; reassign by appending generation 2.
insert into azcade_builder.artifact_leases(job_id,artifact_id,worker_id,credential_hash,generation,created_at,expires_at)
values ('40000000-0000-0000-0000-000000000166','40000000-0000-0000-0000-000000000166',
 '50000000-0000-0000-0000-000000000166',repeat('a',64),1,now()-interval '10 minutes',now()-interval '5 minutes');
set local role service_role;
select pg_temp.expect_failure($q$select azcade_builder.report_artifact('50000000-0000-0000-0000-000000000166',repeat('a',64),
 (select id from azcade_builder.artifact_leases),1,'{"outcome":"failed","code":"apk"}')$q$,'P0001');
select pg_temp.expect_failure($q$select azcade_builder.lease_artifact('50000000-0000-0000-0000-000000000167',repeat('b',64))$q$,'28000');
select pg_temp.assert_true((select count(*)=1 from pg_temp.claim()));
select pg_temp.assert_true((select count(*)=0 from pg_temp.claim())); -- worker busy, second job exists
select pg_temp.expect_failure($q$select pg_temp.report('{"outcome":"passed"}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.report('{"outcome":"failed","code":"apk","url":"private"}')$q$,'23514');
select pg_temp.expect_failure($q$select azcade_builder.report_artifact('50000000-0000-0000-0000-000000000166',repeat('a',64),
 (select id from azcade_builder.artifact_leases where generation=2),null,'{"outcome":"failed","code":"apk"}')$q$,'P0001');
select pg_temp.report('{"outcome":"retryable","code":"toolchain"}');
select pg_temp.report('{"code":"toolchain","outcome":"retryable"}');
select pg_temp.expect_failure($q$select pg_temp.report('{"outcome":"failed","code":"apk"}')$q$,'P0001');
select pg_temp.assert_true((select count(*)=1 from pg_temp.claim()));
select pg_temp.assert_true((select max(generation)=3 from azcade_builder.artifact_leases));
select pg_temp.expect_failure($q$select azcade_builder.report_artifact('50000000-0000-0000-0000-000000000166',repeat('a',64),
 (select id from azcade_builder.artifact_leases where generation=2),2,'{"outcome":"failed","code":"apk"}')$q$,'P0001');
select pg_temp.report('{"outcome":"passed","byteLength":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","packageName":"example.synthetic","versionName":"1","versionCode":1,"signingCertificateSha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}');
select pg_temp.expect_failure('update azcade_builder.artifact_jobs set status=''completed''','42501');
select pg_temp.expect_failure('insert into azcade_builder.artifact_reports values(gen_random_uuid(),repeat(''a'',64),''{}'',now())','42501');
reset role;
update azcade_builder.artifact_workers set credential_hash=repeat('c',64)
 where id='50000000-0000-0000-0000-000000000166';
set local role service_role;
select pg_temp.expect_failure('select * from pg_temp.claim()','28000');
reset role;
update azcade_builder.artifact_workers set credential_hash=repeat('a',64)
 where id='50000000-0000-0000-0000-000000000166';
update azcade_builder.artifact_workers set revoked_at=clock_timestamp();
set local role service_role;
select pg_temp.expect_failure('select * from pg_temp.claim()','28000');
reset role;
update azcade_builder.artifact_workers set revoked_at=null,created_at=clock_timestamp()-interval '24 hours',expires_at=clock_timestamp()-interval '1 hour';
set local role service_role;
select pg_temp.expect_failure('select * from pg_temp.claim()','28000');
set local role authenticated;
select pg_temp.expect_failure('select * from azcade_builder.artifact_workers','42501');
select pg_temp.expect_failure('select * from pg_temp.claim()','42501');
reset role;
select pg_temp.assert_true((select bool_and(relrowsecurity) from pg_class where oid in
 ('azcade_builder.artifact_workers'::regclass,'azcade_builder.artifact_leases'::regclass,'azcade_builder.artifact_reports'::regclass)));
rollback;
\endif
