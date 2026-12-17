begin;

-- Dormant accounting only. A later authorized command must own all mutations.
create table azcade_builder.ssd_artifact_charges (
 id uuid primary key,
 owner_id uuid not null references azcade_builder.identities(id),
 slot_cap bigint not null check (slot_cap between 1 and 134217728),
 staging_charge bigint not null check (staging_charge between 0 and slot_cap),
 final_charge bigint not null check (final_charge between 0 and slot_cap),
 closed_at timestamptz,
 check (closed_at is not null or (staging_charge = slot_cap and final_charge = slot_cap)),
 check (closed_at is null or isfinite(closed_at))
);
alter table azcade_builder.ssd_artifact_charges enable row level security;
revoke all on azcade_builder.ssd_artifact_charges from public,anon,authenticated,service_role;
grant select(owner_id,staging_charge,final_charge,closed_at)
 on azcade_builder.ssd_artifact_charges to service_role;
create policy read_ssd_artifact_charges on azcade_builder.ssd_artifact_charges
 for select to service_role using (true);

-- Admission callers already hold the policy row lock. Keep retained bytes and
-- active work distinct so closure never implies that storage has been freed.
create function azcade_builder.artifact_quota_usage(actor uuid, sampled_at timestamptz)
 returns table (
  owner_bytes numeric, global_bytes numeric, owner_hosted_active bigint,
  hosted_active bigint, local_active bigint, probe_active bigint
 )
 language sql security invoker set search_path='' as $$
 select hosted.owner_bytes+local.owner_bytes, hosted.bytes+local.bytes+probes.bytes,
  hosted.owner_active, hosted.active, local.active, probes.active
 from (
  select coalesce(sum(u.staging_charge+u.copy_charge) filter (where u.owner_id=actor),0) as owner_bytes,
   coalesce(sum(u.staging_charge+u.copy_charge),0) as bytes,
   count(*) filter (where u.owner_id=actor and (u.expires_at>sampled_at or u.copy_unresolved)) as owner_active,
   count(*) filter (where u.expires_at>sampled_at or u.copy_unresolved) as active
  from azcade_builder.artifact_uploads u
 ) hosted cross join (
  select coalesce(sum(s.staging_charge+s.final_charge) filter (where s.owner_id=actor),0) as owner_bytes,
   coalesce(sum(s.staging_charge+s.final_charge),0) as bytes,
   count(*) filter (where s.closed_at is null) as active
  from azcade_builder.ssd_artifact_charges s
 ) local cross join (
  select coalesce(sum(p.charge),0) as bytes,
   count(*) filter (where p.claimed_at is not null and (p.evidence is null or
    (p.evidence->>'outcome'='unknown' and c.probe_id is null))) as active
  from azcade_builder.storage_probes p
  left join azcade_builder.storage_probe_closures c on c.probe_id=p.id
 ) probes;
$$;
revoke all on function azcade_builder.artifact_quota_usage(uuid,timestamptz)
 from public,anon,authenticated,service_role;
grant execute on function azcade_builder.artifact_quota_usage(uuid,timestamptz) to service_role;

-- Quota precondition only. No operator role, durable command, write authority
-- or activation is created. The command that calls this must reserve 2B in
-- the same transaction after separately checking identity and preflight.
create function azcade_builder.check_ssd_artifact_quota(actor uuid, byte_length bigint)
 returns void language plpgsql security invoker set search_path='' as $$
declare usage record;
begin
 if actor is null or byte_length is null or byte_length not between 1 and 134217728 then
  raise exception using errcode='23514',message='Invalid SSD quota input';
 end if;
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE';
 end if;
 perform 1 from azcade_builder.artifact_policy where id for update;
 if not found then raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
 select * into strict usage from azcade_builder.artifact_quota_usage(actor,clock_timestamp());
 if usage.hosted_active>0 or usage.local_active>0 or usage.probe_active>0
  or usage.owner_bytes+2*byte_length>805306368 or usage.global_bytes+2*byte_length>1073741824
 then raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
end; $$;
revoke all on function azcade_builder.check_ssd_artifact_quota(uuid,bigint)
 from public,anon,authenticated,service_role;

create or replace function azcade_builder.claim_storage_probe(job uuid,digest text)
 returns azcade_builder.storage_probes language plpgsql security invoker set search_path='' as $$
declare selected azcade_builder.storage_probes; worker uuid; usage record;
begin
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE';
 end if;
 perform 1 from azcade_builder.artifact_policy where id and not enabled for update;
 if not found then raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
 select id into worker from azcade_builder.artifact_workers where credential_hash=digest
  and revoked_at is null and expires_at>clock_timestamp() and 'probe'=any(scopes);
 if worker is null then raise exception using errcode='28000',message='WORKER_UNAUTHORIZED'; end if;
 select * into selected from azcade_builder.storage_probes where id=job for update;
 select * into strict usage from azcade_builder.artifact_quota_usage(null,clock_timestamp());
 if selected.id is null or selected.claimed_at is not null
  or usage.probe_active>0 or usage.local_active>0
 then raise exception using errcode='P0001',message='CONFLICT'; end if;
 if usage.global_bytes+2*(selected.cap_bytes+1)>536870912 then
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
  usage record;
  upload_id uuid := gen_random_uuid();
  sampled_at timestamptz;
begin
  if current_setting('transaction_isolation')<>'read committed' then
    raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE';
  end if;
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
  select * into strict usage from azcade_builder.artifact_quota_usage(actor,sampled_at);
  if usage.probe_active>0 or usage.local_active>0
    or usage.owner_bytes + 2 * policy.enforced_cap > 314572800
    or usage.global_bytes + 2 * policy.enforced_cap > 536870912 or usage.owner_hosted_active >= 3 then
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
