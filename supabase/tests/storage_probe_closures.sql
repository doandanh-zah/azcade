begin;
create function pg_temp.assert_true(ok boolean) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed'; end if; end; $$;
create function pg_temp.fails(command text, expected text default 'P0001') returns void language plpgsql as $$
begin begin execute command; exception when others then if sqlstate=expected then return; end if; raise; end;
 raise exception 'Expected rejection'; end; $$;
insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at)
values('00000000-0000-0000-0000-000000000192',repeat('a',64),array['probe'],clock_timestamp()+interval '1 hour');
insert into azcade_builder.storage_probes(id,project_ref,bucket,cap_bytes,worker_id,credential_hash,claimed_at,charge,evidence,recorded_at)
select ('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'tcqqicjicarycfwxbpks','azcade-private-apk-dev',52428800,
 '00000000-0000-0000-0000-000000000192',repeat('a',64),clock_timestamp(),104857602,
 jsonb_build_object('outcome',case when n=1 then 'unknown' else 'failed' end,
 'observedCap',null,'statusB',null,'bytesB',null,'statusOver',null,'bytesOver',null),clock_timestamp()
from generate_series(1,5) n;
insert into azcade_builder.storage_probes(id,project_ref,bucket,cap_bytes) values
 ('20000000-0000-0000-0000-000000000192','tcqqicjicarycfwxbpks','azcade-private-apk-dev',6291450);
create function pg_temp.close_probe(job uuid default '10000000-0000-0000-0000-000000000001',reason text default 'incomplete_provider_evidence')
returns azcade_builder.storage_probe_closures language sql as $$ select azcade_builder.close_incomplete_storage_probe(job,reason); $$;
select pg_temp.fails($q$select pg_temp.close_probe('20000000-0000-0000-0000-000000000192')$q$);
select pg_temp.fails($q$select pg_temp.close_probe('10000000-0000-0000-0000-000000000002')$q$);
select pg_temp.fails($q$select pg_temp.close_probe(reason=>'other')$q$,'23514');
set local role service_role;
select pg_temp.fails('select pg_temp.close_probe()','42501');
select pg_temp.fails($q$select azcade_builder.claim_storage_probe('20000000-0000-0000-0000-000000000192',repeat('a',64))$q$);
reset role;
savepoint policy_guard;
update azcade_builder.artifact_policy set enabled=true,enforced_cap=1,verified_at=clock_timestamp(),evidence_reference=gen_random_uuid(),effective_cap_approved=true;
select pg_temp.fails('select pg_temp.close_probe()');
rollback to policy_guard;
savepoint inflight_guard;
insert into azcade_builder.storage_probes(id,project_ref,bucket,cap_bytes,worker_id,credential_hash,claimed_at,charge)
values('30000000-0000-0000-0000-000000000192','tcqqicjicarycfwxbpks','azcade-private-apk-dev',1,
 '00000000-0000-0000-0000-000000000192',repeat('a',64),clock_timestamp(),4);
select pg_temp.fails($q$select pg_temp.close_probe('30000000-0000-0000-0000-000000000192')$q$);
rollback to inflight_guard;
select pg_temp.close_probe();
select pg_temp.close_probe();
select pg_temp.fails($q$select pg_temp.close_probe(reason=>'other')$q$);
select pg_temp.assert_true((select count(*)=1 from azcade_builder.storage_probe_closures));
select pg_temp.assert_true((select sum(charge)=524288010 from azcade_builder.storage_probes));
select pg_temp.assert_true((select evidence->>'outcome'='unknown' from azcade_builder.storage_probes where id='10000000-0000-0000-0000-000000000001'));
select pg_temp.fails('update azcade_builder.storage_probe_closures set closed_at=clock_timestamp()','23514');
select pg_temp.fails('delete from azcade_builder.storage_probe_closures','23514');
savepoint equality;
insert into azcade_builder.identities(id,wallet) values('20000000-0000-0000-0000-000000000177',repeat('1',32));
insert into azcade_builder.games(id,owner_id,slug) values('30000000-0000-0000-0000-000000000177','20000000-0000-0000-0000-000000000177','synthetic-probe');
insert into azcade_builder.revisions(id,game_id,metadata) values('40000000-0000-0000-0000-000000000177','30000000-0000-0000-0000-000000000177','{"name":"Synthetic"}');
insert into azcade_builder.artifact_uploads(id,owner_id,game_id,revision_id,cap_bytes,declared_bytes,declared_sha256,staging_key,final_key,expires_at,staging_charge,copy_charge)
values('50000000-0000-0000-0000-000000000177','20000000-0000-0000-0000-000000000177','30000000-0000-0000-0000-000000000177','40000000-0000-0000-0000-000000000177',1,1,repeat('a',64),'staging/50000000-0000-0000-0000-000000000177','final/50000000-0000-0000-0000-000000000177',clock_timestamp()+interval '2 hours',1,0);
set local role service_role;
select pg_temp.fails($q$select azcade_builder.claim_storage_probe('20000000-0000-0000-0000-000000000192',repeat('a',64))$q$);
reset role;
rollback to equality;
set local role service_role;
select azcade_builder.claim_storage_probe('20000000-0000-0000-0000-000000000192',repeat('a',64));
select pg_temp.assert_true((select sum(charge)=536870912 from azcade_builder.storage_probes));
select pg_temp.fails($q$select azcade_builder.claim_storage_probe('10000000-0000-0000-0000-000000000001',repeat('a',64))$q$);
reset role;
do $$ declare r text; begin
 foreach r in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(r,'azcade_builder.close_incomplete_storage_probe(uuid,text)','EXECUTE')
   or has_table_privilege(r,'azcade_builder.storage_probe_closures','INSERT,UPDATE,DELETE') then raise exception 'Unsafe closure privilege'; end if;
 end loop;
 if not (select relrowsecurity from pg_class where oid='azcade_builder.storage_probe_closures'::regclass)
 or (select prosecdef from pg_proc where oid='azcade_builder.close_incomplete_storage_probe(uuid,text)'::regprocedure)
 then raise exception 'Unsafe closure function'; end if;
end $$;
rollback;
