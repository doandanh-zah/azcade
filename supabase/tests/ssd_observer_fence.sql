\set ON_ERROR_STOP on
-- Synthetic fixtures only. observer_race commits in a dedicated disposable DB.

\if :{?observer_race}
begin;
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-0000-0000-000000000313',repeat('1',32));
insert into azcade_builder.games(id,owner_id,slug) values
 ('10000000-0000-0000-0000-000000000313','00000000-0000-0000-0000-000000000313','synthetic-ssd-observer-race');
insert into azcade_builder.revisions(id,game_id,version,metadata,review_state,submitted_at) values
 ('20000000-0000-0000-0000-000000000313','10000000-0000-0000-0000-000000000313',7,'{"name":"Observer race"}','draft',null);
update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000313'
 where id='10000000-0000-0000-0000-000000000313';
create table public.synthetic_observer_race_state (
 name text primary key, intake_id uuid not null, binding_id uuid not null,
 short_binding_id uuid not null, host_id uuid not null, profile_id uuid not null,
 revision_version bigint not null, artifact_id uuid not null
);
do $$
declare
 op uuid := '30000000-0000-0000-0000-000000000313'; host uuid := '40000000-0000-0000-0000-000000000313';
 vol uuid := '50000000-0000-0000-0000-000000000313'; prof uuid := '60000000-0000-0000-0000-000000000313';
 intake_rec record; att record; b_id uuid; short_b_id uuid;
begin
 select * into strict intake_rec from azcade_builder.allocate_ssd_intake(
  op,'race-intake','00000000-0000-0000-0000-000000000313','10000000-0000-0000-0000-000000000313',
  '20000000-0000-0000-0000-000000000313',7,'70000000-0000-0000-0000-000000000313',
  '80000000-0000-0000-0000-000000000313',1,vol,1048576,repeat('e',64));
 select * into strict att from azcade_builder.attach_ssd_pending_artifact(op,intake_rec.intake_id);
 b_id := azcade_builder.provision_ssd_observer(op,host,vol,1,prof,clock_timestamp()+interval '10 minutes');
 short_b_id := azcade_builder.provision_ssd_observer(op,host,vol,1,prof,clock_timestamp()+interval '10 minutes');
 insert into public.synthetic_observer_race_state values(
  'race',intake_rec.intake_id,b_id,short_b_id,host,prof,att.revision_version,att.artifact_id);
end $$;
commit;
\else

-- Non-read-committed isolation must be rejected.
begin isolation level repeatable read;
do $$ begin
 perform azcade_builder.lock_ssd_observer_context(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
 raise exception 'Expected repeatable read rejection';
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
do $$ declare r text; t text; f text; begin
 foreach t in array array['ssd_observer_bindings','ssd_observer_fences'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='azcade_builder' and c.relname=t and c.relrowsecurity) then raise exception 'Missing RLS on %', t; end if;
 end loop;
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach t in array array['azcade_builder.ssd_observer_bindings','azcade_builder.ssd_observer_fences'] loop
   if has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'Table privilege leak % on %', r, t; end if;
  end loop;
  foreach f in array array[
   'azcade_builder.provision_ssd_observer(uuid,uuid,uuid,bigint,uuid,timestamptz)',
   'azcade_builder.revoke_ssd_observer(uuid)',
   'azcade_builder.lock_ssd_observer_context(uuid,uuid,uuid,uuid)',
   'azcade_builder.claim_ssd_observer_fence(uuid,uuid,uuid,uuid,timestamptz)',
   'azcade_builder.check_ssd_observer_fence(uuid,uuid,uuid,uuid,bigint)'
  ] loop
   if has_function_privilege(r,f,'EXECUTE') then raise exception 'Function privilege leak % on %', r, f; end if;
  end loop;
 end loop;
end $$;

set local role service_role;
select pg_temp.fails('select * from azcade_builder.ssd_observer_bindings','42501');
select pg_temp.fails('select * from azcade_builder.ssd_observer_fences','42501');
select pg_temp.fails($q$select azcade_builder.provision_ssd_observer(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),1,gen_random_uuid(),clock_timestamp()+interval '1 hour')$q$,'42501');
select pg_temp.fails('select azcade_builder.revoke_ssd_observer(gen_random_uuid())','42501');
select pg_temp.fails('select * from azcade_builder.lock_ssd_observer_context(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid())','42501');
select pg_temp.fails($q$select azcade_builder.claim_ssd_observer_fence(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),clock_timestamp()+interval '1 hour')$q$,'42501');
select pg_temp.fails('select azcade_builder.check_ssd_observer_fence(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),1)','42501');
reset role;

