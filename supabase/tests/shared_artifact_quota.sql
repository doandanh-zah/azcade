-- Synthetic fixtures only. quota_race commits in a dedicated disposable DB.
\if :{?quota_stale}
begin isolation level repeatable read;
\else
begin;
\endif
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-0000-0000-000000000271',repeat('1',32)),
 ('00000000-0000-0000-0000-000000000272',repeat('2',32));
insert into azcade_builder.games(id,owner_id,slug)
 values('10000000-0000-0000-0000-000000000272','00000000-0000-0000-0000-000000000272','synthetic-quota');
insert into azcade_builder.revisions(id,game_id,metadata)
 values('20000000-0000-0000-0000-000000000272','10000000-0000-0000-0000-000000000272','{"name":"Synthetic quota"}');
update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000272';
insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at)
 values('30000000-0000-0000-0000-000000000272',repeat('c',64),array['probe'],clock_timestamp()+interval '1 hour');
insert into azcade_builder.storage_probes(id,project_ref,bucket,cap_bytes)
 values('40000000-0000-0000-0000-000000000272','tcqqicjicarycfwxbpks','azcade-private-apk-dev',52428800);

\if :{?quota_race}
-- Run this fixture in a freshly migrated DB per race. Enable hosted policy
-- synthetically for the hosted vs SSD race and keep it disabled for probe vs SSD.
-- Use the same transaction for the chosen command and a short pg_sleep before
-- commit, then attempt the other in a distinct connection during the hold.
-- All contenders below must succeed alone and reject as the second contender.
create function public.synthetic_local_quota() returns void language plpgsql
 security invoker set search_path='' as $$
begin
 perform azcade_builder.check_ssd_artifact_quota('00000000-0000-0000-0000-000000000271',128);
 insert into azcade_builder.ssd_artifact_charges values
  ('50000000-0000-0000-0000-000000000272','00000000-0000-0000-0000-000000000271',128,128,128,null);
end; $$;
revoke all on function public.synthetic_local_quota() from public,anon,authenticated,service_role;
create function public.synthetic_hosted_quota() returns uuid language sql
 security invoker set search_path='' as $$
 select azcade_builder.reserve_artifact('00000000-0000-0000-0000-000000000272',
  '10000000-0000-0000-0000-000000000272','20000000-0000-0000-0000-000000000272',1,repeat('d',64));
$$;
revoke all on function public.synthetic_hosted_quota() from public,anon,authenticated;
grant execute on function public.synthetic_hosted_quota() to service_role;
create function public.synthetic_probe_quota() returns uuid language sql
 security invoker set search_path='' as $$
 select (azcade_builder.claim_storage_probe('40000000-0000-0000-0000-000000000272',repeat('c',64))).id;
$$;
revoke all on function public.synthetic_probe_quota() from public,anon,authenticated;
grant execute on function public.synthetic_probe_quota() to service_role;
commit;
\else
create function pg_temp.assert_true(ok boolean) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed'; end if; end; $$;
create function pg_temp.fails(command text, expected text default 'P0001') returns void language plpgsql as $$
begin
 begin execute command;
 exception when others then if sqlstate=expected then return; end if; raise; end;
 raise exception 'Expected rejection';
end; $$;
create function pg_temp.check_local(bytes bigint default 134217728) returns void language sql as $$
 select azcade_builder.check_ssd_artifact_quota('00000000-0000-0000-0000-000000000272',bytes);
$$;
create function pg_temp.retain(actor uuid, bytes bigint) returns void language sql as $$
 insert into azcade_builder.ssd_artifact_charges
 select gen_random_uuid(),actor,134217728,least(bytes,134217728),greatest(bytes-134217728,0),clock_timestamp();
$$;
create function pg_temp.claim_probe() returns uuid language sql as $$
 select (azcade_builder.claim_storage_probe('40000000-0000-0000-0000-000000000272',repeat('c',64))).id;
$$;
create function pg_temp.reserve_hosted() returns uuid language sql as $$
 select azcade_builder.reserve_artifact('00000000-0000-0000-0000-000000000272',
  '10000000-0000-0000-0000-000000000272','20000000-0000-0000-0000-000000000272',1,repeat('d',64));
$$;

