begin;
-- Operator provisioned hashes only. Raw avw_ capabilities never reach SQL.
create table azcade_builder.artifact_workers (
 id uuid primary key default gen_random_uuid(),
 credential_hash text not null unique check (credential_hash ~ '^[0-9a-f]{64}$'),
 scopes text[] not null check (cardinality(scopes)>0 and scopes <@ array['validate','probe']::text[]),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 check (expires_at>created_at and expires_at<=created_at+interval '24 hours')
);
create table azcade_builder.artifact_leases (
 id uuid primary key default gen_random_uuid(),
 job_id uuid not null references azcade_builder.artifact_jobs(id),
 artifact_id uuid not null references azcade_builder.artifacts(id),
 worker_id uuid not null references azcade_builder.artifact_workers(id),
 credential_hash text not null,
 generation bigint not null check (generation>0),
 created_at timestamptz not null,
 expires_at timestamptz not null,
 unique(job_id,generation),
 check(expires_at=created_at+interval '300 seconds')
);
create table azcade_builder.artifact_reports (
 lease_id uuid primary key references azcade_builder.artifact_leases(id),
 result_hash text not null check(result_hash ~ '^[0-9a-f]{64}$'),
 result jsonb not null,
 created_at timestamptz not null default clock_timestamp()
);
create trigger guard_artifact_leases before update or delete on azcade_builder.artifact_leases
 for each row execute function azcade_builder.guard_game_record();
create trigger guard_artifact_reports before update or delete on azcade_builder.artifact_reports
 for each row execute function azcade_builder.guard_game_record();
-- Shared transaction lock orders claim and report, including worker/job races.
create function azcade_builder.lease_artifact(worker uuid, digest text)
 returns setof azcade_builder.artifact_leases language plpgsql security definer set search_path='' as $$
declare chosen azcade_builder.artifact_jobs; sampled timestamptz; issued azcade_builder.artifact_leases;
begin
 perform pg_catalog.pg_advisory_xact_lock(166,1);
 perform 1 from azcade_builder.artifact_workers w where w.id=worker for share;
 sampled:=clock_timestamp();
 perform 1 from azcade_builder.artifact_workers w where w.id=worker
  and w.credential_hash=digest and w.revoked_at is null and w.expires_at>sampled
  and 'validate'=any(w.scopes) for share;
 if not found then raise exception using errcode='28000',message='WORKER_UNAUTHORIZED'; end if;
 if exists(select 1 from azcade_builder.artifact_leases l where l.worker_id=worker
  and l.expires_at>sampled and not exists(select 1 from azcade_builder.artifact_reports r where r.lease_id=l.id))
 then return; end if;
 select j.* into chosen from azcade_builder.artifact_jobs j where j.status='pending'
  and not exists(select 1 from azcade_builder.artifact_leases l where l.job_id=j.id and
   (l.expires_at>sampled and not exists(select 1 from azcade_builder.artifact_reports r where r.lease_id=l.id)
    or exists(select 1 from azcade_builder.artifact_reports r where r.lease_id=l.id
     and r.result->>'outcome' in ('passed','failed')))) order by j.id limit 1;
 if not found then return; end if;
 insert into azcade_builder.artifact_leases(job_id,artifact_id,worker_id,credential_hash,generation,created_at,expires_at)
 select chosen.id,chosen.artifact_id,worker,digest,coalesce(max(generation),0)+1,sampled,sampled+interval '300 seconds'
 from azcade_builder.artifact_leases where job_id=chosen.id returning * into issued;
 return next issued;
