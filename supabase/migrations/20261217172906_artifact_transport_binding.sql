begin;

alter table azcade_builder.ssd_intake_intents
 add unique (id,game_id,revision_id);

alter table azcade_builder.artifacts
 alter column upload_id drop not null,
 add column ssd_intent_id uuid unique,
 add column transport text generated always as (
  case when ssd_intent_id is null then 'hosted' else 'ssd' end
 ) stored not null,
 add constraint artifact_one_transport check (num_nonnulls(upload_id,ssd_intent_id)=1),
 add foreign key (ssd_intent_id,game_id,revision_id)
  references azcade_builder.ssd_intake_intents(id,game_id,revision_id),
 add unique (id,transport),
 -- Observation and terminal identity require a separate trusted transition.
 add constraint artifact_ssd_unobserved check (ssd_intent_id is null or (
  status='pending' and verified_bytes is null and package_name is null
  and version_name is null and version_code is null and signing_certificate_sha256 is null
 ));

alter table azcade_builder.artifact_jobs
 add column transport text not null default 'hosted',
 add foreign key (artifact_id,transport) references azcade_builder.artifacts(id,transport),
 add constraint artifact_job_ssd_inactive check (transport<>'ssd' or status='pending');

-- Keep the existing service insert shape without admitting local transport fields.
revoke insert on azcade_builder.artifacts,azcade_builder.artifact_jobs from service_role;
grant insert(id,upload_id,game_id,revision_id,verified_bytes,verified_sha256,status,
 failure_code,package_name,version_name,version_code,signing_certificate_sha256,failure_message)
 on azcade_builder.artifacts to service_role;
grant insert(id,artifact_id,status,lease_id,lease_expires_at)
 on azcade_builder.artifact_jobs to service_role;

create or replace function azcade_builder.check_artifact_upload_cap() returns trigger
 language plpgsql security invoker set search_path='' as $$
declare reserved_cap bigint;
begin
 -- The SSD composite FK handles the inactive local branch.
 if new.ssd_intent_id is not null then return new; end if;
 select cap_bytes into reserved_cap from azcade_builder.artifact_uploads
  where id=new.upload_id and game_id=new.game_id and revision_id=new.revision_id;
 if not found then
  raise exception using errcode='23503',message='Artifact upload reference mismatch';
 end if;
 if new.verified_bytes>reserved_cap then
  raise exception using errcode='23514',message='Verified bytes exceed reserved upload cap';
 end if;
 return new;
end; $$;

-- These existing service entrypoints remain hosted-only.
create or replace function azcade_builder.lease_artifact(worker uuid, digest text)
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
 if exists(select 1 from azcade_builder.artifact_leases l
  join azcade_builder.artifact_jobs j on j.id=l.job_id and j.artifact_id=l.artifact_id
  where l.worker_id=worker and j.transport='hosted' and l.expires_at>sampled and not exists(select 1 from azcade_builder.artifact_reports r where r.lease_id=l.id))
 then return; end if;
 select j.* into chosen from azcade_builder.artifact_jobs j where j.status='pending' and j.transport='hosted'
  and not exists(select 1 from azcade_builder.artifact_leases l where l.job_id=j.id and
   (l.expires_at>sampled and not exists(select 1 from azcade_builder.artifact_reports r where r.lease_id=l.id)
    or exists(select 1 from azcade_builder.artifact_reports r where r.lease_id=l.id
     and (r.validation_profile_id is not null or
      (r.result->>'outcome'='failed' and r.result->>'code'<>'toolchain'))))) order by j.id limit 1;
 if not found then return; end if;
 insert into azcade_builder.artifact_leases(job_id,artifact_id,worker_id,credential_hash,generation,created_at,expires_at)
 select chosen.id,chosen.artifact_id,worker,digest,coalesce(max(generation),0)+1,sampled,sampled+interval '300 seconds'
 from azcade_builder.artifact_leases where job_id=chosen.id returning * into issued;
 return next issued;
