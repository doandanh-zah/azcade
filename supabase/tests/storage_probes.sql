begin;
create function pg_temp.assert_true(ok boolean) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed'; end if; end; $$;
create function pg_temp.fails(command text, expected text default 'P0001') returns void language plpgsql as $$
begin begin execute command; exception when others then if sqlstate=expected then return; end if; raise; end;
 raise exception 'Expected rejection'; end; $$;
insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at) values
 ('00000000-0000-0000-0000-000000000177',repeat('a',64),array['probe'],clock_timestamp()+interval '1 hour'),
 ('00000000-0000-0000-0000-000000000178',repeat('b',64),array['validate'],clock_timestamp()+interval '1 hour');
insert into azcade_builder.storage_probes(id,project_ref,bucket,cap_bytes) values
 ('10000000-0000-0000-0000-000000000177','tcqqicjicarycfwxbpks','azcade-private-apk-dev',10),
 ('10000000-0000-0000-0000-000000000178','tcqqicjicarycfwxbpks','azcade-private-apk-dev',10);
create function pg_temp.claim(digest text default repeat('a',64)) returns azcade_builder.storage_probes language sql as $$
 select azcade_builder.claim_storage_probe('10000000-0000-0000-0000-000000000177',digest); $$;
create function pg_temp.report(payload jsonb) returns jsonb language sql as $$
 select azcade_builder.record_storage_probe('10000000-0000-0000-0000-000000000177',repeat('a',64),payload); $$;
\if :{?probe_race}
commit;
\else
set local role service_role;
select pg_temp.fails($q$select pg_temp.claim(repeat('b',64))$q$,'28000');
select pg_temp.assert_true((pg_temp.claim()).charge=22);
select pg_temp.fails('select pg_temp.claim()');
select pg_temp.fails($q$select azcade_builder.claim_storage_probe('10000000-0000-0000-0000-000000000178',repeat('a',64))$q$);
select pg_temp.fails($q$select pg_temp.report('{"outcome":null,"observedCap":10,"statusB":200,"bytesB":10,"statusOver":413,"bytesOver":0}')$q$);
select pg_temp.fails($q$select pg_temp.report('{"outcome":"verified","observedCap":10,"statusB":200,"bytesB":10,"statusOver":200,"bytesOver":11}')$q$);
select pg_temp.fails($q$select pg_temp.report('{"outcome":"failed","observedCap":10,"statusB":200,"bytesB":10,"statusOver":200,"bytesOver":11,"url":"private"}')$q$);
select pg_temp.report('{"outcome":"verified","observedCap":10,"statusB":200,"bytesB":10,"statusOver":413,"bytesOver":0}');
select pg_temp.report('{"bytesB":10,"statusB":200,"observedCap":10,"outcome":"verified","statusOver":413,"bytesOver":0}');
select pg_temp.fails($q$select pg_temp.report('{"outcome":"unknown"}')$q$);
select pg_temp.fails('update azcade_builder.storage_probes set charge=0');
select pg_temp.fails('update azcade_builder.storage_probes set cap_bytes=1','42501');
reset role;
update azcade_builder.artifact_workers set revoked_at=clock_timestamp() where credential_hash=repeat('a',64);
set local role service_role;
select pg_temp.fails($q$select pg_temp.report('{"outcome":"verified","observedCap":10,"statusB":200,"bytesB":10,"statusOver":413,"bytesOver":0}')$q$,'28000');
reset role;
update azcade_builder.artifact_workers set revoked_at=null,created_at=clock_timestamp()-interval '1 hour',expires_at=clock_timestamp()-interval '1 second' where credential_hash=repeat('a',64);
set local role service_role;
select pg_temp.fails($q$select azcade_builder.claim_storage_probe('10000000-0000-0000-0000-000000000178',repeat('a',64))$q$,'28000');
reset role;
select pg_temp.assert_true((select charge=22 from azcade_builder.storage_probes where claimed_at is not null));
select pg_temp.assert_true((select not enabled from azcade_builder.artifact_policy));
select pg_temp.assert_true(not has_table_privilege('authenticated','azcade_builder.storage_probes','SELECT'));
select pg_temp.assert_true(not has_table_privilege('service_role','azcade_builder.storage_probes','INSERT,DELETE'));
-- Retained probe bytes participate in global admission after activation too.
update azcade_builder.artifact_workers set created_at=clock_timestamp(),expires_at=clock_timestamp()+interval '1 hour'
 where credential_hash=repeat('a',64);
insert into azcade_builder.storage_probes(project_ref,bucket,cap_bytes,worker_id,credential_hash,claimed_at,charge,evidence,recorded_at)
select 'tcqqicjicarycfwxbpks','azcade-private-apk-dev',52428800,
 '00000000-0000-0000-0000-000000000177',repeat('a',64),clock_timestamp(),104857602,
 '{"outcome":"failed","observedCap":null,"statusB":null,"bytesB":null,"statusOver":null,"bytesOver":null}',clock_timestamp()
 from generate_series(1,5);
insert into azcade_builder.storage_probes(id,project_ref,bucket,cap_bytes) values
 ('10000000-0000-0000-0000-000000000179','tcqqicjicarycfwxbpks','azcade-private-apk-dev',6291439);
savepoint equality;
insert into azcade_builder.identities(id,wallet) values('20000000-0000-0000-0000-000000000177',repeat('1',32));
insert into azcade_builder.games(id,owner_id,slug) values('30000000-0000-0000-0000-000000000177','20000000-0000-0000-0000-000000000177','synthetic-probe');
insert into azcade_builder.revisions(id,game_id,metadata) values('40000000-0000-0000-0000-000000000177','30000000-0000-0000-0000-000000000177','{"name":"Synthetic"}');
insert into azcade_builder.artifact_uploads(id,owner_id,game_id,revision_id,cap_bytes,declared_bytes,declared_sha256,staging_key,final_key,expires_at,staging_charge,copy_charge)
values('50000000-0000-0000-0000-000000000177','20000000-0000-0000-0000-000000000177','30000000-0000-0000-0000-000000000177','40000000-0000-0000-0000-000000000177',1,1,repeat('a',64),'staging/50000000-0000-0000-0000-000000000177','final/50000000-0000-0000-0000-000000000177',clock_timestamp()+interval '2 hours',1,0);
set local role service_role;
select pg_temp.fails($q$select azcade_builder.claim_storage_probe('10000000-0000-0000-0000-000000000179',repeat('a',64))$q$);
reset role;
rollback to equality;
set local role service_role;
select azcade_builder.claim_storage_probe('10000000-0000-0000-0000-000000000179',repeat('a',64));
select pg_temp.assert_true((select sum(charge)=536870912 from azcade_builder.storage_probes));
reset role;
rollback;
\endif
