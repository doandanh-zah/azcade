\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. Synthetic fixtures; all changes roll back.
begin;

insert into azcade_builder.identities(id, wallet) values
  ('00000000-0000-4000-8000-000000000325', repeat('1', 32)),
  ('00000000-0000-4000-8000-000000000326', repeat('2', 32));

insert into azcade_builder.games(id, owner_id, slug) values
  ('10000000-0000-4000-8000-000000000325', '00000000-0000-4000-8000-000000000325', 'r2-test-game'),
  ('10000000-0000-4000-8000-000000000326', '00000000-0000-4000-8000-000000000326', 'r2-other-game');

insert into azcade_builder.revisions(id, game_id, metadata, review_state, submitted_at) values
  ('20000000-0000-4000-8000-000000000325', '10000000-0000-4000-8000-000000000325', '{"name":"R2 Test"}', 'draft', null),
  ('20000000-0000-4000-8000-000000000327', '10000000-0000-4000-8000-000000000325', '{"name":"Submitted"}', 'inReview', now()),
  ('20000000-0000-4000-8000-000000000326', '10000000-0000-4000-8000-000000000326', '{"name":"Other"}', 'draft', null);

update azcade_builder.games
set draft_revision_id = '20000000-0000-4000-8000-000000000325'
where id = '10000000-0000-4000-8000-000000000325';

update azcade_builder.games
set draft_revision_id = '20000000-0000-4000-8000-000000000326'
where id = '10000000-0000-4000-8000-000000000326';

set local role service_role;

do $$
declare
  v_owner constant uuid := '00000000-0000-4000-8000-000000000325';
  v_other constant uuid := '00000000-0000-4000-8000-000000000326';
  v_game constant uuid := '10000000-0000-4000-8000-000000000325';
  v_draft constant uuid := '20000000-0000-4000-8000-000000000325';
  v_submitted constant uuid := '20000000-0000-4000-8000-000000000327';
  v_sha constant text := repeat('a', 64);
  v_key constant text := 'apks/' || v_game::text || '/' || v_draft::text || '/' || v_sha || '.apk';
  v_created record;
  v_fetched record;
  v_confirmed record;
  v_confirmed_again record;
begin
  -- Direct table access must be revoked from service_role
  begin
    perform * from azcade_builder.r2_artifacts;
    raise exception 'service_role must not select r2_artifacts directly';
  exception when insufficient_privilege then null;
  end;

  -- Non-owner cannot create upload for another owner's game
  begin
    perform * from azcade_builder.create_r2_upload(v_other, v_game, v_draft, v_key, 1024, v_sha);
    raise exception 'non-owner create_r2_upload accepted';
  exception when check_violation then null;
  end;

  -- Submitted (non-draft) revision must be rejected
  begin
    perform * from azcade_builder.create_r2_upload(v_owner, v_game, v_submitted, v_key, 1024, v_sha);
    raise exception 'submitted revision accepted';
  exception when check_violation then null;
  end;

  -- Invalid object_key pattern must be rejected
  begin
    perform * from azcade_builder.create_r2_upload(v_owner, v_game, v_draft, '../escape.apk', 1024, v_sha);
    raise exception 'invalid object_key accepted';
  exception when check_violation then null;
  end;

  -- Invalid sha256 must be rejected
  begin
    perform * from azcade_builder.create_r2_upload(v_owner, v_game, v_draft, v_key, 1024, 'not-a-sha256');
    raise exception 'invalid sha256 accepted';
  exception when check_violation then null;
  end;

  -- Zero and >512 MiB byte_length must be rejected
  begin
    perform * from azcade_builder.create_r2_upload(v_owner, v_game, v_draft, v_key, 0, v_sha);
    raise exception 'zero byte_length accepted';
  exception when check_violation then null;
  end;

  begin
    perform * from azcade_builder.create_r2_upload(v_owner, v_game, v_draft, v_key, 536870913, v_sha);
    raise exception 'oversized byte_length accepted';
  exception when check_violation then null;
  end;

  -- Valid create at exact 512 MiB cap
  select * into strict v_created
  from azcade_builder.create_r2_upload(v_owner, v_game, v_draft, v_key, 536870912, v_sha);

  if v_created.status <> 'pending' or v_created.byte_length <> 536870912 or v_created.object_key <> v_key then
    raise exception 'unexpected created row';
  end if;

  -- Exact pending retry keeps the reservation, never claims upload completion.
  select * into strict v_fetched
  from azcade_builder.create_r2_upload(v_owner, v_game, v_draft, v_key, 536870912, v_sha);
  if v_fetched.id <> v_created.id or v_fetched.status <> 'pending'
    or v_fetched.created_at <> v_created.created_at then
    raise exception 'pending reservation changed during recovery';
  end if;
  begin
    perform * from azcade_builder.create_r2_upload(v_other, v_game, v_draft, v_key, 536870912, v_sha);
    raise exception 'non-owner recovered pending upload';
  exception when check_violation then null;
  end;

  -- A matching pending descriptor cannot recover after it stops being current.
  reset role;
  update azcade_builder.games set draft_revision_id = null where id = v_game;
  set local role service_role;
  begin
    perform * from azcade_builder.create_r2_upload(v_owner, v_game, v_draft, v_key, 536870912, v_sha);
    raise exception 'non-current draft recovered pending upload';
  exception when check_violation then null;
  end;
  reset role;
  update azcade_builder.games set draft_revision_id = v_draft where id = v_game;
  set local role service_role;

  -- Duplicate object_key must fail with unique_violation
  begin
    perform * from azcade_builder.create_r2_upload(v_owner, v_game, v_draft, v_key, 1024, v_sha);
    raise exception 'duplicate object_key accepted';
  exception when unique_violation then null;
  end;

  -- Owner-scoped read returns row for owner, empty for other owner
  select * into v_fetched
  from azcade_builder.get_r2_artifact(v_other, v_created.id);
  if found then
    raise exception 'other owner read r2 artifact';
  end if;

  select * into strict v_fetched
  from azcade_builder.get_r2_artifact(v_owner, v_created.id);
  if v_fetched.status <> 'pending' or v_fetched.confirmed_at is not null then
    raise exception 'unexpected pending get_r2_artifact state';
  end if;

  -- Other owner cannot confirm
  select * into v_confirmed
  from azcade_builder.confirm_r2_upload(v_other, v_created.id);
  if found then
    raise exception 'other owner confirmed r2 artifact';
  end if;

  -- Owner confirms pending -> uploaded
  select * into strict v_confirmed
  from azcade_builder.confirm_r2_upload(v_owner, v_created.id);
  if v_confirmed.status <> 'uploaded' or v_confirmed.confirmed_at is null then
    raise exception 'confirm_r2_upload did not transition to uploaded';
  end if;

  begin
    perform * from azcade_builder.create_r2_upload(v_owner, v_game, v_draft, v_key, 536870912, v_sha);
    raise exception 'uploaded artifact re-signed';
  exception when unique_violation then null;
  end;

  -- Idempotent re-confirm preserves confirmed_at
  select * into strict v_confirmed_again
  from azcade_builder.confirm_r2_upload(v_owner, v_created.id);
  if v_confirmed_again.status <> 'uploaded' or v_confirmed_again.confirmed_at <> v_confirmed.confirmed_at then
    raise exception 'confirm_r2_upload not idempotent';
  end if;
