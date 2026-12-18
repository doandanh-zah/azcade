\set ON_ERROR_STOP on
-- Synthetic fixtures only. observation_race commits in a dedicated disposable DB.

\if :{?observation_race}
begin;
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-0000-0000-000000000319',repeat('2',32));
insert into azcade_builder.games(id,owner_id,slug) values
 ('10000000-0000-0000-0000-000000000319','00000000-0000-0000-0000-000000000319','synthetic-ssd-observation-race');
insert into azcade_builder.revisions(id,game_id,version,metadata,review_state,submitted_at) values
 ('20000000-0000-0000-0000-000000000319','10000000-0000-0000-0000-000000000319',7,'{"name":"Observation race"}','draft',null);
update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000319'
 where id='10000000-0000-0000-0000-000000000319';
create table public.synthetic_observation_race_state (
 name text primary key, intake_id uuid not null, binding_id uuid not null,
 host_id uuid not null, profile_id uuid not null, volume_id uuid not null,
 sha256 text not null, observed_bytes bigint not null,
 attached_version bigint not null, artifact_id uuid not null, job_id uuid not null
);
do $$
declare
 op uuid := '30000000-0000-0000-0000-000000000319';
 host uuid := '40000000-0000-0000-0000-000000000319';
 vol uuid := '50000000-0000-0000-0000-000000000319';
 prof uuid := '60000000-0000-0000-0000-000000000319';
 digest text := repeat('a',64);
 bytes bigint := 104857600;
 intake_rec record; att record; b_id uuid; gen bigint;
begin
 select * into strict intake_rec from azcade_builder.allocate_ssd_intake(
  op,'obs-race-intake','00000000-0000-0000-0000-000000000319','10000000-0000-0000-0000-000000000319',
  '20000000-0000-0000-0000-000000000319',7,'70000000-0000-0000-0000-000000000319',
  '80000000-0000-0000-0000-000000000319',1,vol,bytes,digest);
 select * into strict att from azcade_builder.attach_ssd_pending_artifact(op,intake_rec.intake_id);
 b_id := azcade_builder.provision_ssd_observer(op,host,vol,1,prof,clock_timestamp()+interval '1 hour');
 gen := azcade_builder.claim_ssd_observer_fence(b_id,intake_rec.intake_id,host,prof,clock_timestamp()+interval '10 minutes');
 if gen <> 1 then raise exception 'Expected generation 1'; end if;
 insert into public.synthetic_observation_race_state values(
  'race',intake_rec.intake_id,b_id,host,prof,vol,digest,bytes,att.revision_version,att.artifact_id,att.job_id);
end $$;
commit;
\else

-- Non-read-committed isolation must be rejected.
begin isolation level repeatable read;
do $$ begin
 perform * from azcade_builder.record_ssd_snapshot_observation(
  gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),1,
  gen_random_uuid(),1,repeat('a',64),1024);
 raise exception 'Expected repeatable read rejection';
exception when sqlstate 'P0001' then if sqlerrm <> 'PILOT_NOT_ACTIVE' then raise; end if;
end $$;
rollback;

begin isolation level serializable;
do $$ begin
 perform * from azcade_builder.record_ssd_snapshot_observation(
  gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),1,
  gen_random_uuid(),1,repeat('a',64),1024);
 raise exception 'Expected serializable rejection';
exception when sqlstate 'P0001' then if sqlerrm <> 'PILOT_NOT_ACTIVE' then raise; end if;
end $$;
rollback;

begin;
create function pg_temp.assert_true(ok boolean, label text default 'Assertion failed') returns void language plpgsql as $$
begin if ok is distinct from true then raise exception '%', label; end if; end; $$;
create function pg_temp.fails(cmd text, expected_state text, expected_msg text default null) returns void language plpgsql as $$
begin
 begin execute cmd;
 exception when others then
  if sqlstate = expected_state and (expected_msg is null or sqlerrm = expected_msg) then return; end if;
  raise exception 'Got state=%, msg=%; expected state=%, msg=%', sqlstate, sqlerrm, expected_state, coalesce(expected_msg,'<any>');
 end;
 raise exception 'Expected rejection (% / %) for: %', expected_state, coalesce(expected_msg,'<any>'), cmd;
end; $$;

-- Role isolation and RLS checks.
do $$ declare r text; f text := 'azcade_builder.record_ssd_snapshot_observation(uuid,uuid,uuid,uuid,bigint,uuid,bigint,text,bigint)'; begin
 if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='azcade_builder' and c.relname='ssd_snapshot_observations' and c.relrowsecurity) then
  raise exception 'Missing RLS on ssd_snapshot_observations';
 end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(r,'azcade_builder.ssd_snapshot_observations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then
   raise exception 'Table privilege leak % on ssd_snapshot_observations', r;
  end if;
  if has_function_privilege(r,f,'EXECUTE') then
   raise exception 'Function privilege leak % on %', r, f;
  end if;
 end loop;
end $$;

set local role service_role;
select pg_temp.fails('select * from azcade_builder.ssd_snapshot_observations','42501');
select pg_temp.fails($q$select * from azcade_builder.record_ssd_snapshot_observation(
 gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),1,
 gen_random_uuid(),1,repeat('a',64),1024)$q$,'42501');
