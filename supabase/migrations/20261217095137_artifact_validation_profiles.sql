begin;

create table azcade_builder.artifact_validation_profiles (
 id uuid primary key default gen_random_uuid(),
 worker_id uuid not null references azcade_builder.artifact_workers(id),
 credential_hash text not null check (credential_hash ~ '^[0-9a-f]{64}$'),
 clamav_version text not null check (clamav_version = '1.5.5'),
 clamav_image_digest text not null check (
  clamav_image_digest = 'sha256:e0fd14a48dc3188cf87fd366c444492257525066d4ab37b9b6a2d4365104be80'),
 android_build_tools_version text not null check (android_build_tools_version = '37.0.0'),
 apksig_sha256 text not null check (apksig_sha256 ~ '^[0-9a-f]{64}$'),
 jdk_major integer not null check (jdk_major = 17),
 jdk_sha256 text not null check (jdk_sha256 ~ '^[0-9a-f]{64}$'),
 manifest_helper_sha256 text not null check (manifest_helper_sha256 ~ '^[0-9a-f]{64}$'),
 daily_sha256 text not null check (daily_sha256 ~ '^[0-9a-f]{64}$'),
 main_sha256 text not null check (main_sha256 ~ '^[0-9a-f]{64}$'),
 bytecode_sha256 text not null check (bytecode_sha256 ~ '^[0-9a-f]{64}$'),
 daily_version bigint not null check (daily_version between 1 and 4294967295),
 main_version bigint not null check (main_version between 1 and 4294967295),
 bytecode_version bigint not null check (bytecode_version between 1 and 4294967295),
 daily_published_at timestamptz not null,
 main_published_at timestamptz not null,
 bytecode_published_at timestamptz not null,
 officially_verified_at timestamptz not null,
 created_at timestamptz not null,
 expires_at timestamptz not null,
 revoked_at timestamptz,
 unique (worker_id,credential_hash),
 check (isfinite(daily_published_at) and isfinite(main_published_at) and isfinite(bytecode_published_at))
);

alter table azcade_builder.artifact_validation_profiles enable row level security;
revoke all on azcade_builder.artifact_validation_profiles from public,anon,authenticated,service_role;
grant select on azcade_builder.artifact_validation_profiles to service_role;
create policy read_validation_profiles on azcade_builder.artifact_validation_profiles
 for select to service_role using (true);

create function azcade_builder.guard_validation_profile()
 returns trigger language plpgsql security invoker set search_path='' as $$
declare bound azcade_builder.artifact_workers;
begin
 if tg_op='UPDATE' then
  if old.revoked_at is null and new.revoked_at>=old.created_at
   and new.revoked_at<=clock_timestamp()
   and (to_jsonb(old)-'revoked_at')=(to_jsonb(new)-'revoked_at') then return new; end if;
 elsif tg_op='INSERT' then
  select * into bound from azcade_builder.artifact_workers w where w.id=new.worker_id for share;
  new.created_at:=clock_timestamp();
  if bound.credential_hash=new.credential_hash and bound.revoked_at is null
   and 'validate'=any(bound.scopes) and bound.created_at<=new.created_at
   and new.revoked_at is null and new.expires_at>new.created_at
   and new.expires_at<=least(bound.expires_at,new.created_at+interval '24 hours')
   and new.officially_verified_at between new.created_at-interval '24 hours' and new.created_at
   and new.daily_published_at between new.created_at-interval '72 hours' and new.officially_verified_at
   and new.main_published_at<=new.officially_verified_at
   and new.bytecode_published_at<=new.officially_verified_at then return new; end if;
 end if;
 raise exception using errcode='23514',message='Invalid validation profile';
end; $$;
revoke all on function azcade_builder.guard_validation_profile() from public,anon,authenticated,service_role;
create trigger guard_validation_profile before insert or update or delete
 on azcade_builder.artifact_validation_profiles
 for each row execute function azcade_builder.guard_validation_profile();

create function azcade_builder.revoke_rotated_validation_profile()
 returns trigger language plpgsql security invoker set search_path='' as $$
begin
 update azcade_builder.artifact_validation_profiles p set revoked_at=clock_timestamp()
  where p.worker_id=old.id and p.credential_hash=old.credential_hash and p.revoked_at is null;
 return new;
end; $$;
revoke all on function azcade_builder.revoke_rotated_validation_profile() from public,anon,authenticated,service_role;
create trigger revoke_rotated_validation_profile after update of credential_hash,revoked_at
 on azcade_builder.artifact_workers for each row
 when (old.credential_hash is distinct from new.credential_hash
  or (old.revoked_at is null and new.revoked_at is not null))
 execute function azcade_builder.revoke_rotated_validation_profile();

-- Persist the profile binding for security failures without extending their wire shape.
alter table azcade_builder.artifact_reports add column validation_profile_id uuid
 references azcade_builder.artifact_validation_profiles(id);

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
 if exists(select 1 from azcade_builder.artifact_leases l where l.worker_id=worker
  and l.expires_at>sampled and not exists(select 1 from azcade_builder.artifact_reports r where r.lease_id=l.id))
 then return; end if;
 select j.* into chosen from azcade_builder.artifact_jobs j where j.status='pending'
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
 select * into bound from azcade_builder.artifact_leases l where l.id=lease;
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