end $$;

reset role;

-- Failed artifact cannot be confirmed
insert into azcade_builder.r2_artifacts(
  id, owner_id, game_id, revision_id, object_key, byte_length, sha256, status
) values (
  '30000000-0000-4000-8000-000000000325',
  '00000000-0000-4000-8000-000000000325',
  '10000000-0000-4000-8000-000000000325',
  '20000000-0000-4000-8000-000000000325',
  'apks/10000000-0000-4000-8000-000000000325/20000000-0000-4000-8000-000000000325/' || repeat('b', 64) || '.apk',
  2048,
  repeat('b', 64),
  'failed'
);

set local role service_role;
do $$ begin
  begin
    perform * from azcade_builder.create_r2_upload(
      '00000000-0000-4000-8000-000000000325',
      '10000000-0000-4000-8000-000000000325',
      '20000000-0000-4000-8000-000000000325',
      'apks/10000000-0000-4000-8000-000000000325/20000000-0000-4000-8000-000000000325/' || repeat('b',64) || '.apk',
      2048, repeat('b',64));
    raise exception 'failed artifact re-signed';
  exception when unique_violation then null;
  end;
  begin
    perform * from azcade_builder.confirm_r2_upload(
      '00000000-0000-4000-8000-000000000325',
      '30000000-0000-4000-8000-000000000325'
    );
    raise exception 'failed artifact confirmed';
  exception when check_violation then null;
  end;
end $$;

reset role;

-- Verify RLS, security definer, search_path, and revoked privileges
do $$
declare
  r text;
begin
  if not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'azcade_builder'
      and c.relname = 'r2_artifacts'
      and c.relrowsecurity
  ) then
    raise exception 'r2_artifacts missing RLS';
  end if;

  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'azcade_builder.r2_artifacts', 'SELECT') then
      raise exception 'browser role % has table privilege', r;
    end if;
    if has_function_privilege(r, 'azcade_builder.create_r2_upload(uuid,uuid,uuid,text,bigint,text)', 'EXECUTE')
      or has_function_privilege(r, 'azcade_builder.confirm_r2_upload(uuid,uuid)', 'EXECUTE')
      or has_function_privilege(r, 'azcade_builder.get_r2_artifact(uuid,uuid)', 'EXECUTE') then
      raise exception 'browser role % has function execute', r;
    end if;
  end loop;

  if has_table_privilege('service_role', 'azcade_builder.r2_artifacts', 'SELECT')
    or has_table_privilege('service_role', 'azcade_builder.r2_artifacts', 'INSERT')
    or has_table_privilege('service_role', 'azcade_builder.r2_artifacts', 'UPDATE')
    or has_table_privilege('service_role', 'azcade_builder.r2_artifacts', 'DELETE') then
    raise exception 'service_role must not have direct table privileges on r2_artifacts';
  end if;
end $$;

rollback;
\echo 'r2 artifacts assertions passed'