reset role;

-- Seed synthetic builder, game, draft (version 7), hosted validator worker,
-- 100 MiB SSD intake (> 50 MiB hosted cap), pending attachment (version 8), and active fence (gen 1).
insert into azcade_builder.identities(id,wallet) values ('00000000-0000-0000-0000-000000000319',repeat('2',32));
insert into azcade_builder.games(id,owner_id,slug) values
 ('10000000-0000-0000-0000-000000000319','00000000-0000-0000-0000-000000000319','synthetic-ssd-observation');
insert into azcade_builder.revisions(id,game_id,version,metadata,review_state,submitted_at) values
 ('20000000-0000-0000-0000-000000000319','10000000-0000-0000-0000-000000000319',7,'{"name":"Obs draft"}','draft',null);
update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000319'
 where id='10000000-0000-0000-0000-000000000319';
insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at) values
 ('30000000-0000-0000-0000-000000000399',repeat('c',64),array['validate'],clock_timestamp()+interval '1 hour');

create temporary table ctx (
 op_id uuid, host_id uuid, other_host_id uuid, vol_id uuid, other_vol_id uuid,
 prof_id uuid, other_prof_id uuid, intake_id uuid, artifact_id uuid, job_id uuid,
 attached_version bigint, binding_id uuid, other_binding_id uuid,
 declared_sha text, declared_bytes bigint
);

do $$
declare
 v_op uuid := '30000000-0000-0000-0000-000000000319';
 v_host uuid := '40000000-0000-0000-0000-000000000319';
 v_vol uuid := '50000000-0000-0000-0000-000000000319';
 v_prof uuid := '60000000-0000-0000-0000-000000000319';
 v_sha text := repeat('b',64);
 v_bytes bigint := 104857600;
 v_intake record; v_att record; v_bind uuid; v_other_bind uuid; v_gen bigint;
begin
 select * into strict v_intake from azcade_builder.allocate_ssd_intake(
  v_op,'obs-test-1','00000000-0000-0000-0000-000000000319','10000000-0000-0000-0000-000000000319',
  '20000000-0000-0000-0000-000000000319',7,'70000000-0000-0000-0000-000000000319',
  '80000000-0000-0000-0000-000000000319',1,v_vol,v_bytes,v_sha);
 select * into strict v_att from azcade_builder.attach_ssd_pending_artifact(v_op,v_intake.intake_id);
 v_bind := azcade_builder.provision_ssd_observer(v_op,v_host,v_vol,1,v_prof,clock_timestamp()+interval '1 hour');
 v_other_bind := azcade_builder.provision_ssd_observer(v_op,v_host,v_vol,1,v_prof,clock_timestamp()+interval '1 hour');
 v_gen := azcade_builder.claim_ssd_observer_fence(v_bind,v_intake.intake_id,v_host,v_prof,clock_timestamp()+interval '10 minutes');
 perform pg_temp.assert_true(v_gen = 1, 'Expected fence generation 1');
 insert into ctx values(
  v_op,v_host,'40000000-0000-0000-0000-000000000320',v_vol,'50000000-0000-0000-0000-000000000320',
  v_prof,'60000000-0000-0000-0000-000000000320',v_intake.intake_id,v_att.artifact_id,v_att.job_id,
  v_att.revision_version,v_bind,v_other_bind,v_sha,v_bytes);
end $$;

-- Fence/context/input/mismatch rejections leave ETag and quota untouched.
do $$ declare c record; begin
 select * into strict c from ctx;
 -- Wrong generation, binding, host, profile.
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,2,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,null,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.other_binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.other_host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.other_prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'28000','OBSERVER_UNAUTHORIZED');

 -- Invalid observation inputs.
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,null,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.declared_sha,c.declared_bytes),'23514','Invalid SSD snapshot observation');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,null,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'23514','Invalid SSD snapshot observation');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,-1,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'23514','Invalid SSD snapshot observation');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,null,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_bytes),'23514','Invalid SSD snapshot observation');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,repeat('B',64),c.declared_bytes),'23514','Invalid SSD snapshot observation');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,'deadbeef',c.declared_bytes),'23514','Invalid SSD snapshot observation');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,null)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha),'23514','Invalid SSD snapshot observation');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,0)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha),'23514','Invalid SSD snapshot observation');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,134217729)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha),'23514','Invalid SSD snapshot observation');

 -- Mismatched volume, sha256, observed_bytes.
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.other_vol_id,c.declared_sha,c.declared_bytes),'23514','SSD snapshot observation mismatch');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,repeat('f',64),c.declared_bytes),'23514','SSD snapshot observation mismatch');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes - 1),'23514','SSD snapshot observation mismatch');
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes + 1),'23514','SSD snapshot observation mismatch');
end $$;