end; $$;
create or replace function azcade_builder.report_artifact(worker uuid,digest text,lease uuid,generation bigint,payload jsonb)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare bound azcade_builder.artifact_leases; prior azcade_builder.artifact_reports; hashed text; sampled timestamptz;
 authorized_profile azcade_builder.artifact_validation_profiles; profile_required boolean;
begin
 perform pg_catalog.pg_advisory_xact_lock(166,1);
 perform 1 from azcade_builder.artifact_workers w where w.id=worker for share;
 profile_required := payload->>'outcome'='passed' or
  (payload->>'outcome'='failed' and payload->>'code'='security');
 if profile_required then
  select * into authorized_profile from azcade_builder.artifact_validation_profiles p
   where p.worker_id=worker and p.credential_hash=digest for share;
 end if;
 sampled:=clock_timestamp();
 select l.* into bound from azcade_builder.artifact_leases l
  join azcade_builder.artifact_jobs j on j.id=l.job_id and j.artifact_id=l.artifact_id
  where l.id=lease and j.transport='hosted';
 perform 1 from azcade_builder.artifact_workers w where w.id=worker and w.credential_hash=digest
  and w.revoked_at is null and w.created_at<=sampled and w.expires_at>sampled and 'validate'=any(w.scopes) for share;
 if not found or bound.id is null or bound.worker_id<>worker or bound.credential_hash<>digest then
  raise exception using errcode='28000',message='WORKER_UNAUTHORIZED'; end if;
 if generation is null or bound.generation<>generation or bound.expires_at<=sampled or exists(
  select 1 from azcade_builder.artifact_leases l where l.job_id=bound.job_id and l.generation>bound.generation)
 then raise exception using errcode='P0001',message='CONFLICT'; end if;
 if payload is null or jsonb_typeof(payload)<>'object' or pg_column_size(payload)>4096
  or payload->>'outcome' is null or payload->>'outcome' not in ('passed','failed','retryable') then
  raise exception using errcode='23514',message='Invalid report'; end if;
 if payload->>'outcome'='passed' then
  if (payload - array['outcome','byteLength','sha256','packageName','versionName','versionCode','signingCertificateSha256','validationProfileId'])<>'{}'::jsonb
   or exists(select 1 from jsonb_each(payload) v where v.value='null'::jsonb)
   or not payload ?& array['byteLength','sha256','packageName','versionName','versionCode','signingCertificateSha256','validationProfileId']
   or jsonb_typeof(payload->'validationProfileId')<>'string'
   or payload->>'validationProfileId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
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
   or payload->>'code' not in ('size','digest','apk','signature','security','toolchain')
   or (payload->>'outcome'='failed' and payload->>'code'='toolchain')
   or (payload->>'outcome'='retryable' and payload->>'code'='security') then
   raise exception using errcode='23514',message='Invalid failure'; end if;
 end if;
 if profile_required and (
  authorized_profile.id is null or authorized_profile.revoked_at is not null
  or (payload->>'outcome'='passed' and payload->>'validationProfileId'<>authorized_profile.id::text)
  or authorized_profile.created_at>sampled or authorized_profile.expires_at<=sampled
  or authorized_profile.officially_verified_at not between sampled-interval '24 hours' and sampled
  or authorized_profile.daily_published_at not between sampled-interval '72 hours' and sampled
  or exists (select 1 from azcade_builder.artifact_workers w where w.id=worker
   and authorized_profile.expires_at>w.expires_at)
 ) then raise exception using errcode='28000',message='PROFILE_UNAUTHORIZED'; end if;
 hashed:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
 select * into prior from azcade_builder.artifact_reports r where r.lease_id=lease;
 if found then
  if prior.result_hash<>hashed or prior.validation_profile_id is distinct from authorized_profile.id then raise exception using errcode='P0001',message='CONFLICT'; end if;
  return prior.result;
 end if;
 insert into azcade_builder.artifact_reports(lease_id,result_hash,result,validation_profile_id)
 values(lease,hashed,payload,authorized_profile.id);
 return payload;
end; $$;
commit;
