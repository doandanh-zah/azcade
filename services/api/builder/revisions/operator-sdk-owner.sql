-- One-time issue550 operator procedure, never invoked by the API.
-- The reviewed runner binds private JSON to transaction-local azcade.issue550_input.
begin;
set local transaction isolation level read committed;
set local lock_timeout='5s';
set local statement_timeout='30s';
create temporary table issue550_result(status text,revision_version bigint,asset_ids jsonb) on commit drop;
do $operator$
declare
 m jsonb:=nullif(current_setting('azcade.issue550_input',true),'')::jsonb;
 g azcade_builder.games; r azcade_builder.revisions; s azcade_builder.sessions;
 receipt azcade_builder.game_operations; asset azcade_builder.approved_assets;
 original_guard text; original_body text; original_properties jsonb; manifest_hash text; previous_owner uuid;
 target uuid; session_id uuid; item jsonb; ids jsonb:='[]'; new_id uuid;
 op_route constant text:='OPERATOR /issues/550/sdk-v2-owner';
 operation_key constant text:='sdk-v2-owner-transfer-v1';
 game_id constant uuid:='ec87f9d6-18af-4d77-acca-3750620eb903';
 revision_id constant uuid:='cde8dd7d-0a30-4461-ac50-ffb8d5b0b970';
 initial_metadata constant jsonb:='{"name":"AZCADE SDK Verification","description":"","maker":null,"category":null,"themeKey":null,"icon":null,"keyArt":null,"screenshots":[]}';
 media constant jsonb:='[{"kind":"icon","assetId":"cd1bc2cb-908f-4206-a50c-2086d8c4d451","url":"https://azcade.fun/assets/games/sdk-target-verification/v2/icon-8078de3475909a649c6666953a3f3d1ea3d8590e18c8b0962f0aab24642f8ce7.png"},{"kind":"keyArt","assetId":"55c0213c-2611-42b5-b3e7-7e223d819c6c","url":"https://azcade.fun/assets/games/sdk-target-verification/v2/key-art-fe49148d97951031da5b3c0d9aeef90a88cb5b69ef7547c84c97667c5dd46cab.png"},{"kind":"screenshot","assetId":"45607ebe-8d76-4e8a-8fb1-6a3ecb860b86","url":"https://azcade.fun/assets/games/sdk-target-verification/v2/screenshot-83e0f91f5fd7dee4ffa67ac757eb0da20bf55786da2ffe21778148baed4ffc72.png"}]';