\if :{?quota_stale}
-- A repeatable snapshot cannot safely observe admissions committed after it.
-- Provide otherwise eligible credentials, policy and capacity for both paths.
select pg_temp.assert_true((select global_bytes=0 and local_active=0
 from azcade_builder.artifact_quota_usage(null,clock_timestamp())));
select pg_temp.fails('select pg_temp.check_local()');
set local role service_role;
select pg_temp.fails('select pg_temp.claim_probe()');
reset role;
update azcade_builder.artifact_policy set enabled=true,enforced_cap=52428800,verified_at=clock_timestamp(),
 evidence_reference=gen_random_uuid(),effective_cap_approved=true;
set local role service_role;
select pg_temp.fails('select pg_temp.reserve_hosted()');
reset role;
select pg_temp.assert_true((select count(*)=0 from azcade_builder.artifact_uploads));
select pg_temp.assert_true((select claimed_at is null from azcade_builder.storage_probes));
\else
select pg_temp.assert_true((select count(*)=0 from azcade_builder.ssd_artifact_charges));
select pg_temp.assert_true((select not enabled and enforced_cap is null from azcade_builder.artifact_policy));
select pg_temp.check_local();
select pg_temp.fails('select pg_temp.check_local(134217729)','23514');
select pg_temp.fails('select pg_temp.check_local(null)','23514');
select pg_temp.fails('select pg_temp.check_local(0)','23514');
do $$ declare role_name text; begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,'azcade_builder.ssd_artifact_charges','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
   or has_function_privilege(role_name,'azcade_builder.check_ssd_artifact_quota(uuid,bigint)','EXECUTE')
  then raise exception 'Unexpected SSD privileges'; end if;
 end loop;
end; $$;
set local role authenticated;
select pg_temp.fails('select * from azcade_builder.artifact_quota_usage(null,clock_timestamp())','42501');
set local role service_role;
select pg_temp.assert_true((select global_bytes=0 from azcade_builder.artifact_quota_usage(null,clock_timestamp())));
select pg_temp.fails('select pg_temp.check_local()','42501');
select pg_temp.fails('select id from azcade_builder.ssd_artifact_charges','42501');
select pg_temp.fails('update azcade_builder.ssd_artifact_charges set staging_charge=0','42501');
reset role;
select pg_temp.fails($q$insert into azcade_builder.ssd_artifact_charges values
 (gen_random_uuid(),'00000000-0000-0000-0000-000000000271',128,127,128,null)$q$,'23514');

savepoint probe_charge;
-- An unknown probe remains active, and its closure preserves the full charge.
insert into azcade_builder.storage_probes(id,project_ref,bucket,cap_bytes,worker_id,credential_hash,claimed_at,charge,evidence,recorded_at)
values(gen_random_uuid(),'tcqqicjicarycfwxbpks','azcade-private-apk-dev',52428800,
 '30000000-0000-0000-0000-000000000272',repeat('c',64),clock_timestamp(),104857602,
 '{"outcome":"unknown","observedCap":null,"statusB":null,"bytesB":null,"statusOver":null,"bytesOver":null}',clock_timestamp());
select pg_temp.fails('select pg_temp.check_local()');
select azcade_builder.close_incomplete_storage_probe(id,'incomplete_provider_evidence')
 from azcade_builder.storage_probes where evidence->>'outcome'='unknown';
select pg_temp.assert_true((select probe_active=0 and global_bytes=104857602
 from azcade_builder.artifact_quota_usage(null,clock_timestamp())));
select pg_temp.check_local();
rollback to probe_charge;

savepoint owner_limit;
select pg_temp.retain('00000000-0000-0000-0000-000000000272',268435456) from generate_series(1,2);
select pg_temp.check_local(); -- owner 768 MiB exactly including new 2B
select pg_temp.retain('00000000-0000-0000-0000-000000000272',1);
select pg_temp.fails('select pg_temp.check_local()');
rollback to owner_limit;

savepoint global_limit;
insert into azcade_builder.storage_probes(id,project_ref,bucket,cap_bytes,worker_id,credential_hash,claimed_at,charge,evidence,recorded_at)
select gen_random_uuid(),'tcqqicjicarycfwxbpks','azcade-private-apk-dev',52428800,
 '30000000-0000-0000-0000-000000000272',repeat('c',64),clock_timestamp(),104857602,
 '{"outcome":"failed","observedCap":null,"statusB":null,"bytesB":null,"statusOver":null,"bytesOver":null}',clock_timestamp()