end; $$;
create function azcade_builder.report_artifact(worker uuid,digest text,lease uuid,generation bigint,payload jsonb)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare bound azcade_builder.artifact_leases; prior azcade_builder.artifact_reports; hashed text; sampled timestamptz;
begin
 perform pg_catalog.pg_advisory_xact_lock(166,1);
 perform 1 from azcade_builder.artifact_workers w where w.id=worker for share;
 sampled:=clock_timestamp();
 select * into bound from azcade_builder.artifact_leases l where l.id=lease;
 perform 1 from azcade_builder.artifact_workers w where w.id=worker and w.credential_hash=digest
  and w.revoked_at is null and w.expires_at>sampled and 'validate'=any(w.scopes) for share;
 if not found or bound.id is null or bound.worker_id<>worker or bound.credential_hash<>digest then
  raise exception using errcode='28000',message='WORKER_UNAUTHORIZED'; end if;
 if generation is null or bound.generation<>generation or bound.expires_at<=sampled or exists(
  select 1 from azcade_builder.artifact_leases l where l.job_id=bound.job_id and l.generation>bound.generation)
 then raise exception using errcode='P0001',message='CONFLICT'; end if;
 if payload is null or jsonb_typeof(payload)<>'object' or pg_column_size(payload)>4096
  or payload->>'outcome' is null or payload->>'outcome' not in ('passed','failed','retryable') then
  raise exception using errcode='23514',message='Invalid report'; end if;
 if payload->>'outcome'='passed' then
  if (payload - array['outcome','byteLength','sha256','packageName','versionName','versionCode','signingCertificateSha256'])<>'{}'::jsonb
   or exists(select 1 from jsonb_each(payload) v where v.value='null'::jsonb)
   or not payload ?& array['byteLength','sha256','packageName','versionName','versionCode','signingCertificateSha256']
   or jsonb_typeof(payload->'byteLength')<>'number' or payload->>'byteLength' !~ '^[1-9][0-9]*$'
   or (payload->>'byteLength')::numeric>52428800
   or jsonb_typeof(payload->'versionCode')<>'number' or payload->>'versionCode' !~ '^[1-9][0-9]*$'
   or (payload->>'versionCode')::numeric>9007199254740991
   or jsonb_typeof(payload->'sha256')<>'string' or jsonb_typeof(payload->'signingCertificateSha256')<>'string'
   or coalesce(payload->>'sha256','') !~ '^[0-9a-f]{64}$'
   or coalesce(payload->>'signingCertificateSha256','') !~ '^[0-9a-f]{64}$'
   or coalesce(payload->>'packageName','') !~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$'
   or length(btrim(coalesce(payload->>'versionName','')))=0
   or jsonb_typeof(payload->'packageName')<>'string' or jsonb_typeof(payload->'versionName')<>'string'
  then raise exception using errcode='23514',message='Invalid identity'; end if;
  perform 1 from azcade_builder.artifacts a join azcade_builder.artifact_uploads u on u.id=a.upload_id
   where a.id=bound.artifact_id and (payload->>'byteLength')::numeric<=u.cap_bytes
    and (payload->>'byteLength')::numeric=u.declared_bytes and payload->>'sha256'=u.declared_sha256;
  if not found then raise exception using errcode='23514',message='Identity mismatch'; end if;
 else
  if payload - array['outcome','code']<>'{}'::jsonb or payload->>'code' is null
   or payload->>'code' not in ('size','digest','apk','signature','toolchain') then
   raise exception using errcode='23514',message='Invalid failure'; end if;
 end if;
 hashed:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
 select * into prior from azcade_builder.artifact_reports r where r.lease_id=lease;
 if found then
  if prior.result_hash<>hashed then raise exception using errcode='P0001',message='CONFLICT'; end if;
  return prior.result;
 end if;
 insert into azcade_builder.artifact_reports(lease_id,result_hash,result) values(lease,hashed,payload);
 return payload;
end; $$;
alter table azcade_builder.artifact_workers enable row level security;
alter table azcade_builder.artifact_leases enable row level security;
alter table azcade_builder.artifact_reports enable row level security;
revoke all on azcade_builder.artifact_workers,azcade_builder.artifact_leases,azcade_builder.artifact_reports
 from public,anon,authenticated,service_role;
grant select on azcade_builder.artifact_workers,azcade_builder.artifact_leases,azcade_builder.artifact_reports to service_role;
revoke all on function azcade_builder.lease_artifact(uuid,text),azcade_builder.report_artifact(uuid,text,uuid,bigint,jsonb)
 from public,anon,authenticated;
grant execute on function azcade_builder.lease_artifact(uuid,text),azcade_builder.report_artifact(uuid,text,uuid,bigint,jsonb) to service_role;
commit;
