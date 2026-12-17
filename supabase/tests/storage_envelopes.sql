begin;
insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at) values('00000000-0000-0000-0000-000000000191',repeat('a',64),array['probe'],clock_timestamp()+interval '1 hour');
insert into azcade_builder.storage_probes(id,project_ref,bucket,cap_bytes) values('10000000-0000-0000-0000-000000000191','tcqqicjicarycfwxbpks','azcade-private-apk-dev',8);
set local role service_role;
select azcade_builder.claim_storage_probe('10000000-0000-0000-0000-000000000191',repeat('a',64));
do $$ begin
 begin
 perform azcade_builder.record_storage_probe('10000000-0000-0000-0000-000000000191',repeat('a',64),'{"outcome":"verified","observedCap":8,"statusB":200,"bytesB":8,"statusOver":400,"bytesOver":0,"effectiveStatusOver":null,"errorCodeOver":null}');
 raise exception 'Accepted generic400';
 exception when others then if sqlerrm='Accepted generic400' then raise; end if; end;
end $$;
select azcade_builder.record_storage_probe('10000000-0000-0000-0000-000000000191',repeat('a',64),'{"outcome":"verified","observedCap":8,"statusB":200,"bytesB":8,"statusOver":400,"bytesOver":0,"effectiveStatusOver":413,"errorCodeOver":"EntityTooLarge"}');
rollback;
