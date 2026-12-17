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
-- Synthetic pins stand for identities only, never evidence of an executed scan.
create function pg_temp.provision_profile(overrides jsonb default '{}'::jsonb)
returns uuid language sql as $$
 insert into azcade_builder.artifact_validation_profiles
 select profile.* from jsonb_populate_record(null::azcade_builder.artifact_validation_profiles,
  jsonb_build_object(
   'id','60000000-0000-0000-0000-000000000166',
   'worker_id','50000000-0000-0000-0000-000000000166','credential_hash',repeat('a',64),
   'clamav_version','1.5.5','clamav_image_digest','sha256:e0fd14a48dc3188cf87fd366c444492257525066d4ab37b9b6a2d4365104be80',
   'android_build_tools_version','37.0.0','jdk_major',17,'jdk_sha256',repeat('b',64),
   'apksig_sha256',repeat('c',64),'manifest_helper_sha256',repeat('d',64),
   'daily_sha256',repeat('e',64),'main_sha256',repeat('f',64),'bytecode_sha256',repeat('1',64),
   'daily_version',123,'main_version',45,'bytecode_version',67,
   'officially_verified_at',clock_timestamp(),'daily_published_at',clock_timestamp()-interval '4 hours',
   'main_published_at',clock_timestamp()-interval '300 days',
   'bytecode_published_at',clock_timestamp()-interval '400 days',
   'expires_at',clock_timestamp()+interval '1 hour') || overrides) profile
 returning id; $$;
create function pg_temp.passed_result() returns jsonb language sql as $$
 select jsonb_build_object('outcome','passed','byteLength',1,'sha256',repeat('a',64),
  'packageName','example.synthetic','versionName','1','versionCode',1,'signingCertificateSha256',repeat('b',64),
  'validationProfileId','60000000-0000-0000-0000-000000000166'); $$;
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
 foreach t in array array['artifact_workers','artifact_leases','artifact_reports','artifact_validation_profiles'] loop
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
-- Historical pre-profile passes are immutable evidence but are not accepted work.
insert into azcade_builder.artifact_reports(lease_id,result_hash,result)
select id,repeat('1',64),pg_temp.passed_result()-'validationProfileId'
 from azcade_builder.artifact_leases where generation=1;

select pg_temp.expect_failure($q$select pg_temp.provision_profile('{"credential_hash":"unsafe"}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile('{"worker_id":"50000000-0000-0000-0000-000000000167"}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile('{"jdk_sha256":null}')$q$,'23502');
select pg_temp.expect_failure($q$select pg_temp.provision_profile('{"main_sha256":"../../unsafe"}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile('{"clamav_image_digest":"sha256:wrong"}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile('{"clamav_version":"1.5.6"}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile('{"daily_version":4294967296}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile('{"main_published_at":"-infinity"}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile(jsonb_build_object(
 'officially_verified_at',now()+interval '1 minute'))$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile(jsonb_build_object(
 'officially_verified_at',now()-interval '25 hours','daily_published_at',now()-interval '25 hours'))$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile(jsonb_build_object(
 'daily_published_at',now()+interval '1 minute'))$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile(jsonb_build_object(
 'daily_published_at',now()-interval '73 hours'))$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile(jsonb_build_object(
 'expires_at',now()+interval '23 hours 30 minutes'))$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile(jsonb_build_object(
 'expires_at',now()-interval '1 second'))$q$,'23514');

set local role service_role;
select pg_temp.expect_failure($q$select azcade_builder.report_artifact('50000000-0000-0000-0000-000000000166',repeat('a',64),
 (select id from azcade_builder.artifact_leases),1,'{"outcome":"failed","code":"apk"}')$q$,'P0001');
select pg_temp.expect_failure($q$select azcade_builder.lease_artifact('50000000-0000-0000-0000-000000000167',repeat('b',64))$q$,'28000');
select pg_temp.assert_true((select count(*)=1 from pg_temp.claim()));
select pg_temp.assert_true((select count(*)=0 from pg_temp.claim())); -- worker busy, second job exists
select pg_temp.expect_failure($q$select pg_temp.report('{"outcome":"passed"}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.provision_profile()$q$,'42501');
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result()-'validationProfileId')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result())$q$,'28000');
select pg_temp.expect_failure($q$select pg_temp.report('{"outcome":"failed","code":"security"}')$q$,'28000');
select pg_temp.expect_failure($q$select pg_temp.report('{"outcome":"failed","code":"toolchain"}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.report('{"outcome":"retryable","code":"security"}')$q$,'23514');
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
reset role;
select pg_temp.provision_profile();
select pg_temp.expect_failure($q$select pg_temp.provision_profile('{"id":"60000000-0000-0000-0000-000000000167"}')$q$,'23505');
select pg_temp.expect_failure($q$update azcade_builder.artifact_validation_profiles set daily_version=456$q$,'23514');
select pg_temp.expect_failure($q$delete from azcade_builder.artifact_validation_profiles$q$,'23514');
set local role service_role;
select pg_temp.assert_true((select count(*)=1 from azcade_builder.artifact_validation_profiles));
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result() ||
 '{"validationProfileId":"60000000-0000-0000-0000-000000000999"}')$q$,'28000');
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result() ||
 '{"validationProfileId":null}')$q$,'23514');
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result() ||
 '{"validationProfileId":"60000000-ABCD-0000-0000-000000000166"}')$q$,'23514');
