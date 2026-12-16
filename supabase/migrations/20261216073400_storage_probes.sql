begin;
-- Operator provisions fixed jobs. Charges persist until a reviewed cleanup path.
create table azcade_builder.storage_probes (
 id uuid primary key default gen_random_uuid(),
 project_ref text not null check(project_ref='tcqqicjicarycfwxbpks'),
 bucket text not null check(bucket='azcade-private-apk-dev'),
 cap_bytes bigint not null check(cap_bytes between 1 and 52428800),
 object_b uuid not null unique default gen_random_uuid(),
 object_over uuid not null unique default gen_random_uuid(),
 worker_id uuid references azcade_builder.artifact_workers(id),
 credential_hash text check(credential_hash ~ '^[0-9a-f]{64}$'),
 claimed_at timestamptz,
 charge bigint not null default 0,
 evidence jsonb,
 recorded_at timestamptz,
 check(object_b<>object_over),
 check((claimed_at is null and worker_id is null and credential_hash is null and charge=0)
  or (claimed_at is not null and worker_id is not null and credential_hash is not null
   and charge=2*(cap_bytes+1))),
 check((evidence is null)=(recorded_at is null))
);
create function azcade_builder.guard_storage_probe() returns trigger language plpgsql
security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Immutable probe'; end if;
 if (to_jsonb(new)-array['worker_id','credential_hash','claimed_at','charge','evidence','recorded_at'])
  is distinct from (to_jsonb(old)-array['worker_id','credential_hash','claimed_at','charge','evidence','recorded_at'])
 then raise exception 'Immutable probe identity'; end if;
 if old.claimed_at is not null and
  (new.worker_id,new.credential_hash,new.claimed_at,new.charge) is distinct from
  (old.worker_id,old.credential_hash,old.claimed_at,old.charge)
 then raise exception 'Immutable probe claim'; end if;
 if old.evidence is not null or (old.claimed_at is null and new.evidence is not null)
 then raise exception 'Immutable probe evidence'; end if;
 if new.evidence is not null and (
  jsonb_typeof(new.evidence)<>'object' or pg_column_size(new.evidence)>2048
  or not new.evidence ?& array['outcome','observedCap','statusB','bytesB','statusOver','bytesOver']
  or new.evidence-array['outcome','observedCap','statusB','bytesB','statusOver','bytesOver']<>'{}'::jsonb
  or coalesce(new.evidence->>'outcome','') not in ('verified','failed','unknown'))
 then raise exception 'Invalid probe evidence'; end if;
 if new.evidence is not null then
  if exists(select 1 from jsonb_each(new.evidence) v where v.key<>'outcome'
   and v.value<>'null'::jsonb and (jsonb_typeof(v.value)<>'number' or v.value::text !~ '^[0-9]+$'
    or (v.value::text)::numeric>536870912)) then raise exception 'Invalid probe measurement'; end if;
  if new.evidence->>'outcome'='verified' and (
   (new.evidence->>'observedCap')::bigint is distinct from new.cap_bytes
   or (new.evidence->>'statusB')::integer not between 200 and 299
   or (new.evidence->>'bytesB')::bigint is distinct from new.cap_bytes
   or (new.evidence->>'statusOver')::integer is distinct from 413
   or (new.evidence->>'bytesOver')::bigint is distinct from 0
   or new.evidence->>'statusB' is null)
  then raise exception 'Unverified probe'; end if;
 end if;
 return new;
end; $$;
create trigger guard_storage_probes before update or delete on azcade_builder.storage_probes
 for each row execute function azcade_builder.guard_storage_probe();
create function azcade_builder.claim_storage_probe(job uuid,digest text)
 returns azcade_builder.storage_probes language plpgsql security invoker set search_path='' as $$
declare selected azcade_builder.storage_probes; worker uuid; used bigint;
begin
 perform 1 from azcade_builder.artifact_policy where id and not enabled for update;
 if not found then raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
 select id into worker from azcade_builder.artifact_workers where credential_hash=digest
  and revoked_at is null and expires_at>clock_timestamp() and 'probe'=any(scopes);
 if worker is null then raise exception using errcode='28000',message='WORKER_UNAUTHORIZED'; end if;
 select * into selected from azcade_builder.storage_probes where id=job for update;
 if selected.id is null or selected.claimed_at is not null or exists(
  select 1 from azcade_builder.storage_probes where claimed_at is not null and (evidence is null or evidence->>'outcome'='unknown'))
 then raise exception using errcode='P0001',message='CONFLICT'; end if;
 select coalesce(sum(staging_charge+copy_charge),0) into used from azcade_builder.artifact_uploads;
 used:=used+(select coalesce(sum(charge),0) from azcade_builder.storage_probes);
 if used+2*(selected.cap_bytes+1)>536870912 then
  raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
 update azcade_builder.storage_probes set worker_id=worker,credential_hash=digest,
  claimed_at=clock_timestamp(),charge=2*(cap_bytes+1) where id=job returning * into selected;
 return selected;