-- Invalid provisioning inputs.
do $$ declare u uuid := gen_random_uuid(); t timestamptz := clock_timestamp()+interval '1 hour'; begin
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(null,%L,%L,1,%L,%L)',u,u,u,t),'23514');
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(%L,null,%L,1,%L,%L)',u,u,u,t),'23514');
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(%L,%L,null,1,%L,%L)',u,u,u,t),'23514');
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(%L,%L,%L,0,%L,%L)',u,u,u,u,t),'23514');
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(%L,%L,%L,9007199254740992,%L,%L)',u,u,u,u,t),'23514');
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(%L,%L,%L,1,null,%L)',u,u,u,t),'23514');
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(%L,%L,%L,1,%L,null)',u,u,u,u),'23514');
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(%L,%L,%L,1,%L,''infinity''::timestamptz)',u,u,u,u),'23514');
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(%L,%L,%L,1,%L,''-infinity''::timestamptz)',u,u,u,u),'23514');
 perform pg_temp.fails(format('select azcade_builder.provision_ssd_observer(%L,%L,%L,1,%L,clock_timestamp()-interval ''1 second'')',u,u,u,u),'23514');
end $$;

-- Seed synthetic builder, game, draft, active validator worker, and SSD intake.
insert into azcade_builder.identities(id,wallet) values ('00000000-0000-0000-0000-000000000313',repeat('1',32));
insert into azcade_builder.games(id,owner_id,slug) values
 ('10000000-0000-0000-0000-000000000313','00000000-0000-0000-0000-000000000313','synthetic-ssd-observer');
insert into azcade_builder.revisions(id,game_id,version,metadata,review_state,submitted_at) values
 ('20000000-0000-0000-0000-000000000312','10000000-0000-0000-0000-000000000313',2,'{"name":"Old synthetic"}','inReview',clock_timestamp()),
 ('20000000-0000-0000-0000-000000000313','10000000-0000-0000-0000-000000000313',7,'{"name":"Draft"}','draft',null);
update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000313',
 published_revision_id='20000000-0000-0000-0000-000000000312' where id='10000000-0000-0000-0000-000000000313';
insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at) values
 ('30000000-0000-0000-0000-000000000399',repeat('c',64),array['validate'],clock_timestamp()+interval '1 hour');

create temporary table ctx (
 op_id uuid, other_op_id uuid, worker_id uuid, host_id uuid, other_host_id uuid,
 vol_id uuid, other_vol_id uuid, prof_id uuid, other_prof_id uuid,
 intake_id uuid, artifact_id uuid, job_id uuid, attached_version bigint,
 binding_id uuid, bad_op_b uuid, bad_vol_b uuid, bad_pol_b uuid, second_b uuid
);

do $$
declare
 v_op uuid := '30000000-0000-0000-0000-000000000313'; v_host uuid := '40000000-0000-0000-0000-000000000313';
 v_vol uuid := '50000000-0000-0000-0000-000000000313'; v_prof uuid := '60000000-0000-0000-0000-000000000313';
 v_intake record; v_att record; v_bind uuid;
begin
 select * into strict v_intake from azcade_builder.allocate_ssd_intake(
  v_op,'observer-test-1','00000000-0000-0000-0000-000000000313','10000000-0000-0000-0000-000000000313',
  '20000000-0000-0000-0000-000000000313',7,'70000000-0000-0000-0000-000000000313',
  '80000000-0000-0000-0000-000000000313',1,v_vol,1048576,repeat('d',64));
 v_bind := azcade_builder.provision_ssd_observer(v_op,v_host,v_vol,1,v_prof,clock_timestamp()+interval '1 hour');
 -- Unattached intake denied with CONFLICT.
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',
  v_bind,v_intake.intake_id,v_host,v_prof),'P0001','CONFLICT');
 select * into strict v_att from azcade_builder.attach_ssd_pending_artifact(v_op,v_intake.intake_id);
 insert into ctx values(
  v_op,'30000000-0000-0000-0000-000000000314','30000000-0000-0000-0000-000000000399',
  v_host,'40000000-0000-0000-0000-000000000314',v_vol,'50000000-0000-0000-0000-000000000314',
  v_prof,'60000000-0000-0000-0000-000000000314',v_intake.intake_id,v_att.artifact_id,v_att.job_id,v_att.revision_version,
  v_bind,
  azcade_builder.provision_ssd_observer('30000000-0000-0000-0000-000000000314',v_host,v_vol,1,v_prof,clock_timestamp()+interval '1 hour'),
  azcade_builder.provision_ssd_observer(v_op,v_host,'50000000-0000-0000-0000-000000000314',1,v_prof,clock_timestamp()+interval '1 hour'),
  azcade_builder.provision_ssd_observer(v_op,v_host,v_vol,2,v_prof,clock_timestamp()+interval '1 hour'),
  azcade_builder.provision_ssd_observer(v_op,v_host,v_vol,1,v_prof,clock_timestamp()+interval '1 hour'));
