begin;
-- Operator abandonment retains all original bytes and evidence, not cleanup proof.
create table azcade_builder.storage_probe_closures (
 probe_id uuid primary key references azcade_builder.storage_probes(id),
 reason text not null check(reason='incomplete_provider_evidence'),
 closed_at timestamptz not null default clock_timestamp()
);
create trigger guard_probe_closures before update or delete on azcade_builder.storage_probe_closures
 for each row execute function azcade_builder.guard_game_record();
alter table azcade_builder.storage_probe_closures enable row level security;
revoke all on azcade_builder.storage_probe_closures from public,anon,authenticated,service_role;
grant select on azcade_builder.storage_probe_closures to service_role;
create function azcade_builder.close_incomplete_storage_probe(job uuid, closure_reason text)
 returns azcade_builder.storage_probe_closures language plpgsql security invoker set search_path='' as $$
declare selected azcade_builder.storage_probes; prior azcade_builder.storage_probe_closures;
begin
 perform 1 from azcade_builder.artifact_policy where id and not enabled for update;
 if not found then raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
 select * into selected from azcade_builder.storage_probes where id=job for update;
 if selected.id is null or selected.project_ref<>'tcqqicjicarycfwxbpks'
  or selected.bucket<>'azcade-private-apk-dev' or selected.claimed_at is null
  or selected.recorded_at is null or selected.evidence->>'outcome' is distinct from 'unknown'
 then raise exception using errcode='P0001',message='CONFLICT'; end if;
 select * into prior from azcade_builder.storage_probe_closures where probe_id=job;
 if found then
  if prior.reason is distinct from closure_reason then raise exception using errcode='P0001',message='CONFLICT'; end if;
  return prior;
 end if;
 if closure_reason is distinct from 'incomplete_provider_evidence' then
  raise exception using errcode='23514',message='Invalid closure reason'; end if;
 insert into azcade_builder.storage_probe_closures(probe_id,reason)
 values(job,closure_reason) returning * into prior;
 return prior;
end; $$;
revoke all on function azcade_builder.close_incomplete_storage_probe(uuid,text)
 from public,anon,authenticated,service_role;
create or replace function azcade_builder.claim_storage_probe(job uuid,digest text)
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
  select 1 from azcade_builder.storage_probes p where p.claimed_at is not null
   and (p.evidence is null or (p.evidence->>'outcome'='unknown' and not exists(
    select 1 from azcade_builder.storage_probe_closures c where c.probe_id=p.id))))
 then raise exception using errcode='P0001',message='CONFLICT'; end if;
 select coalesce(sum(staging_charge+copy_charge),0) into used from azcade_builder.artifact_uploads;
 used:=used+(select coalesce(sum(charge),0) from azcade_builder.storage_probes);
 if used+2*(selected.cap_bytes+1)>536870912 then
  raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
 update azcade_builder.storage_probes set worker_id=worker,credential_hash=digest,
  claimed_at=clock_timestamp(),charge=2*(cap_bytes+1) where id=job returning * into selected;
 return selected;
end; $$;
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
  if exists(select 1 from azcade_builder.storage_probes p where p.claimed_at is not null
   and (p.evidence is null or (p.evidence->>'outcome'='unknown' and not exists(
    select 1 from azcade_builder.storage_probe_closures c where c.probe_id=p.id)))) then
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
