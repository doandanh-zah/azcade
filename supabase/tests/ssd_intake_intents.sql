-- Synthetic fixtures only. intake_race commits in a dedicated disposable DB.
begin;
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-0000-0000-000000000277',repeat('1',32)),
 ('00000000-0000-0000-0000-000000000278',repeat('2',32));
insert into azcade_builder.games(id,owner_id,slug)
 values('10000000-0000-0000-0000-000000000278','00000000-0000-0000-0000-000000000278','synthetic-ssd-intake');
insert into azcade_builder.revisions(id,game_id,version,metadata,review_state,submitted_at) values
 ('20000000-0000-0000-0000-000000000277','10000000-0000-0000-0000-000000000278',2,'{"name":"Old synthetic"}','inReview',clock_timestamp()),
 ('20000000-0000-0000-0000-000000000278','10000000-0000-0000-0000-000000000278',7,'{"name":"New synthetic"}','draft',null);
update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000278',
 published_revision_id='20000000-0000-0000-0000-000000000277';
insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at)
 values('30000000-0000-0000-0000-000000000278',repeat('c',64),array['validate'],clock_timestamp()+interval '1 hour');

create function public.synthetic_ssd_intake(
 operation_key text default 'synthetic-intake',
 owner_id uuid default '00000000-0000-0000-0000-000000000278',
 revision_id uuid default '20000000-0000-0000-0000-000000000278',
 version bigint default 7,
 bytes bigint default 134217728,
 digest text default repeat('d',64),
 consent uuid default '40000000-0000-0000-0000-000000000279'
) returns table (intake_id uuid,reserved_bytes bigint,created_at timestamptz)
 language sql security invoker set search_path='' as $$
 select * from azcade_builder.allocate_ssd_intake(
  '30000000-0000-0000-0000-000000000279',operation_key,owner_id,
  '10000000-0000-0000-0000-000000000278',revision_id,version,
  '40000000-0000-0000-0000-000000000278',consent,1,
  '50000000-0000-0000-0000-000000000278',bytes,digest);
$$;
revoke all on function public.synthetic_ssd_intake(text,uuid,uuid,bigint,bigint,text,uuid)
 from public,anon,authenticated,service_role;

\if :{?intake_race}
commit;
\else
create function pg_temp.assert_true(ok boolean) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed'; end if; end; $$;
create function pg_temp.fails(command text, expected text) returns void language plpgsql as $$
begin
 begin execute command;
 exception when others then if sqlstate=expected then return; end if; raise; end;
 raise exception 'Expected rejection';
end; $$;
do $$ declare role_name text; begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,'azcade_builder.ssd_intake_intents','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
   or has_function_privilege(role_name,
    'azcade_builder.allocate_ssd_intake(uuid,text,uuid,uuid,uuid,bigint,uuid,uuid,bigint,uuid,bigint,text)','EXECUTE')
  then raise exception 'Unexpected SSD intent privileges'; end if;
 end loop;
end; $$;
set local role service_role;
select pg_temp.fails('select * from azcade_builder.ssd_intake_intents','42501');
select pg_temp.fails($q$select azcade_builder.allocate_ssd_intake(
 null,null,null,null,null,null,null,null,null,null,null,null)$q$,'42501');
reset role;
select pg_temp.fails($q$select public.synthetic_ssd_intake(owner_id=>'00000000-0000-0000-0000-000000000277')$q$,'23514');
select pg_temp.fails($q$select public.synthetic_ssd_intake(revision_id=>'20000000-0000-0000-0000-000000000277',version=>2)$q$,'P0001');
select pg_temp.fails('select public.synthetic_ssd_intake(version=>6)','P0001');
select pg_temp.fails('select public.synthetic_ssd_intake(bytes=>134217729)','23514');
select pg_temp.fails('select public.synthetic_ssd_intake(consent=>null)','23514');
select pg_temp.fails($q$select public.synthetic_ssd_intake(operation_key=>'../../unsafe')$q$,'23514');
select pg_temp.assert_true((select count(*)=0 from azcade_builder.ssd_artifact_charges));

-- A retained closed synthetic pair remains charged even without an active slot.
insert into azcade_builder.ssd_artifact_charges
select gen_random_uuid(),'00000000-0000-0000-0000-000000000278',134217728,134217728,134217728,clock_timestamp()
 from generate_series(1,2);
savepoint over_quota;
insert into azcade_builder.ssd_artifact_charges values
 (gen_random_uuid(),'00000000-0000-0000-0000-000000000278',1,1,0,clock_timestamp());
select pg_temp.fails('select public.synthetic_ssd_intake()','P0001');
select pg_temp.assert_true((select count(*)=0 from azcade_builder.ssd_intake_intents));
select pg_temp.assert_true((select count(*)=0 from azcade_builder.ssd_artifact_charges where closed_at is null));
rollback to over_quota;

create temporary table original_intake as select * from public.synthetic_ssd_intake();
select pg_temp.assert_true((select reserved_bytes=268435456 from original_intake));
select pg_temp.assert_true((select row(receipt.*)=row(original_intake.*)
 from public.synthetic_ssd_intake() receipt cross join original_intake));
select pg_temp.assert_true((select count(*)=1 from azcade_builder.ssd_intake_intents));
select pg_temp.assert_true((select slot_cap=134217728 and staging_charge=slot_cap and final_charge=slot_cap and closed_at is null
 from azcade_builder.ssd_artifact_charges c join original_intake r on r.intake_id=c.id));
select pg_temp.assert_true((select owner_bytes=805306368 and local_active=1
 from azcade_builder.artifact_quota_usage('00000000-0000-0000-0000-000000000278',clock_timestamp())));
select pg_temp.fails($q$select public.synthetic_ssd_intake(operation_key=>'another-intent')$q$,'P0001');
select pg_temp.fails($q$select public.synthetic_ssd_intake(digest=>repeat('a',64))$q$,'P0001');
select pg_temp.fails($q$select public.synthetic_ssd_intake(consent=>'40000000-0000-0000-0000-000000000277')$q$,'P0001');
select pg_temp.fails($q$select public.synthetic_ssd_intake(owner_id=>'00000000-0000-0000-0000-000000000277')$q$,'23514');
select pg_temp.fails('update azcade_builder.ssd_intake_intents set declared_bytes=1','23514');
select pg_temp.fails('delete from azcade_builder.ssd_intake_intents','23514');
select pg_temp.assert_true((select g.published_revision_id='20000000-0000-0000-0000-000000000277'
 and r.version=7 and r.artifact_reference is null
 from azcade_builder.games g join azcade_builder.revisions r on r.id=g.draft_revision_id));
select pg_temp.assert_true((select count(*)=0 from azcade_builder.artifacts));
select pg_temp.assert_true((select count(*)=0 from azcade_builder.artifact_jobs));
select pg_temp.assert_true((select count(*)=0 from azcade_builder.game_operations));
set local role service_role;
select pg_temp.assert_true((select count(*)=0 from azcade_builder.lease_artifact(
 '30000000-0000-0000-0000-000000000278',repeat('c',64))));
reset role;

update azcade_builder.revisions set version=8 where id='20000000-0000-0000-0000-000000000278';
select pg_temp.assert_true((select row(receipt.*)=row(original_intake.*)
 from public.synthetic_ssd_intake() receipt cross join original_intake));
select pg_temp.fails('select public.synthetic_ssd_intake(version=>8)','P0001');
rollback;
\endif