from generate_series(1,2);
select pg_temp.retain('00000000-0000-0000-0000-000000000271',268435456) from generate_series(1,2);
select pg_temp.retain('00000000-0000-0000-0000-000000000272',58720252);
select pg_temp.check_local(); -- global 1 GiB exactly, two owners and retained probe charges
select pg_temp.retain('00000000-0000-0000-0000-000000000271',1);
select pg_temp.fails('select pg_temp.check_local()');
rollback to global_limit;

savepoint open_local;
insert into azcade_builder.ssd_artifact_charges values
 ('50000000-0000-0000-0000-000000000272','00000000-0000-0000-0000-000000000271',128,128,128,null);
select pg_temp.fails('select pg_temp.check_local()') from generate_series(1,3);
set local role service_role;
select pg_temp.fails('select pg_temp.claim_probe()');
reset role;
update azcade_builder.artifact_policy set enabled=true,enforced_cap=52428800,verified_at=clock_timestamp(),
 evidence_reference=gen_random_uuid(),effective_cap_approved=true;
set local role service_role;
select pg_temp.fails('select pg_temp.reserve_hosted()');
reset role;
update azcade_builder.ssd_artifact_charges set closed_at=clock_timestamp();
select pg_temp.assert_true((select local_active=0 and global_bytes=256
 from azcade_builder.artifact_quota_usage(null,clock_timestamp())));
select pg_temp.check_local();
set local role service_role;
select pg_temp.reserve_hosted();
reset role;
select pg_temp.fails('select pg_temp.check_local()'); -- active hosted reservation blocks local
rollback to open_local;

savepoint hosted_limit;
update azcade_builder.artifact_policy set enabled=true,enforced_cap=52428800,verified_at=clock_timestamp(),
 evidence_reference=gen_random_uuid(),effective_cap_approved=true;
select pg_temp.retain('00000000-0000-0000-0000-000000000272',209715200);
savepoint hosted_owner_equal;
select pg_temp.retain('00000000-0000-0000-0000-000000000272',1);
set local role service_role;
select pg_temp.fails('select pg_temp.reserve_hosted()');
rollback to hosted_owner_equal;
select pg_temp.retain('00000000-0000-0000-0000-000000000271',222298112);
savepoint hosted_global_equal;
select pg_temp.retain('00000000-0000-0000-0000-000000000271',1);
set local role service_role;
select pg_temp.fails('select pg_temp.reserve_hosted()');
rollback to hosted_global_equal;
set local role service_role;
select pg_temp.reserve_hosted(); -- exact existing owner Q and G with retained local charges
reset role;
select pg_temp.assert_true((select owner_bytes=314572800 and global_bytes=536870912
 from azcade_builder.artifact_quota_usage('00000000-0000-0000-0000-000000000272',clock_timestamp())));
rollback to hosted_limit;

savepoint probe_limit;
select pg_temp.retain('00000000-0000-0000-0000-000000000271',268435456);
select pg_temp.retain('00000000-0000-0000-0000-000000000272',163577855);
set local role service_role;
select pg_temp.fails('select pg_temp.claim_probe()'); -- one byte over hosted/probe G with local history
reset role;
rollback to probe_limit;
select pg_temp.retain('00000000-0000-0000-0000-000000000271',268435456);
select pg_temp.retain('00000000-0000-0000-0000-000000000272',163577854);
set local role service_role;
select pg_temp.claim_probe(); -- exact hosted/probe G
reset role;
select pg_temp.assert_true((select global_bytes=536870912 and probe_active=1
 from azcade_builder.artifact_quota_usage(null,clock_timestamp())));
select pg_temp.fails('select pg_temp.check_local()');
select pg_temp.assert_true((select count(*)=0 from azcade_builder.artifact_uploads));
select pg_temp.assert_true((select count(*)=0 from azcade_builder.artifacts));
select pg_temp.assert_true((select count(*)=0 from azcade_builder.artifact_jobs));
\endif
rollback;
\endif
