begin;

-- Append-only record of an observed, fenced SSD snapshot. Only a connected
-- database owner may record an observation; recording advances the draft
-- revision ETag once without transitioning artifact/job status or quota.
create table azcade_builder.ssd_snapshot_observations (
 intent_id uuid primary key references azcade_builder.ssd_observer_fences(intent_id),
 generation bigint not null check (generation between 1 and 9007199254740991),
 binding_id uuid not null references azcade_builder.ssd_observer_bindings(id),
 artifact_id uuid not null unique references azcade_builder.artifacts(id),
 job_id uuid not null unique references azcade_builder.artifact_jobs(id),
 volume_reference uuid not null,
 inode bigint not null check (inode >= 0),
 sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
 observed_bytes bigint not null check (observed_bytes between 1 and 134217728),
 revision_version bigint not null check (revision_version between 3 and 9007199254740991),
 observed_at timestamptz not null check (isfinite(observed_at)),
 foreign key (intent_id,generation)
  references azcade_builder.ssd_observer_fences(intent_id,generation)
);
create trigger guard_ssd_snapshot_observations before update or delete
 on azcade_builder.ssd_snapshot_observations
 for each row execute function azcade_builder.guard_game_record();
alter table azcade_builder.ssd_snapshot_observations enable row level security;
revoke all on azcade_builder.ssd_snapshot_observations
 from public,anon,authenticated,service_role;

-- Atomic DB-owner-only observation primitive. Validates the active observer
-- fence in the same READ COMMITTED transaction (preserving canonical lock
-- order), binds volume, inode, SHA-256 and observed byte size against the
-- reserved intent and unresolved charge, records the observation once, and
-- advances the draft revision ETag exactly once.
create function azcade_builder.record_ssd_snapshot_observation(
 binding uuid,
 intake uuid,
 host uuid,
 profile uuid,
 expected_generation bigint,
 p_volume uuid,
 p_inode bigint,
 p_sha256 text,
 p_observed_bytes bigint
) returns table(
 artifact_id uuid,
 job_id uuid,
 revision_version bigint,
 observed_at timestamptz
) language plpgsql security invoker set search_path='' as $$
declare
 command azcade_builder.ssd_intake_intents;
 reserved azcade_builder.ssd_artifact_charges;
 fence azcade_builder.ssd_observer_fences;
 draft azcade_builder.revisions;
 new_version bigint;
 sampled timestamptz;
begin
 perform azcade_builder.check_ssd_observer_fence(
  binding,intake,host,profile,expected_generation
 );

 if exists(
  select 1 from azcade_builder.ssd_snapshot_observations o where o.intent_id=intake
 ) then
  raise exception using errcode='P0001',message='CONFLICT';
 end if;

 if p_volume is null or p_inode is null or p_inode<0
  or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
  or p_observed_bytes is null or p_observed_bytes not between 1 and 134217728
 then
  raise exception using errcode='23514',message='Invalid SSD snapshot observation';
 end if;

 select i.* into strict command from azcade_builder.ssd_intake_intents i where i.id=intake;
 select c.* into strict reserved from azcade_builder.ssd_artifact_charges c where c.id=intake;
 select f.* into strict fence from azcade_builder.ssd_observer_fences f
  where f.intent_id=intake and f.generation=expected_generation;
 select r.* into strict draft from azcade_builder.revisions r
  where r.id=command.revision_id and r.game_id=command.game_id;

 if p_volume<>command.volume_reference
  or p_sha256<>command.declared_sha256
  or p_observed_bytes<>command.declared_bytes
  or p_observed_bytes<>reserved.slot_cap
  or reserved.closed_at is not null
  or reserved.staging_charge<>p_observed_bytes
  or reserved.final_charge<>p_observed_bytes
 then
  raise exception using errcode='23514',message='SSD snapshot observation mismatch';
 end if;

 if draft.version>=9007199254740991 then
  raise exception using errcode='P0001',message='CONFLICT';
 end if;

 sampled:=clock_timestamp();
 if sampled>=fence.expires_at then
  raise exception using errcode='28000',message='OBSERVER_UNAUTHORIZED';
 end if;

 update azcade_builder.revisions r
  set version=r.version+1
  where r.id=draft.id
  returning r.version into new_version;

 insert into azcade_builder.ssd_snapshot_observations(
  intent_id,generation,binding_id,artifact_id,job_id,
  volume_reference,inode,sha256,observed_bytes,revision_version,observed_at
 ) values(
  intake,expected_generation,binding,fence.artifact_id,fence.job_id,
  p_volume,p_inode,p_sha256,p_observed_bytes,new_version,sampled
 );

 return query select fence.artifact_id,fence.job_id,new_version,sampled;
end; $$;

revoke all on function azcade_builder.record_ssd_snapshot_observation(
 uuid,uuid,uuid,uuid,bigint,uuid,bigint,text,bigint
) from public,anon,authenticated,service_role;

commit;