-- Revoked binding rejected with ETag and quota unchanged.
savepoint revoked_check;
do $$ declare c record; begin
 select * into strict c from ctx;
 perform azcade_builder.revoke_ssd_observer(c.binding_id);
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'28000','OBSERVER_UNAUTHORIZED');
end $$;
rollback to revoked_check;

-- Non-draft revision and closed charge rejected.
savepoint bad_draft;
update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp()
 where id='20000000-0000-0000-0000-000000000319';
do $$ declare c record; begin
 select * into strict c from ctx;
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'P0001','CONFLICT');
end $$;
rollback to bad_draft;

savepoint closed_charge;
update azcade_builder.ssd_artifact_charges set closed_at=clock_timestamp() where id=(select intake_id from ctx);
do $$ declare c record; begin
 select * into strict c from ctx;
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'P0001','PILOT_NOT_ACTIVE');
end $$;
rollback to closed_charge;

-- Max version overflow rejected.
savepoint max_version;
update azcade_builder.revisions set version=9007199254740991 where id='20000000-0000-0000-0000-000000000319';
do $$ declare c record; begin
 select * into strict c from ctx;
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,42,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'P0001','CONFLICT');
end $$;
rollback to max_version;

-- Expired fence rejected with ETag and quota unchanged.
savepoint expired_fence;
do $$
declare
 v_op uuid := '30000000-0000-0000-0000-000000000321';
 v_host uuid := '40000000-0000-0000-0000-000000000321';
 v_vol uuid := '50000000-0000-0000-0000-000000000321';
 v_prof uuid := '60000000-0000-0000-0000-000000000321';
 v_sha text := repeat('d',64);
 v_bytes bigint := 2097152;
 v_intake record; v_att record; v_bind uuid;
begin
 update azcade_builder.ssd_artifact_charges set closed_at=clock_timestamp() where id=(select intake_id from ctx);
 insert into azcade_builder.games(id,owner_id,slug) values
  ('10000000-0000-0000-0000-000000000321','00000000-0000-0000-0000-000000000319','synthetic-ssd-obs-expiry');
 insert into azcade_builder.revisions(id,game_id,version,metadata,review_state,submitted_at) values
  ('20000000-0000-0000-0000-000000000321','10000000-0000-0000-0000-000000000321',1,'{"name":"Obs expiry"}','draft',null);
 update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000321'
  where id='10000000-0000-0000-0000-000000000321';
 select * into strict v_intake from azcade_builder.allocate_ssd_intake(
  v_op,'obs-expiry-1','00000000-0000-0000-0000-000000000319','10000000-0000-0000-0000-000000000321',
  '20000000-0000-0000-0000-000000000321',1,'70000000-0000-0000-0000-000000000321',
  '80000000-0000-0000-0000-000000000321',1,v_vol,v_bytes,v_sha);
 select * into strict v_att from azcade_builder.attach_ssd_pending_artifact(v_op,v_intake.intake_id);
 v_bind := azcade_builder.provision_ssd_observer(v_op,v_host,v_vol,1,v_prof,clock_timestamp()+interval '10 minutes');
 perform pg_temp.assert_true(
  azcade_builder.claim_ssd_observer_fence(v_bind,v_intake.intake_id,v_host,v_prof,clock_timestamp()+interval '150 milliseconds')=1,
  'Expected gen 1 for expiry check');
 perform pg_sleep(0.25);
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,99,%L,%s)',
  v_bind,v_intake.intake_id,v_host,v_prof,v_vol,v_sha,v_bytes),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.assert_true((select version=v_att.revision_version from azcade_builder.revisions
  where id='20000000-0000-0000-0000-000000000321'),'ETag changed after expired fence rejection');
 perform pg_temp.assert_true((select closed_at is null and slot_cap=v_bytes and staging_charge=v_bytes and final_charge=v_bytes
  from azcade_builder.ssd_artifact_charges where id=v_intake.intake_id),'Quota changed after expired fence rejection');
end $$;
rollback to expired_fence;

-- Zero-inode boundary accepted (in savepoint so primary happy path uses non-zero inode).
savepoint zero_inode_ok;
do $$ declare c record; obs record; begin
 select * into strict c from ctx;
 select * into strict obs from azcade_builder.record_ssd_snapshot_observation(
  c.binding_id,c.intake_id,c.host_id,c.prof_id,1,c.vol_id,0,c.declared_sha,c.declared_bytes);
 perform pg_temp.assert_true(obs.revision_version = c.attached_version + 1, 'Expected ETag +1 on inode=0');