end $$;

-- Wrong binding / operator / validator worker / host / volume / profile / policy / expiry denied.
do $$ declare c record; worker_b uuid; begin
 select * into strict c from ctx;
 worker_b := azcade_builder.provision_ssd_observer(c.worker_id,c.host_id,c.vol_id,1,c.prof_id,clock_timestamp()+interval '1 hour');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.binding_id,gen_random_uuid(),c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',gen_random_uuid(),c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(null,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',worker_b,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.bad_op_b,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.binding_id,c.intake_id,c.other_host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,null,%L,clock_timestamp()+interval ''5 minutes'')',c.binding_id,c.intake_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.bad_vol_b,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.binding_id,c.intake_id,c.host_id,c.other_prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,null,clock_timestamp()+interval ''5 minutes'')',c.binding_id,c.intake_id,c.host_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.bad_pol_b,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,null)',c.binding_id,c.intake_id,c.host_id,c.prof_id),'23514','Invalid SSD observer fence expiry');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,''infinity''::timestamptz)',c.binding_id,c.intake_id,c.host_id,c.prof_id),'23514','Invalid SSD observer fence expiry');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()-interval ''1 second'')',c.binding_id,c.intake_id,c.host_id,c.prof_id),'23514','Invalid SSD observer fence expiry');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''2 hours'')',c.binding_id,c.intake_id,c.host_id,c.prof_id),'23514','Invalid SSD observer fence expiry');
 perform pg_temp.fails(format('select azcade_builder.check_ssd_observer_fence(%L,%L,%L,%L,1)',c.binding_id,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
end $$;

-- Non-draft revision and closed reservation denied.
savepoint bad_draft;
update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id='20000000-0000-0000-0000-000000000313';
do $$ declare c record; begin select * into strict c from ctx;
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.binding_id,c.intake_id,c.host_id,c.prof_id),'P0001','CONFLICT');
end $$;
rollback to bad_draft;

savepoint closed_charge;
update azcade_builder.ssd_artifact_charges set closed_at=clock_timestamp() where id=(select intake_id from ctx);
do $$ declare c record; begin select * into strict c from ctx;
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.binding_id,c.intake_id,c.host_id,c.prof_id),'P0001','PILOT_NOT_ACTIVE');
end $$;
rollback to closed_charge;

-- Happy-path claim (gen 1), check, wrong generation/binding, duplicate claim, immutability, hosted isolation.
do $$ declare c record; gen bigint; begin
 select * into strict c from ctx;
 gen := azcade_builder.claim_ssd_observer_fence(c.binding_id,c.intake_id,c.host_id,c.prof_id,clock_timestamp()+interval '10 minutes');
 perform pg_temp.assert_true(gen = 1, 'Expected generation 1');
 perform azcade_builder.check_ssd_observer_fence(c.binding_id,c.intake_id,c.host_id,c.prof_id,1);
 perform pg_temp.fails(format('select azcade_builder.check_ssd_observer_fence(%L,%L,%L,%L,2)',c.binding_id,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.check_ssd_observer_fence(%L,%L,%L,%L,null)',c.binding_id,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.check_ssd_observer_fence(%L,%L,%L,%L,1)',c.second_b,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.binding_id,c.intake_id,c.host_id,c.prof_id),'P0001','CONFLICT');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.second_b,c.intake_id,c.host_id,c.prof_id),'P0001','CONFLICT');
end $$;
select pg_temp.fails('update azcade_builder.ssd_observer_fences set generation=2','23514','Record is append only');
select pg_temp.fails('delete from azcade_builder.ssd_observer_fences','23514','Record is append only');
set local role service_role;
select pg_temp.assert_true((select count(*)=0 from azcade_builder.lease_artifact('30000000-0000-0000-0000-000000000399',repeat('c',64))),'Hosted lease saw SSD job');
reset role;