begin
 if current_user not in ('postgres','supabase_admin') or current_setting('session_replication_role')<>'origin'
 then raise exception 'Origin-context operator role required'; end if;
 if m is null or jsonb_typeof(m)<>'object'
  or not(m ?& array['status','projectRef','gameId','revisionId','apkSha256','sourceOwnerId','targetOwnerId','targetSessionId','targetWalletSha256','targetSessionIssuedAt','authorizationProofSha256','walletReadbackProofSha256'])
  or m-array['status','projectRef','gameId','revisionId','apkSha256','sourceOwnerId','targetOwnerId','targetSessionId','targetWalletSha256','targetSessionIssuedAt','authorizationProofSha256','walletReadbackProofSha256']<>'{}'::jsonb
  or m->>'status' is distinct from 'APPROVED_FOR_OWNER_TRANSFER'
  or m->>'projectRef' is distinct from 'tcqqicjicarycfwxbpks'
  or m->>'gameId' is distinct from game_id::text or m->>'revisionId' is distinct from revision_id::text
  or m->>'apkSha256' is distinct from '0e103ffa947f7c4b41de71a2a26bec3d3726a1030313db33fb1362783b5691c7'
  or coalesce(m->>'targetWalletSha256','') !~ '^[a-f0-9]{64}$'
  or coalesce(m->>'authorizationProofSha256','') !~ '^[a-f0-9]{64}$'
  or coalesce(m->>'walletReadbackProofSha256','') !~ '^[a-f0-9]{64}$'
 then raise exception 'Exact approved private input required'; end if;
 previous_owner:=(m->>'sourceOwnerId')::uuid; target:=(m->>'targetOwnerId')::uuid;
 session_id:=(m->>'targetSessionId')::uuid;
 if previous_owner is null or target is null or session_id is null or previous_owner=target
 then raise exception 'Distinct verified source and target required'; end if;
 -- Normal wallet mutations lock their session before the game. Preserve that order.
 select * into strict s from azcade_builder.sessions where id=session_id for update;
 if s.builder_id<>target or s.audience<>'azcade-builder' or s.issuer<>'https://azcade.fun/'
  or s.revoked_at is not null or s.issued_at>clock_timestamp() or s.expires_at<=clock_timestamp()
  or s.issued_at is distinct from (m->>'targetSessionIssuedAt')::timestamptz
  or not exists(select 1 from azcade_builder.identities i where i.id=target and i.auth_provider='wallet'
   and encode(sha256(convert_to(i.wallet,'UTF8')),'hex')=m->>'targetWalletSha256')
 then raise exception 'Current genuine canonical wallet session required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(op_route||':'||operation_key,0));
 -- No other transaction can use a temporary trigger definition before restoration.
 lock table azcade_builder.games in access exclusive mode;
 select * into strict g from azcade_builder.games where id=game_id for update;
 select * into strict r from azcade_builder.revisions where id=revision_id and revisions.game_id=g.id for update;
 if s.expires_at<=clock_timestamp() then raise exception 'Target session expired while waiting'; end if;
 manifest_hash:=encode(sha256(convert_to(m::text,'UTF8')),'hex');
 select * into receipt from azcade_builder.game_operations
  where builder_id=target and game_operations.route=op_route and idempotency_key=operation_key;
 if receipt.id is not null then
  if receipt.canonical_body_hash<>manifest_hash or g.owner_id<>target
   or receipt.original_result->>'status' is distinct from 'owner-transferred'
   or not exists(select 1 from azcade_builder.game_audit where game_audit.game_id=g.id
    and game_audit.revision_id=r.id and actor_builder_id=target and action='operatorTransferOwnerIssue550'
    and data->>'inputSha256'=manifest_hash)
  then raise exception 'Operator retry conflict'; end if;
  insert into issue550_result values('idempotent-existing',2,receipt.original_result->'assetIds');
  return;
 end if;
 if g.owner_id<>previous_owner or g.slug<>'sdk-target-verification' or g.draft_revision_id is distinct from r.id
  or g.published_revision_id is not null or r.version<>1 or r.metadata is distinct from initial_metadata
  or r.predecessor_revision_id is not null or r.review_state<>'draft' or r.submitted_at is not null
  or r.r2_artifact_id is not null or r.artifact_reference is not null or r.publication is not null or r.latest_decision_id is not null
  or (select count(*) from azcade_builder.revisions where revisions.game_id=g.id)<>1
  or exists(select 1 from azcade_builder.r2_artifacts where r2_artifacts.game_id=g.id)
  or exists(select 1 from azcade_builder.artifacts where artifacts.game_id=g.id)
  or exists(select 1 from azcade_builder.artifact_uploads where artifact_uploads.game_id=g.id)
  or exists(select 1 from azcade_sdk.android_registrations where android_registrations.game_id=g.id)
  or exists(select 1 from azcade_sdk.android_registration_epochs where android_registration_epochs.game_id=g.id)
  or exists(select 1 from azcade_sdk.handoffs where handoffs.game_id=g.id)
  or exists(select 1 from azcade_sdk.rounds where rounds.game_id=g.id)
  or exists(select 1 from azcade_builder.review_decisions where review_decisions.revision_id=r.id)
  or exists(select 1 from azcade_admin.review_decisions where review_decisions.game_id=g.id)
  or not exists(select 1 from azcade_builder.identities i join azcade_builder.privy_identities p on p.identity_id=i.id
   where i.id=previous_owner and i.auth_provider='privy')
  or not exists(select 1 from azcade_builder.game_audit where game_audit.game_id=g.id
   and game_audit.revision_id=r.id and actor_builder_id=previous_owner and action='operatorCreateDraftIssue528'
   and data->>'executionMode'='operator')
 then raise exception 'Exact original pristine draft required'; end if;
 lock table azcade_builder.approved_assets in share row exclusive mode;
 for item in select value from jsonb_array_elements(media) loop
  select * into strict asset from azcade_builder.approved_assets where id=(item->>'assetId')::uuid for share;
  if asset.owner_id is distinct from previous_owner or asset.kind<>item->>'kind' or asset.url<>item->>'url'
   or asset.revoked_at is not null or asset.approved_at>clock_timestamp()
   or exists(select 1 from azcade_builder.approved_assets where owner_id=target and url=asset.url)
  then raise exception 'Exact original media approval or new owner scope conflict'; end if;
 end loop;
 if s.expires_at<=clock_timestamp() then raise exception 'Target session expired before transfer'; end if;
 select pg_get_functiondef(p.oid),p.prosrc,jsonb_build_object('owner',p.proowner,'acl',p.proacl)
  into strict original_guard,original_body,original_properties
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='azcade_builder' and p.proname='guard_game_identity' and p.pronargs=0
   and not p.prosecdef and p.proconfig=array['search_path=""'];
 if btrim(original_body)<>btrim($original$
begin
  if (new.id,new.owner_id,new.slug) is distinct from (old.id,old.owner_id,old.slug) then
    raise exception using errcode = '23514', message = 'Game identity is immutable';
  end if;
  return new;
end;
$original$) or not exists(select 1 from pg_trigger where tgrelid='azcade_builder.games'::regclass
  and tgname='guard_game_identity' and tgenabled='O' and not tgisinternal and tgtype=19
  and tgfoid='azcade_builder.guard_game_identity()'::regprocedure)
 then raise exception 'Original enabled immutable guard required'; end if;
 create temporary table issue550_owner_context(old_owner uuid,new_owner uuid,transaction_id bigint) on commit drop;
 insert into issue550_owner_context values(previous_owner,target,txid_current());
 revoke all on issue550_owner_context from public,anon,authenticated,service_role;
 execute $definition$
 create or replace function azcade_builder.guard_game_identity() returns trigger
 language plpgsql security invoker set search_path='' as $guard$
 begin
  if (new.id,new.owner_id,new.slug) is distinct from (old.id,old.owner_id,old.slug) then
   if current_user in ('postgres','supabase_admin') and old.id='ec87f9d6-18af-4d77-acca-3750620eb903'::uuid
    and old.draft_revision_id='cde8dd7d-0a30-4461-ac50-ffb8d5b0b970'::uuid
    and (to_jsonb(new)-'owner_id'-'updated_at')=(to_jsonb(old)-'owner_id'-'updated_at')
    and exists(select 1 from pg_temp.issue550_owner_context c where c.old_owner=old.owner_id
     and c.new_owner=new.owner_id and c.transaction_id=txid_current()) then return new; end if;
   raise exception using errcode='23514',message='Game identity is immutable';
  end if;
  return new;
 end;
 $guard$
 $definition$;
 update azcade_builder.games set owner_id=target,updated_at=clock_timestamp() where id=g.id;
 update azcade_builder.revisions set version=version+1 where id=r.id;
 execute original_guard;
 if pg_get_functiondef('azcade_builder.guard_game_identity()'::regprocedure) is distinct from original_guard
  or original_properties is distinct from (select jsonb_build_object('owner',p.proowner,'acl',p.proacl)
   from pg_proc p where p.oid='azcade_builder.guard_game_identity()'::regprocedure)
 then raise exception 'Immutable guard restoration failed'; end if;
 for item in select value from jsonb_array_elements(media) loop
  insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at)
   values(target,item->>'kind',item->>'url','issue550-owner-'||manifest_hash,clock_timestamp()) returning id into new_id;
  ids:=ids||jsonb_build_array(jsonb_build_object('kind',item->>'kind','assetId',new_id,'url',item->>'url'));
 end loop;
 if s.expires_at<=clock_timestamp() then raise exception 'Target session expired before completion'; end if;
 insert into azcade_builder.game_audit(actor_builder_id,action,game_id,revision_id,data)
  values(target,'operatorTransferOwnerIssue550',g.id,r.id,jsonb_build_object('executionMode','operator','inputSha256',manifest_hash,
   'previousOwnerId',previous_owner,'targetOwnerId',target,'targetSessionId',session_id,'assetIds',ids,
   'authorizationProofSha256',m->>'authorizationProofSha256','walletReadbackProofSha256',m->>'walletReadbackProofSha256',
   'apkSha256',m->>'apkSha256','nativeProvisioned',false,'publicationApproved',false));
 insert into azcade_builder.game_operations(builder_id,route,idempotency_key,canonical_body_hash,original_status,original_result,resource_etag)
  values(target,op_route,operation_key,manifest_hash,200,jsonb_build_object('status','owner-transferred','assetIds',ids,'revisionVersion',2),
   '"revision:'||r.id||':2"');
 insert into issue550_result values('owner-transferred',2,ids);
end $operator$;
select status,revision_version,asset_ids from issue550_result;
commit;
