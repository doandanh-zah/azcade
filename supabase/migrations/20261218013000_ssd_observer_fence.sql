begin;

-- Only a connected database owner may record a previously approved local
-- operator/host binding. Opaque references do not authenticate a client,
-- attest a host, or establish native writer/descriptor closure.
create table azcade_builder.ssd_observer_bindings (
 id uuid primary key default gen_random_uuid(),
 operator_id uuid not null,
 host_reference uuid not null,
 volume_reference uuid not null,
 policy_version bigint not null check (policy_version between 1 and 9007199254740991),
 profile_reference uuid not null,
 created_at timestamptz not null,
 expires_at timestamptz not null,
 revoked_at timestamptz,
 check (isfinite(created_at) and isfinite(expires_at) and expires_at>created_at),
 check (revoked_at is null or (isfinite(revoked_at) and revoked_at>=created_at))
);

create table azcade_builder.ssd_observer_fences (
 intent_id uuid not null references azcade_builder.ssd_pending_attachments(intent_id),
 generation bigint not null check (generation between 1 and 9007199254740991),
 binding_id uuid not null references azcade_builder.ssd_observer_bindings(id),
 artifact_id uuid not null references azcade_builder.artifacts(id),
 job_id uuid not null references azcade_builder.artifact_jobs(id),
 created_at timestamptz not null,
 expires_at timestamptz not null,
 primary key (intent_id,generation),
 -- Prior writer closure is a separate boundary. Expiry/revocation never
 -- enables a replacement generation by itself.
 unique (intent_id),
 check (isfinite(created_at) and isfinite(expires_at) and expires_at>created_at)
);
create trigger guard_ssd_observer_fences before update or delete on azcade_builder.ssd_observer_fences
 for each row execute function azcade_builder.guard_game_record();
alter table azcade_builder.ssd_observer_bindings enable row level security;
alter table azcade_builder.ssd_observer_fences enable row level security;
revoke all on azcade_builder.ssd_observer_bindings,azcade_builder.ssd_observer_fences
 from public,anon,authenticated,service_role;

create function azcade_builder.provision_ssd_observer(
 operator uuid,host uuid,volume uuid,policy bigint,profile uuid,expiry timestamptz
) returns uuid language plpgsql security invoker set search_path='' as $$
declare sampled timestamptz:=clock_timestamp(); approved uuid;
begin
 if operator is null or host is null or volume is null or profile is null
  or policy is null or policy not between 1 and 9007199254740991
  or expiry is null or not isfinite(expiry) or expiry<=sampled then
  raise exception using errcode='23514',message='Invalid SSD observer binding';
 end if;
 insert into azcade_builder.ssd_observer_bindings(
  operator_id,host_reference,volume_reference,policy_version,profile_reference,created_at,expires_at
 ) values(operator,host,volume,policy,profile,sampled,expiry) returning id into approved;
 return approved;
end; $$;

create function azcade_builder.revoke_ssd_observer(binding uuid)
 returns void language plpgsql security invoker set search_path='' as $$
declare approved azcade_builder.ssd_observer_bindings;
begin
 select b.* into approved from azcade_builder.ssd_observer_bindings b where b.id=binding for update;
 if not found then raise exception using errcode='28000',message='OBSERVER_UNAUTHORIZED'; end if;
 if approved.revoked_at is null then
  update azcade_builder.ssd_observer_bindings b
   set revoked_at=greatest(clock_timestamp(),approved.created_at) where b.id=binding;
 end if;
end; $$;

-- Callers retain shared-policy, attachment, quota and binding locks until
-- commit. The DB owner supplies host and profile from its trusted context.
create function azcade_builder.lock_ssd_observer_context(binding uuid,intake uuid,host uuid,profile uuid)
 returns table(artifact_id uuid,job_id uuid,binding_expiry timestamptz)
 language plpgsql security invoker set search_path='' as $$