-- Revocation blocks check/claim, preserves quota & ETag, and never allows replacement.
select pg_temp.fails('select azcade_builder.revoke_ssd_observer(gen_random_uuid())','28000','OBSERVER_UNAUTHORIZED');
select pg_temp.fails('select azcade_builder.revoke_ssd_observer(null)','28000','OBSERVER_UNAUTHORIZED');
do $$ declare c record; rev1 timestamptz; rev2 timestamptz; begin
 select * into strict c from ctx;
 perform azcade_builder.revoke_ssd_observer(c.binding_id);
 select revoked_at into strict rev1 from azcade_builder.ssd_observer_bindings where id=c.binding_id;
 perform pg_temp.assert_true(rev1 is not null, 'revoked_at not set');
 perform pg_sleep(0.05);
 perform azcade_builder.revoke_ssd_observer(c.binding_id);
 select revoked_at into strict rev2 from azcade_builder.ssd_observer_bindings where id=c.binding_id;
 perform pg_temp.assert_true(rev2 = rev1, 'revoked_at changed on repeat revoke');
 perform pg_temp.fails(format('select azcade_builder.check_ssd_observer_fence(%L,%L,%L,%L,1)',c.binding_id,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.binding_id,c.intake_id,c.host_id,c.prof_id),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',c.second_b,c.intake_id,c.host_id,c.prof_id),'P0001','CONFLICT');
 perform pg_temp.assert_true((select closed_at is null and slot_cap=1048576 and staging_charge=1048576 and final_charge=1048576
  from azcade_builder.ssd_artifact_charges where id=c.intake_id),'Charge mutated after revoke');
 perform pg_temp.assert_true((select version=c.attached_version and artifact_reference=c.artifact_id and review_state='draft'
  from azcade_builder.revisions where id='20000000-0000-0000-0000-000000000313'),'Revision ETag mutated after revoke');
end $$;

-- Fence expiry denies check, preserves quota & ETag, and never allows replacement.
savepoint expiry_check;
do $$
declare
 v_op uuid := '30000000-0000-0000-0000-000000000315'; v_host uuid := '40000000-0000-0000-0000-000000000315';
 v_vol uuid := '50000000-0000-0000-0000-000000000315'; v_prof uuid := '60000000-0000-0000-0000-000000000315';
 v_intake record; v_att record; v_bind uuid; v_fresh uuid;
begin
 update azcade_builder.ssd_artifact_charges set closed_at=clock_timestamp() where id=(select intake_id from ctx);
 insert into azcade_builder.games(id,owner_id,slug) values
  ('10000000-0000-0000-0000-000000000315','00000000-0000-0000-0000-000000000313','synthetic-ssd-observer-expiry');
 insert into azcade_builder.revisions(id,game_id,version,metadata,review_state,submitted_at) values
  ('20000000-0000-0000-0000-000000000315','10000000-0000-0000-0000-000000000315',1,'{"name":"Expiry draft"}','draft',null);
 update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000315' where id='10000000-0000-0000-0000-000000000315';
 select * into strict v_intake from azcade_builder.allocate_ssd_intake(
  v_op,'observer-expiry-test','00000000-0000-0000-0000-000000000313','10000000-0000-0000-0000-000000000315',
  '20000000-0000-0000-0000-000000000315',1,'70000000-0000-0000-0000-000000000315',
  '80000000-0000-0000-0000-000000000315',1,v_vol,2097152,repeat('f',64));
 select * into strict v_att from azcade_builder.attach_ssd_pending_artifact(v_op,v_intake.intake_id);
 v_bind := azcade_builder.provision_ssd_observer(v_op,v_host,v_vol,1,v_prof,clock_timestamp()+interval '10 minutes');
 v_fresh := azcade_builder.provision_ssd_observer(v_op,v_host,v_vol,1,v_prof,clock_timestamp()+interval '10 minutes');
 perform pg_temp.assert_true(azcade_builder.claim_ssd_observer_fence(v_bind,v_intake.intake_id,v_host,v_prof,clock_timestamp()+interval '150 milliseconds')=1,'Expected gen 1');
 perform pg_sleep(0.25);
 perform pg_temp.fails(format('select azcade_builder.check_ssd_observer_fence(%L,%L,%L,%L,1)',v_bind,v_intake.intake_id,v_host,v_prof),'28000','OBSERVER_UNAUTHORIZED');
 perform pg_temp.fails(format('select azcade_builder.claim_ssd_observer_fence(%L,%L,%L,%L,clock_timestamp()+interval ''5 minutes'')',v_fresh,v_intake.intake_id,v_host,v_prof),'P0001','CONFLICT');
 perform pg_temp.assert_true((select closed_at is null and slot_cap=2097152 and staging_charge=2097152 and final_charge=2097152
  from azcade_builder.ssd_artifact_charges where id=v_intake.intake_id),'Charge mutated after expiry');
 perform pg_temp.assert_true((select version=v_att.revision_version and artifact_reference=v_att.artifact_id and review_state='draft'
  from azcade_builder.revisions where id='20000000-0000-0000-0000-000000000315'),'Revision ETag mutated after expiry');
end $$;
rollback to expiry_check;

rollback;
\echo 'ssd observer fence assertions passed'
\endif