end $$;
rollback to zero_inode_ok;

-- Verify none of the rejected/rolled-back attempts mutated observations, ETag, or quota.
do $$ declare c record; begin
 select * into strict c from ctx;
 perform pg_temp.assert_true((select count(*)=0 from azcade_builder.ssd_snapshot_observations),'Unexpected observation rows');
 perform pg_temp.assert_true((select version=c.attached_version from azcade_builder.revisions
  where id='20000000-0000-0000-0000-000000000319'),'ETag mutated before happy path');
 perform pg_temp.assert_true((select closed_at is null and slot_cap=c.declared_bytes
  and staging_charge=c.declared_bytes and final_charge=c.declared_bytes
  from azcade_builder.ssd_artifact_charges where id=c.intake_id),'Quota mutated before happy path');
end $$;

-- Happy path: record observation, verify one-time ETag advance, pending artifact/job, unresolved quota, hosted isolation.
do $$ declare c record; obs record; begin
 select * into strict c from ctx;
 select * into strict obs from azcade_builder.record_ssd_snapshot_observation(
  c.binding_id,c.intake_id,c.host_id,c.prof_id,1,c.vol_id,424242,c.declared_sha,c.declared_bytes);
 perform pg_temp.assert_true(obs.artifact_id = c.artifact_id, 'artifact_id mismatch');
 perform pg_temp.assert_true(obs.job_id = c.job_id, 'job_id mismatch');
 perform pg_temp.assert_true(obs.revision_version = c.attached_version + 1, 'ETag did not advance by 1');
 perform pg_temp.assert_true(isfinite(obs.observed_at), 'observed_at not finite');

 perform pg_temp.assert_true((select count(*)=1 from azcade_builder.ssd_snapshot_observations
  where intent_id=c.intake_id and generation=1 and binding_id=c.binding_id
   and artifact_id=c.artifact_id and job_id=c.job_id and volume_reference=c.vol_id
   and inode=424242 and sha256=c.declared_sha and observed_bytes=c.declared_bytes
   and revision_version=c.attached_version+1 and observed_at=obs.observed_at),
  'Stored observation row mismatch');

 perform pg_temp.assert_true((select version=c.attached_version+1 and artifact_reference=c.artifact_id
  and review_state='draft' and submitted_at is null
  from azcade_builder.revisions where id='20000000-0000-0000-0000-000000000319'),
  'Revision state mismatch after observation');

 perform pg_temp.assert_true((select status='pending' and transport='ssd' and verified_bytes is null and verified_sha256 is null
  from azcade_builder.artifacts where id=c.artifact_id),
  'Artifact status/verified fields mutated');

 perform pg_temp.assert_true((select status='pending' and transport='ssd' and lease_id is null
  from azcade_builder.artifact_jobs where id=c.job_id),
  'Artifact job status mutated');

 perform pg_temp.assert_true((select closed_at is null and slot_cap=c.declared_bytes
  and staging_charge=c.declared_bytes and final_charge=c.declared_bytes
  from azcade_builder.ssd_artifact_charges where id=c.intake_id),
  'Unresolved SSD quota mutated after observation');

 -- Replay / duplicate observation rejected with CONFLICT and no second ETag advance.
 perform pg_temp.fails(format('select * from azcade_builder.record_ssd_snapshot_observation(%L,%L,%L,%L,1,%L,424242,%L,%s)',
  c.binding_id,c.intake_id,c.host_id,c.prof_id,c.vol_id,c.declared_sha,c.declared_bytes),'P0001','CONFLICT');
 perform pg_temp.assert_true((select version=c.attached_version+1 from azcade_builder.revisions
  where id='20000000-0000-0000-0000-000000000319'),'ETag advanced on duplicate observation');
 perform pg_temp.assert_true((select count(*)=1 from azcade_builder.ssd_snapshot_observations),'Duplicate row inserted');
end $$;

-- Append-only immutability.
select pg_temp.fails('update azcade_builder.ssd_snapshot_observations set inode=1','23514','Record is append only');
select pg_temp.fails('delete from azcade_builder.ssd_snapshot_observations','23514','Record is append only');

-- Hosted lease_artifact cannot claim the observed SSD job.
set local role service_role;
select pg_temp.assert_true(
 (select count(*)=0 from azcade_builder.lease_artifact('30000000-0000-0000-0000-000000000399',repeat('c',64))),
 'Hosted lease_artifact claimed SSD job');
reset role;

rollback;
\echo 'ssd snapshot observation assertions passed'
\endif
