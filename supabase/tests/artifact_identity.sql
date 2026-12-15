-- Synthetic fixtures only, never provider capacity evidence.
begin;
create function pg_temp.expect_failure(command text, expected text) returns void
language plpgsql as $$
begin
  begin execute command;
  exception when others then if sqlstate = expected then return; end if; raise; end;
  raise exception 'Expected SQLSTATE %', expected;
end; $$;
create function pg_temp.assert_true(ok boolean) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed'; end if; end; $$;
set local role service_role;
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-0000-0000-000000000001',repeat('1',32)),
 ('00000000-0000-0000-0000-000000000002',repeat('2',32));
insert into azcade_builder.games(id,owner_id,slug) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','synthetic-one'),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','synthetic-two');
insert into azcade_builder.revisions(id,game_id,metadata) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','{"name":"Synthetic"}'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','{"name":"Synthetic"}');
update azcade_builder.games set draft_revision_id = case slug when 'synthetic-one'
 then '20000000-0000-0000-0000-000000000001'::uuid else '20000000-0000-0000-0000-000000000002'::uuid end;
-- Synthetic provisioning only, not provider or actual APK evidence.
insert into azcade_builder.artifact_uploads(id,owner_id,game_id,revision_id,
 cap_bytes,declared_bytes,declared_sha256,staging_key,final_key,expires_at,staging_charge,copy_charge)
select ('30000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
 '00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',
 '20000000-0000-0000-0000-000000000001',26214400,1,repeat('a',64),
 'staging/30000000-0000-0000-0000-' || lpad(n::text,12,'0'),
 'final/30000000-0000-0000-0000-' || lpad(n::text,12,'0'),
 clock_timestamp()+interval '2 hours',26214400,26214400 from generate_series(1,3) n;
create function pg_temp.insert_artifact(overrides jsonb) returns void language plpgsql as $$
declare fixture azcade_builder.artifacts;
begin
 fixture := jsonb_populate_record(null::azcade_builder.artifacts,
 jsonb_build_object('id',gen_random_uuid(),'upload_id','30000000-0000-0000-0000-000000000001',
 'game_id','10000000-0000-0000-0000-000000000001',
 'revision_id','20000000-0000-0000-0000-000000000001','verified_bytes',26214400,
 'verified_sha256',repeat('a',64),'status','passed','package_name','invalid.example.synthetic',
 'version_name','1.0','version_code',1,'signing_certificate_sha256',repeat('b',64)) || overrides);
 insert into azcade_builder.artifacts select fixture.*;
end; $$;
do $$ declare field text; bad jsonb; begin
 foreach field in array array['verified_bytes','verified_sha256','package_name',
 'version_name','version_code','signing_certificate_sha256'] loop
   perform pg_temp.expect_failure(format('select pg_temp.insert_artifact(%L)',
     jsonb_build_object(field,null)::text),'23514');
 end loop;
 foreach bad in array array[
 '{"verified_bytes":26214401}'::jsonb,'{"verified_bytes":0}',
 '{"verified_sha256":"BAD"}','{"signing_certificate_sha256":"BAD"}',
 '{"package_name":" "}','{"version_name":""}','{"version_code":0}',
 '{"version_code":9007199254740992}',
 '{"failure_code":"apk"}',
 '{"status":"failed","failure_code":"apk","failure_message":"raw tool output"}',
 '{"status":"failed","failure_code":"apk"}',
 '{"status":"quarantined"}'
 ] loop
   perform pg_temp.expect_failure(format('select pg_temp.insert_artifact(%L)',bad::text),'23514');
 end loop;
end; $$;
select pg_temp.expect_failure($q$select pg_temp.insert_artifact(
 '{"revision_id":"20000000-0000-0000-0000-000000000002"}')$q$,'23503');
select pg_temp.expect_failure($q$select pg_temp.insert_artifact(
 '{"upload_id":"30000000-0000-0000-0000-000000000099"}')$q$,'23503');
select pg_temp.insert_artifact('{}'); -- Exact 25 MiB boundary passes.
reset role;
select pg_temp.expect_failure('update azcade_builder.artifacts set package_name=''changed''','23514');
select pg_temp.expect_failure('delete from azcade_builder.artifacts','23514');
set local role service_role;
select pg_temp.expect_failure('update azcade_builder.artifacts set version_code=2','42501');
select pg_temp.insert_artifact('{"upload_id":"30000000-0000-0000-0000-000000000002",
 "status":"pending","verified_bytes":null,"verified_sha256":null,"package_name":null,
 "version_name":null,"version_code":null,"signing_certificate_sha256":null}');
select pg_temp.insert_artifact('{"upload_id":"30000000-0000-0000-0000-000000000003",
 "status":"failed","failure_code":"apk","failure_message":"APK format validation failed.",
 "verified_bytes":null,"verified_sha256":null,"package_name":null,
 "version_name":null,"version_code":null,"signing_certificate_sha256":null}');
select pg_temp.assert_true((select count(*)=3 from azcade_builder.artifacts));
select pg_temp.assert_true((select not enabled from azcade_builder.artifact_policy));
reset role;
select pg_temp.assert_true((select relrowsecurity from pg_class
 where oid='azcade_builder.artifacts'::regclass));
select pg_temp.assert_true((select not prosecdef and proconfig=array['search_path=""']
 from pg_proc where oid='azcade_builder.check_artifact_upload_cap()'::regprocedure));
set local role anon;
select pg_temp.expect_failure('select * from azcade_builder.artifacts','42501');
set local role authenticated;
select pg_temp.expect_failure('select * from azcade_builder.artifacts','42501');
rollback;
