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
create function pg_temp.reserve(owner_number integer, bytes bigint default 1, digest text default repeat('a',64))
returns uuid language sql as $$
 select azcade_builder.reserve_artifact(
 ('00000000-0000-0000-0000-' || lpad(owner_number::text,12,'0'))::uuid,
 ('10000000-0000-0000-0000-' || lpad(owner_number::text,12,'0'))::uuid,
 ('20000000-0000-0000-0000-' || lpad(owner_number::text,12,'0'))::uuid,bytes,digest);
$$;
select pg_temp.expect_failure('select pg_temp.reserve(1)', 'P0001');
select pg_temp.expect_failure('update azcade_builder.artifact_policy set enabled=true','23514');
-- Deliberately synthetic activation in this rolled-back test only.
update azcade_builder.artifact_policy set enabled=true,enforced_cap=52428800,
 verified_at=clock_timestamp(),evidence_reference=gen_random_uuid(),effective_cap_approved=true;
select pg_temp.expect_failure('select pg_temp.reserve(1,0)', '23514');
select pg_temp.expect_failure('select pg_temp.reserve(1,52428801)', '23514');
select pg_temp.expect_failure($q$select pg_temp.reserve(1,1,'BAD')$q$, '23514');
select pg_temp.expect_failure($q$select azcade_builder.reserve_artifact(
 '00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',
 '20000000-0000-0000-0000-000000000001',1,repeat('a',64))$q$,'23514');
update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp()
 where id='20000000-0000-0000-0000-000000000002';
select pg_temp.expect_failure('select pg_temp.reserve(2)', '23514');
update azcade_builder.games set published_revision_id='20000000-0000-0000-0000-000000000002'
 where slug='synthetic-two';
savepoint small_cap;
update azcade_builder.artifact_policy set enforced_cap=1;
select pg_temp.reserve(1) from generate_series(1,3);
select pg_temp.expect_failure('select pg_temp.reserve(1)','P0001'); -- fourth, bytes fit
rollback to savepoint small_cap;
select pg_temp.reserve(1);
select pg_temp.reserve(1);
select pg_temp.assert_true((select sum(staging_charge+copy_charge)=209715200 from azcade_builder.artifact_uploads));
select pg_temp.reserve(1); -- 6B equals owner budget, including every retained pair.
select pg_temp.assert_true((select sum(staging_charge+copy_charge)=314572800 from azcade_builder.artifact_uploads));
select pg_temp.expect_failure('select pg_temp.reserve(1)','P0001');
select pg_temp.expect_failure('update azcade_builder.artifact_uploads set copy_charge=0','42501');
select pg_temp.expect_failure('delete from azcade_builder.artifact_uploads','42501');
-- Expiry cannot make uncertain work inactive or remove byte charges.
reset role;
alter table azcade_builder.artifact_uploads disable trigger guard_artifact_uploads;
update azcade_builder.artifact_uploads set created_at=clock_timestamp()-interval '3 hours',
 expires_at=clock_timestamp()-interval '1 hour';
alter table azcade_builder.artifact_uploads enable trigger guard_artifact_uploads;
set local role service_role;
select pg_temp.expect_failure('select pg_temp.reserve(1)','P0001');
select pg_temp.assert_true((select count(*)=0 from azcade_builder.artifacts where status='pending' and verified_sha256 is null));
select pg_temp.assert_true((select count(*)=0 from azcade_builder.artifact_jobs where status='pending'));
select pg_temp.assert_true((select published_revision_id='20000000-0000-0000-0000-000000000002'
 from azcade_builder.games where slug='synthetic-two'));
reset role;
-- Provision retained history only to exercise exact arithmetic, not release commands.
alter table azcade_builder.artifact_uploads disable trigger guard_artifact_uploads;
update azcade_builder.artifact_uploads set copy_unresolved=false;
update azcade_builder.artifact_uploads set copy_charge=copy_charge-1
 where id=(select min(id::text)::uuid from azcade_builder.artifact_uploads);
update azcade_builder.artifact_policy set enforced_cap=1;
set local role service_role;
select pg_temp.expect_failure('select pg_temp.reserve(1)','P0001'); -- owner +1 byte
reset role;
update azcade_builder.artifact_uploads set copy_charge=copy_charge-1
 where id=(select min(id::text)::uuid from azcade_builder.artifact_uploads);
alter table azcade_builder.artifact_uploads enable trigger guard_artifact_uploads;
set local role service_role;
select pg_temp.reserve(1); -- exact owner equality, old expired charges retained
reset role;
-- Three expired historical pairs total 212 MiB - 2 bytes, from another owner.
with fixtures as (select gen_random_uuid() id, cap from
 (values (52428800::bigint),(52428800::bigint),(6291455::bigint)) v(cap))
insert into azcade_builder.artifact_uploads(id,owner_id,game_id,revision_id,cap_bytes,
 declared_bytes,declared_sha256,staging_key,final_key,created_at,expires_at,
 staging_charge,copy_charge,copy_unresolved)
select id,'00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',
 '20000000-0000-0000-0000-000000000002',cap,1,repeat('b',64),'staging/'||id::text,
 'final/'||id::text,clock_timestamp()-interval '4 hours',clock_timestamp()-interval '2 hours',cap,cap,false
from fixtures;
-- Restore the second owner's current draft with a separate successor snapshot.
insert into azcade_builder.revisions(id,game_id,metadata) values
 ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','{"name":"Next"}');
update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000003' where slug='synthetic-two';
select azcade_builder.reserve_artifact('00000000-0000-0000-0000-000000000002',
 '10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003',1,repeat('a',64));
select pg_temp.assert_true((select sum(staging_charge+copy_charge)=536870912 from azcade_builder.artifact_uploads));
alter table azcade_builder.artifact_uploads disable trigger guard_artifact_uploads;
update azcade_builder.artifact_uploads set copy_charge=copy_charge-1
 where id=(select min(id::text)::uuid from azcade_builder.artifact_uploads where cap_bytes=52428800);
alter table azcade_builder.artifact_uploads enable trigger guard_artifact_uploads;
set local role service_role;
select pg_temp.expect_failure($q$select azcade_builder.reserve_artifact('00000000-0000-0000-0000-000000000002',
 '10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003',1,repeat('a',64))$q$,'P0001'); -- global +1 byte
reset role;
select pg_temp.assert_true((select bool_and(relrowsecurity) from pg_class where oid in
 ('azcade_builder.artifact_policy'::regclass,'azcade_builder.artifact_uploads'::regclass,
 'azcade_builder.artifacts'::regclass,'azcade_builder.artifact_jobs'::regclass)));
select pg_temp.assert_true(not (select prosecdef from pg_proc where oid=
 'azcade_builder.reserve_artifact(uuid,uuid,uuid,bigint,text)'::regprocedure));
set local role anon;
select pg_temp.expect_failure('select * from azcade_builder.artifact_uploads','42501');
set local role authenticated;
select pg_temp.expect_failure('select * from azcade_builder.artifacts','42501');
reset role;
-- RLS denies even if accidental browser grants were introduced.
grant usage on schema azcade_builder to authenticated;
grant select on azcade_builder.artifacts to authenticated;
set local role authenticated;
select pg_temp.assert_true((select count(*)=0 from azcade_builder.artifacts));
rollback;
