begin;

create table azcade_builder.ssd_intake_intents (
 id uuid primary key references azcade_builder.ssd_artifact_charges(id),
 operator_id uuid not null,
 operation_key text not null check (operation_key ~ '^[A-Za-z0-9._~-]{1,128}$'),
 owner_id uuid not null references azcade_builder.identities(id),
 game_id uuid not null,
 revision_id uuid not null unique,
 expected_version bigint not null check (expected_version between 1 and 9007199254740991),
 source_reference uuid not null,
 consent_reference uuid not null,
 policy_version bigint not null check (policy_version between 1 and 9007199254740991),
 volume_reference uuid not null,
 declared_bytes bigint not null check (declared_bytes between 1 and 134217728),
 declared_sha256 text not null check (declared_sha256 ~ '^[0-9a-f]{64}$'),
 fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default clock_timestamp(),
 unique (operator_id,operation_key),
 foreign key (game_id,revision_id) references azcade_builder.revisions(game_id,id)
);
alter table azcade_builder.ssd_intake_intents enable row level security;
revoke all on azcade_builder.ssd_intake_intents from public,anon,authenticated,service_role;
create trigger guard_ssd_intake_intents before update or delete
 on azcade_builder.ssd_intake_intents for each row execute function azcade_builder.guard_game_record();

-- Private ledger primitive. An externally authenticated operator, approved
-- policy and host/consent evidence still require a separately reviewed adapter.
create function azcade_builder.allocate_ssd_intake(
 operator uuid, request_key text, actor uuid, expected_game uuid,
 expected_revision uuid, draft_version bigint, source_id uuid, consent_id uuid,
 intake_policy_version bigint, volume_id uuid, byte_length bigint, sha256_digest text
) returns table (intake_id uuid, reserved_bytes bigint, created_at timestamptz)
 language plpgsql security invoker set search_path='' as $$
declare
 draft azcade_builder.revisions;
 current_draft uuid;
 recorded azcade_builder.ssd_intake_intents;
 request_fingerprint text;
 new_intake uuid;
begin
 if operator is null or request_key is null or request_key !~ '^[A-Za-z0-9._~-]{1,128}$'
  or actor is null or expected_game is null or expected_revision is null
  or draft_version is null or draft_version not between 1 and 9007199254740991
  or source_id is null or consent_id is null or volume_id is null
  or intake_policy_version is null or intake_policy_version not between 1 and 9007199254740991
  or byte_length is null or byte_length not between 1 and 134217728
  or sha256_digest is null or sha256_digest !~ '^[0-9a-f]{64}$'
 then raise exception using errcode='23514',message='Invalid SSD intake identity'; end if;
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE';
 end if;

 perform 1 from azcade_builder.artifact_policy where id for update;
 if not found then raise exception using errcode='P0001',message='PILOT_NOT_ACTIVE'; end if;
 perform 1 from azcade_builder.identities where id=actor for update;
 select g.draft_revision_id into current_draft from azcade_builder.games g
  where g.id=expected_game and g.owner_id=actor for update;
 if not found then raise exception using errcode='23514',message='Owned game required'; end if;
 select r.* into draft from azcade_builder.revisions r
  where r.id=expected_revision and r.game_id=expected_game for update;
 if not found then raise exception using errcode='23514',message='Owned revision required'; end if;

 request_fingerprint:=encode(sha256(convert_to(jsonb_build_array(
  actor,expected_game,expected_revision,draft_version,source_id,consent_id,
  intake_policy_version,volume_id,byte_length,sha256_digest)::text,'UTF8')),'hex');
 select i.* into recorded from azcade_builder.ssd_intake_intents i
  where i.operator_id=operator and i.operation_key=request_key;
 if found then
  if recorded.fingerprint<>request_fingerprint then
   raise exception using errcode='P0001',message='CONFLICT';
  end if;
  return query select recorded.id,2*recorded.declared_bytes,recorded.created_at;
  return;
 end if;

 if current_draft is distinct from expected_revision or draft.submitted_at is not null
  or draft.review_state<>'draft' or draft.version<>draft_version
 then raise exception using errcode='P0001',message='CONFLICT'; end if;
 if exists(select 1 from azcade_builder.ssd_intake_intents i where i.revision_id=expected_revision) then
  raise exception using errcode='P0001',message='CONFLICT';
 end if;
 perform azcade_builder.check_ssd_artifact_quota(actor,byte_length);

 new_intake:=gen_random_uuid();
 insert into azcade_builder.ssd_artifact_charges(id,owner_id,slot_cap,staging_charge,final_charge)
  values(new_intake,actor,byte_length,byte_length,byte_length);
 insert into azcade_builder.ssd_intake_intents(
  id,operator_id,operation_key,owner_id,game_id,revision_id,expected_version,source_reference,
  consent_reference,policy_version,volume_reference,declared_bytes,declared_sha256,fingerprint
 ) values(new_intake,operator,request_key,actor,expected_game,expected_revision,draft_version,source_id,
  consent_id,intake_policy_version,volume_id,byte_length,sha256_digest,request_fingerprint)
 returning * into recorded;
 return query select recorded.id,2*recorded.declared_bytes,recorded.created_at;
end; $$;
revoke all on function azcade_builder.allocate_ssd_intake(uuid,text,uuid,uuid,uuid,bigint,uuid,uuid,bigint,uuid,bigint,text)
 from public,anon,authenticated,service_role;

commit;
