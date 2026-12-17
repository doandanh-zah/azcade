begin;

-- A private receipt proves the attachment and version were committed together.
create table azcade_builder.ssd_pending_attachments (
 intent_id uuid primary key references azcade_builder.ssd_intake_intents(id),
 revision_version bigint not null check (revision_version between 2 and 9007199254740991)
);
alter table azcade_builder.ssd_pending_attachments enable row level security;
revoke all on azcade_builder.ssd_pending_attachments from public,anon,authenticated,service_role;
create trigger guard_ssd_pending_attachments before update or delete
 on azcade_builder.ssd_pending_attachments for each row execute function azcade_builder.guard_game_record();

-- Only the database owner can invoke this inactive primitive. A future adapter
-- must establish current operator authorization and trusted host preflight.
create function azcade_builder.attach_ssd_pending_artifact(operator uuid, intake uuid)
 returns table(artifact_id uuid,job_id uuid,revision_version bigint)
 language plpgsql security invoker set search_path='' as $$
declare
 command azcade_builder.ssd_intake_intents;
 current_draft uuid;
 draft azcade_builder.revisions;
 reserved azcade_builder.ssd_artifact_charges;
 attached_version bigint;
 new_artifact uuid;
 new_job uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE';
 end if;
 perform 1 from azcade_builder.artifact_policy where id for update;
 if not found then raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
 select i.* into command from azcade_builder.ssd_intake_intents i
  where i.id=intake and i.operator_id=operator;
 if not found then raise exception using errcode='28000',message='INTAKE_UNAUTHORIZED'; end if;
 perform 1 from azcade_builder.identities where id=command.owner_id for update;
 select g.draft_revision_id into current_draft from azcade_builder.games g
  where g.id=command.game_id and g.owner_id=command.owner_id for update;
 if not found then raise exception using errcode='28000',message='INTAKE_UNAUTHORIZED'; end if;
 select r.* into draft from azcade_builder.revisions r
  where r.id=command.revision_id and r.game_id=command.game_id for update;
 if not found then raise exception using errcode='28000',message='INTAKE_UNAUTHORIZED'; end if;
 select c.* into reserved from azcade_builder.ssd_artifact_charges c where c.id=intake for update;
 if not found or reserved.closed_at is not null or reserved.owner_id<>command.owner_id
  or reserved.slot_cap<>command.declared_bytes or reserved.staging_charge<>command.declared_bytes
  or reserved.final_charge<>command.declared_bytes then
  raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE';
 end if;

 select p.revision_version into attached_version from azcade_builder.ssd_pending_attachments p
  where p.intent_id=intake;
 if found then
  select a.id,j.id into strict new_artifact,new_job from azcade_builder.artifacts a
   join azcade_builder.artifact_jobs j on j.artifact_id=a.id and j.transport=a.transport
   where a.ssd_intent_id=intake;
  return query select new_artifact,new_job,attached_version;
  return;
 end if;

 if current_draft is distinct from command.revision_id or draft.submitted_at is not null
  or draft.review_state<>'draft' or draft.version<>command.expected_version
  or draft.version>=9007199254740991 then
  raise exception using errcode='P0001',message='CONFLICT';
 end if;
 insert into azcade_builder.artifacts(ssd_intent_id,game_id,revision_id)
  values(intake,command.game_id,command.revision_id) returning id into new_artifact;
 insert into azcade_builder.artifact_jobs(artifact_id,transport)
  values(new_artifact,'ssd') returning id into new_job;
 update azcade_builder.revisions r set artifact_reference=new_artifact,version=r.version+1
  where r.id=draft.id returning r.version into attached_version;
 insert into azcade_builder.ssd_pending_attachments(intent_id,revision_version)
  values(intake,attached_version);
 return query select new_artifact,new_job,attached_version;
end; $$;
revoke all on function azcade_builder.attach_ssd_pending_artifact(uuid,uuid)
 from public,anon,authenticated,service_role;

commit;