declare
 command azcade_builder.ssd_intake_intents;
 draft azcade_builder.revisions;
 reserved azcade_builder.ssd_artifact_charges;
 approved azcade_builder.ssd_observer_bindings;
 current_draft uuid;
 attached_artifact uuid;
 attached_job uuid;
 sampled timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE';
 end if;
 perform 1 from azcade_builder.artifact_policy where id for update;
 if not found then raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
 select i.* into command from azcade_builder.ssd_intake_intents i where i.id=intake;
 if not found then raise exception using errcode='28000',message='OBSERVER_UNAUTHORIZED'; end if;
 perform 1 from azcade_builder.identities where id=command.owner_id for update;
 select g.draft_revision_id into current_draft from azcade_builder.games g
  where g.id=command.game_id and g.owner_id=command.owner_id for update;
 select r.* into draft from azcade_builder.revisions r
  where r.id=command.revision_id and r.game_id=command.game_id for update;
 if not found or current_draft is distinct from command.revision_id
  or draft.review_state<>'draft' or draft.submitted_at is not null then
  raise exception using errcode='P0001',message='CONFLICT';
 end if;
 select c.* into reserved from azcade_builder.ssd_artifact_charges c where c.id=intake for update;
 if not found or reserved.closed_at is not null or reserved.owner_id<>command.owner_id
  or reserved.slot_cap<>command.declared_bytes or reserved.staging_charge<>command.declared_bytes
  or reserved.final_charge<>command.declared_bytes then
  raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE';
 end if;
 select a.id,j.id into attached_artifact,attached_job
  from azcade_builder.ssd_pending_attachments p
  join azcade_builder.artifacts a on a.ssd_intent_id=p.intent_id
  join azcade_builder.artifact_jobs j on j.artifact_id=a.id and j.transport='ssd'
  where p.intent_id=intake and a.id=draft.artifact_reference
   and a.transport='ssd' and a.status='pending' and j.status='pending';
 if not found then raise exception using errcode='P0001',message='CONFLICT'; end if;

 select b.* into approved from azcade_builder.ssd_observer_bindings b where b.id=binding for share;
 sampled:=clock_timestamp();
 if not found or approved.revoked_at is not null or approved.created_at>sampled or approved.expires_at<=sampled
  or approved.operator_id<>command.operator_id or approved.host_reference is distinct from host
  or approved.profile_reference is distinct from profile or approved.volume_reference<>command.volume_reference
  or approved.policy_version<>command.policy_version then
  raise exception using errcode='28000',message='OBSERVER_UNAUTHORIZED';
 end if;
 return query select attached_artifact,attached_job,approved.expires_at;
end; $$;

create function azcade_builder.claim_ssd_observer_fence(
 binding uuid,intake uuid,host uuid,profile uuid,expiry timestamptz
) returns bigint language plpgsql security invoker set search_path='' as $$
declare context record; sampled timestamptz;
begin
 select * into strict context from azcade_builder.lock_ssd_observer_context(binding,intake,host,profile);
 sampled:=clock_timestamp();
 if expiry is null or not isfinite(expiry) or expiry<=sampled or expiry>context.binding_expiry then
  raise exception using errcode='23514',message='Invalid SSD observer fence expiry';
 end if;
 if exists(select 1 from azcade_builder.ssd_observer_fences f where f.intent_id=intake) then
  raise exception using errcode='P0001',message='CONFLICT';
 end if;
 insert into azcade_builder.ssd_observer_fences(
  intent_id,generation,binding_id,artifact_id,job_id,created_at,expires_at
 ) values(intake,1,binding,context.artifact_id,context.job_id,sampled,expiry);
 return 1;
end; $$;

-- Future observation must call this in the same transaction as its write,
-- while the approved native observer holds the guard and read-only descriptor.
-- This check alone provides no filesystem or readiness evidence.
create function azcade_builder.check_ssd_observer_fence(
 binding uuid,intake uuid,host uuid,profile uuid,expected_generation bigint
) returns void language plpgsql security invoker set search_path='' as $$
declare context record; sampled timestamptz;
begin
 select * into strict context from azcade_builder.lock_ssd_observer_context(binding,intake,host,profile);
 sampled:=clock_timestamp();
 perform 1 from azcade_builder.ssd_observer_fences f where f.intent_id=intake
  and f.generation=expected_generation and f.binding_id=binding
  and f.artifact_id=context.artifact_id and f.job_id=context.job_id
  and f.created_at<=sampled and f.expires_at>sampled and context.binding_expiry>sampled;
 if not found then raise exception using errcode='28000',message='OBSERVER_UNAUTHORIZED'; end if;
end; $$;

revoke all on function azcade_builder.provision_ssd_observer(uuid,uuid,uuid,bigint,uuid,timestamptz),
 azcade_builder.revoke_ssd_observer(uuid),
 azcade_builder.lock_ssd_observer_context(uuid,uuid,uuid,uuid),
 azcade_builder.claim_ssd_observer_fence(uuid,uuid,uuid,uuid,timestamptz),
 azcade_builder.check_ssd_observer_fence(uuid,uuid,uuid,uuid,bigint)
 from public,anon,authenticated,service_role;

commit;