end; $$;
create function azcade_builder.record_storage_probe(job uuid,digest text,payload jsonb)
 returns jsonb language plpgsql security invoker set search_path='' as $$
declare selected azcade_builder.storage_probes;
begin
 perform 1 from azcade_builder.artifact_policy where id for update;
 select * into selected from azcade_builder.storage_probes where id=job for update;
 if selected.id is null or selected.credential_hash is distinct from digest or not exists(
  select 1 from azcade_builder.artifact_workers where id=selected.worker_id
  and credential_hash=digest and revoked_at is null and expires_at>clock_timestamp() and 'probe'=any(scopes))
 then raise exception using errcode='28000',message='WORKER_UNAUTHORIZED'; end if;
 if selected.evidence is not null then
  if selected.evidence is distinct from payload then raise exception using errcode='P0001',message='CONFLICT'; end if;
  return selected.evidence;
 end if;
 if payload is null then raise exception 'Invalid probe evidence'; end if;
 update azcade_builder.storage_probes set evidence=payload,recorded_at=clock_timestamp() where id=job;
 return payload;
end; $$;
alter table azcade_builder.storage_probes enable row level security;
revoke all on azcade_builder.storage_probes from public,anon,authenticated,service_role;
grant select on azcade_builder.storage_probes to service_role;
grant update(worker_id,credential_hash,claimed_at,charge,evidence,recorded_at)
 on azcade_builder.storage_probes to service_role;
revoke all on function azcade_builder.guard_storage_probe(),azcade_builder.claim_storage_probe(uuid,text),azcade_builder.record_storage_probe(uuid,text,jsonb)
 from public,anon,authenticated;
grant execute on function azcade_builder.guard_storage_probe(),azcade_builder.claim_storage_probe(uuid,text),azcade_builder.record_storage_probe(uuid,text,jsonb) to service_role;
create or replace function azcade_builder.reserve_artifact(
  actor uuid, expected_game uuid, expected_revision uuid, byte_length bigint, sha256 text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  policy azcade_builder.artifact_policy;
  owner_bytes bigint;
  global_bytes bigint;
  active_count bigint;
  upload_id uuid := gen_random_uuid();
  sampled_at timestamptz;
begin
  -- One global lock serializes every admission; owner and game follow it.
  select * into strict policy from azcade_builder.artifact_policy where id for update;
  if not policy.enabled then
    raise exception using errcode = 'P0001', message = 'PILOT_NOT_ACTIVE';
  end if;
  perform 1 from azcade_builder.identities where id = actor for update;
  perform 1 from azcade_builder.games g join azcade_builder.revisions r
    on r.id = g.draft_revision_id and r.game_id = g.id
    where g.id = expected_game and g.owner_id = actor and r.id = expected_revision
      and r.submitted_at is null and r.review_state = 'draft' for update of g,r;
  if not found then
    raise exception using errcode = '23514', message = 'Owned current editable draft required';
  end if;
  if byte_length is null or byte_length < 1 or byte_length > policy.enforced_cap
    or sha256 is null or sha256 !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '23514', message = 'Invalid declared artifact identity';
  end if;
  sampled_at := clock_timestamp();
  select coalesce(sum(staging_charge + copy_charge),0),
    coalesce(sum(staging_charge + copy_charge) filter (where owner_id = actor),0),
    count(*) filter (where owner_id = actor and (expires_at > sampled_at or copy_unresolved))
    into global_bytes,owner_bytes,active_count from azcade_builder.artifact_uploads;
  global_bytes := global_bytes + (select coalesce(sum(charge),0) from azcade_builder.storage_probes);
  if exists(select 1 from azcade_builder.storage_probes where claimed_at is not null and (evidence is null or evidence->>'outcome'='unknown')) then
    raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE';
  end if;
  if owner_bytes + 2 * policy.enforced_cap > 314572800
    or global_bytes + 2 * policy.enforced_cap > 536870912 or active_count >= 3 then
    raise exception using errcode = 'P0001', message = 'PILOT_NOT_ACTIVE';
  end if;
  insert into azcade_builder.artifact_uploads(id,owner_id,game_id,revision_id,cap_bytes,
    declared_bytes,declared_sha256,staging_key,final_key,created_at,expires_at,staging_charge,copy_charge)
    values(upload_id,actor,expected_game,expected_revision,policy.enforced_cap,byte_length,sha256,
      'staging/' || upload_id::text,'final/' || upload_id::text,sampled_at,
      sampled_at + interval '2 hours',policy.enforced_cap,policy.enforced_cap);
  return upload_id;
end;
$$;
commit;