select pg_temp.expect_failure($q$update azcade_builder.artifact_validation_profiles set revoked_at=clock_timestamp()$q$,'42501');
select pg_temp.assert_true(pg_temp.report(pg_temp.passed_result())=pg_temp.passed_result());
select pg_temp.assert_true(pg_temp.report(pg_temp.passed_result())=pg_temp.passed_result());
select pg_temp.assert_true((select count(*)=1 from azcade_builder.artifact_reports
 where validation_profile_id='60000000-0000-0000-0000-000000000166'
 and result_hash=encode(sha256(convert_to(result::text,'UTF8')),'hex')));
-- Fixture-only time ageing exercises database-clock checks without waiting hours.
reset role;
savepoint profile_fixture;
alter table azcade_builder.artifact_validation_profiles disable trigger guard_validation_profile;
update azcade_builder.artifact_validation_profiles set expires_at=clock_timestamp()-interval '1 second';
set local role service_role;
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result())$q$,'28000');
rollback to profile_fixture;
alter table azcade_builder.artifact_validation_profiles disable trigger guard_validation_profile;
update azcade_builder.artifact_validation_profiles set officially_verified_at=clock_timestamp()-interval '25 hours';
set local role service_role;
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result())$q$,'28000');
rollback to profile_fixture;
alter table azcade_builder.artifact_validation_profiles disable trigger guard_validation_profile;
update azcade_builder.artifact_validation_profiles set daily_published_at=clock_timestamp()-interval '73 hours';
set local role service_role;
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result())$q$,'28000');
rollback to profile_fixture;
alter table azcade_builder.artifact_validation_profiles disable trigger guard_validation_profile;
update azcade_builder.artifact_validation_profiles set created_at=clock_timestamp()+interval '1 minute';
set local role service_role;
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result())$q$,'28000');
rollback to profile_fixture;
-- Security uses the same credential-bound profile with no added wire field.
set local role service_role;
select pg_temp.assert_true((select artifact_id='40000000-0000-0000-0000-000000000167' from pg_temp.claim()));
select pg_temp.assert_true(azcade_builder.report_artifact(
 '50000000-0000-0000-0000-000000000166',repeat('a',64),
 (select id from azcade_builder.artifact_leases where artifact_id='40000000-0000-0000-0000-000000000167'),
 1,'{"outcome":"failed","code":"security"}')='{"outcome":"failed","code":"security"}');
select pg_temp.assert_true((select count(*)=2 from azcade_builder.artifact_reports where validation_profile_id is not null));
reset role;
update azcade_builder.artifact_validation_profiles set revoked_at=clock_timestamp();
select pg_temp.expect_failure($q$update azcade_builder.artifact_validation_profiles set revoked_at=null$q$,'23514');
set local role service_role;
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result())$q$,'28000');
select pg_temp.expect_failure($q$select azcade_builder.report_artifact(
 '50000000-0000-0000-0000-000000000166',repeat('a',64),
 (select id from azcade_builder.artifact_leases where artifact_id='40000000-0000-0000-0000-000000000167'),
 1,'{"outcome":"failed","code":"security"}')$q$,'28000');
select pg_temp.assert_true((select count(*)=0 from pg_temp.claim()));
select pg_temp.assert_true((select bool_and(status='pending' and verified_sha256 is null) from azcade_builder.artifacts));
rollback to profile_fixture;
set local role service_role;
select pg_temp.expect_failure('update azcade_builder.artifact_jobs set status=''completed''','42501');
select pg_temp.expect_failure('insert into azcade_builder.artifact_reports values(gen_random_uuid(),repeat(''a'',64),''{}'',now())','42501');
reset role;
update azcade_builder.artifact_workers set credential_hash=repeat('c',64)
 where id='50000000-0000-0000-0000-000000000166';
set local role service_role;
select pg_temp.expect_failure('select * from pg_temp.claim()','28000');
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result())$q$,'28000');
select pg_temp.assert_true((select revoked_at is not null from azcade_builder.artifact_validation_profiles));
select pg_temp.assert_true((select count(*)=1 from azcade_builder.lease_artifact(
 '50000000-0000-0000-0000-000000000166',repeat('c',64))));
select pg_temp.expect_failure($q$select azcade_builder.report_artifact(
 '50000000-0000-0000-0000-000000000166',repeat('c',64),
 (select id from azcade_builder.artifact_leases where credential_hash=repeat('c',64)),
 1,'{"outcome":"failed","code":"security"}')$q$,'28000');
reset role;
update azcade_builder.artifact_workers set credential_hash=repeat('a',64)
 where id='50000000-0000-0000-0000-000000000166';
set local role service_role;
select pg_temp.expect_failure($q$select pg_temp.report(pg_temp.passed_result())$q$,'28000');
reset role;
update azcade_builder.artifact_workers set revoked_at=clock_timestamp();
set local role service_role;
select pg_temp.expect_failure('select * from pg_temp.claim()','28000');
reset role;
update azcade_builder.artifact_workers set revoked_at=null,created_at=clock_timestamp()-interval '24 hours',expires_at=clock_timestamp()-interval '1 hour';
set local role service_role;
select pg_temp.expect_failure('select * from pg_temp.claim()','28000');
set local role authenticated;
select pg_temp.expect_failure('select * from azcade_builder.artifact_workers','42501');
select pg_temp.expect_failure('select * from azcade_builder.artifact_validation_profiles','42501');
select pg_temp.expect_failure('select * from pg_temp.claim()','42501');
reset role;
select pg_temp.assert_true((select bool_and(relrowsecurity) from pg_class where oid in
 ('azcade_builder.artifact_workers'::regclass,'azcade_builder.artifact_leases'::regclass,'azcade_builder.artifact_reports'::regclass,'azcade_builder.artifact_validation_profiles'::regclass)));
rollback;
\endif
