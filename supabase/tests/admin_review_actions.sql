\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. Synthetic fixtures; all changes roll back.

-- 1. Reject non-READ COMMITTED isolation levels on mutating actions.
begin isolation level repeatable read;
set local role service_role;
do $$
begin
  perform * from azcade_admin.approve_and_publish_revision(
    '00000000-0000-4000-8000-000000000361',
    '10000000-0000-4000-8000-000000000361',
    '20000000-0000-4000-8000-000000000361'
  );
  raise exception 'repeatable read accepted';
exception when raise_exception then
  if sqlerrm <> 'Admin authorization requires READ COMMITTED' then raise; end if;
end $$;
rollback;

-- 2. End-to-end review queue, approve & publish, reject, unpublish, audit, and RBAC.
begin;

-- Seed synthetic admins:
-- 361: active Reviewer only
-- 362: active Publisher only
-- 363: active Reviewer + Publisher
-- 364: inactive Reviewer + Publisher
-- 365: active roleless
insert into azcade_admin.identities(id, wallet, active) values
  ('00000000-0000-4000-8000-000000000361', repeat('1', 32), true),
  ('00000000-0000-4000-8000-000000000362', repeat('2', 32), true),
  ('00000000-0000-4000-8000-000000000363', repeat('3', 32), true),
  ('00000000-0000-4000-8000-000000000364', repeat('4', 32), false),
  ('00000000-0000-4000-8000-000000000365', repeat('5', 32), true);

insert into azcade_admin.roles(admin_id, role) values
  ('00000000-0000-4000-8000-000000000361', 'Reviewer'),
  ('00000000-0000-4000-8000-000000000362', 'Publisher'),
  ('00000000-0000-4000-8000-000000000363', 'Reviewer'),
  ('00000000-0000-4000-8000-000000000363', 'Publisher'),
  ('00000000-0000-4000-8000-000000000364', 'Reviewer'),
  ('00000000-0000-4000-8000-000000000364', 'Publisher');

-- Seed synthetic builder, games, revisions, and R2 artifacts.
insert into azcade_builder.identities(id, wallet) values
  ('00000000-0000-4000-8000-000000000369', repeat('9', 32));

insert into azcade_builder.games(id, owner_id, slug) values
  ('10000000-0000-4000-8000-000000000361', '00000000-0000-4000-8000-000000000369', 'ready-for-publish'),
  ('10000000-0000-4000-8000-000000000362', '00000000-0000-4000-8000-000000000369', 'missing-r2-game'),
  ('10000000-0000-4000-8000-000000000363', '00000000-0000-4000-8000-000000000369', 'draft-only-admin-test');

insert into azcade_builder.revisions(id, game_id, metadata, review_state, submitted_at) values
  (
    '20000000-0000-4000-8000-000000000361',
    '10000000-0000-4000-8000-000000000361',
    '{"name":"Ready Game","description":"Synthetic","maker":"Studio Test","category":"puzzle","themeKey":"cometCourier","icon":{"kind":"url","url":"https://example.invalid/i.png"},"keyArt":{"kind":"url","url":"https://example.invalid/k.png"},"screenshots":[{"kind":"url","url":"https://example.invalid/s.png"}]}'::jsonb,
    'draft',
    null
  ),
  (
    '20000000-0000-4000-8000-000000000362',
    '10000000-0000-4000-8000-000000000362',
    '{"name":"Pending R2 Game","description":"Synthetic","maker":null,"category":"action","themeKey":"cometCourier","icon":{"kind":"url","url":"https://example.invalid/i.png"},"keyArt":{"kind":"url","url":"https://example.invalid/k.png"},"screenshots":[{"kind":"url","url":"https://example.invalid/s.png"}]}'::jsonb,
    'inReview',
    clock_timestamp()
  ),
  (
    '20000000-0000-4000-8000-000000000363',
    '10000000-0000-4000-8000-000000000363',
    '{"name":"Draft Game","description":"Synthetic","maker":null,"category":"action","themeKey":"cometCourier","icon":{"kind":"url","url":"https://example.invalid/i.png"},"keyArt":{"kind":"url","url":"https://example.invalid/k.png"},"screenshots":[{"kind":"url","url":"https://example.invalid/s.png"}]}'::jsonb,
    'draft',
    null
  );

-- Confirmed uploaded R2 artifact for game 361; pending-only R2 artifact for game 362.
insert into azcade_builder.r2_artifacts(
  id, owner_id, game_id, revision_id, object_key, byte_length, sha256, status, created_at, confirmed_at
) values
  (
    '30000000-0000-4000-8000-000000000361',
    '00000000-0000-4000-8000-000000000369',
    '10000000-0000-4000-8000-000000000361',
    '20000000-0000-4000-8000-000000000361',
    'apks/10000000-0000-4000-8000-000000000361/20000000-0000-4000-8000-000000000361/' || repeat('a', 64) || '.apk',
    8192,
    repeat('a', 64),
    'uploaded',
    clock_timestamp(),
    clock_timestamp()
  ),
  (
    '30000000-0000-4000-8000-000000000362',
    '00000000-0000-4000-8000-000000000369',
    '10000000-0000-4000-8000-000000000362',
    '20000000-0000-4000-8000-000000000362',
    'apks/10000000-0000-4000-8000-000000000362/20000000-0000-4000-8000-000000000362/' || repeat('b', 64) || '.apk',
    4096,
    repeat('b', 64),
    'pending',
    clock_timestamp(),
    null
  );

-- Explicit synthetic binding precedes immutable submission.
update azcade_builder.revisions set r2_artifact_id='30000000-0000-4000-8000-000000000361',
  review_state='inReview',submitted_at=clock_timestamp()
where id='20000000-0000-4000-8000-000000000361';
set local role service_role;

-- 2a. Inactive and roleless admins are denied on list_review_queue and mutations.
do $$
declare
  v_admin uuid;
begin
  foreach v_admin in array array[
    '00000000-0000-4000-8000-000000000364'::uuid,
    '00000000-0000-4000-8000-000000000365'::uuid,
    '00000000-0000-4000-8000-000000000399'::uuid
  ] loop
    begin
      perform * from azcade_admin.list_review_queue(v_admin);
      raise exception 'unauthorized admin % listed queue', v_admin;
    exception when insufficient_privilege then null; end;

    begin
      perform * from azcade_admin.approve_and_publish_revision(
        v_admin,
        '10000000-0000-4000-8000-000000000361',
        '20000000-0000-4000-8000-000000000361'
      );
      raise exception 'unauthorized admin % approved', v_admin;
    exception when insufficient_privilege then null; end;

    begin
      perform * from azcade_admin.reject_revision(
        v_admin,
        '10000000-0000-4000-8000-000000000362',
        '20000000-0000-4000-8000-000000000362',
        'Needs changes'
      );
      raise exception 'unauthorized admin % rejected', v_admin;
    exception when insufficient_privilege then null; end;

    begin
      perform * from azcade_admin.unpublish_game(
        v_admin,
        '10000000-0000-4000-8000-000000000361',
        'Emergency'
      );
      raise exception 'unauthorized admin % unpublished', v_admin;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;

-- 2b. Role separation: Reviewer cannot unpublish; Publisher-only cannot reject.
do $$
begin
  begin
    perform * from azcade_admin.unpublish_game(
      '00000000-0000-4000-8000-000000000361',
      '10000000-0000-4000-8000-000000000361',
      'Reviewer trying kill-switch'
    );
    raise exception 'Reviewer-only was allowed to unpublish';
  exception when insufficient_privilege then null; end;

  begin
    perform * from azcade_admin.reject_revision(
      '00000000-0000-4000-8000-000000000362',
      '10000000-0000-4000-8000-000000000362',
      '20000000-0000-4000-8000-000000000362',
      'Publisher trying to reject'
    );
    raise exception 'Publisher-only was allowed to reject';
  exception when insufficient_privilege then null; end;
end $$;

-- 2c. Queue lists the 2 submitted revisions (excludes draft), joining uploaded R2 metadata.
do $$
declare
  v_count integer;
  v_ready record;
  v_pending record;
begin
  select count(*) into v_count
  from azcade_admin.list_review_queue('00000000-0000-4000-8000-000000000361');
  if v_count <> 2 then
    raise exception 'expected 2 review queue items, got %', v_count;
  end if;

  select * into strict v_ready
  from azcade_admin.list_review_queue('00000000-0000-4000-8000-000000000361')
  where game_id = '10000000-0000-4000-8000-000000000361';
  if v_ready.object_key is null or v_ready.sha256 <> repeat('a', 64) or v_ready.artifact_status <> 'uploaded' then
    raise exception 'ready game missing uploaded R2 artifact metadata in queue';
  end if;

  select * into strict v_pending
  from azcade_admin.list_review_queue('00000000-0000-4000-8000-000000000361')
  where game_id = '10000000-0000-4000-8000-000000000362';
  if v_pending.object_key is not null then
    raise exception 'pending R2 artifact should not appear as uploaded in queue';
  end if;
end $$;

-- 2d. Approve & publish fails without confirmed uploaded R2 artifact and on drafts.
do $$
begin
  begin
    perform * from azcade_admin.approve_and_publish_revision(
      '00000000-0000-4000-8000-000000000361',
      '10000000-0000-4000-8000-000000000362',
      '20000000-0000-4000-8000-000000000362'
    );
    raise exception 'approve succeeded without confirmed uploaded R2 artifact';
  exception when check_violation then null; end;

  begin
    perform * from azcade_admin.approve_and_publish_revision(
      '00000000-0000-4000-8000-000000000361',
      '10000000-0000-4000-8000-000000000363',
      '20000000-0000-4000-8000-000000000363'
    );
    raise exception 'approve succeeded on unsubmitted draft';
  exception when check_violation then null; end;
end $$;

-- 2e. Approve & publish succeeds with confirmed R2 artifact and immediately appears in public catalog.
do $$
declare
  v_res record;
  v_cat record;
begin
  select * into strict v_res
  from azcade_admin.approve_and_publish_revision(
    '00000000-0000-4000-8000-000000000361',
    '10000000-0000-4000-8000-000000000361',
    '20000000-0000-4000-8000-000000000361'
  );
  if v_res.review_state <> 'approved'
    or v_res.published_revision_id <> '20000000-0000-4000-8000-000000000361'::uuid
    or v_res.version <> 2 then
    raise exception 'unexpected approve result: %', v_res;
  end if;

  -- Verify deferred check_review_projection constraint trigger passes!
  set constraints all immediate;
  set constraints all deferred;

  select * into strict v_cat from azcade_builder.list_published_catalog();
  if v_cat.slug <> 'ready-for-publish'
    or v_cat.published_revision_id <> '20000000-0000-4000-8000-000000000361'::uuid
    or v_cat.sha256 <> repeat('a', 64) then
    raise exception 'approved game not visible in list_published_catalog';
  end if;
end $$;

-- 2f. Reject requires non-empty reason (1..1000 chars), transitions state, and increments version.
do $$
declare
  v_res record;
begin
  begin
    perform * from azcade_admin.reject_revision(
      '00000000-0000-4000-8000-000000000361',
      '10000000-0000-4000-8000-000000000362',
      '20000000-0000-4000-8000-000000000362',
      '   '
    );
    raise exception 'whitespace reason accepted';
  exception when invalid_parameter_value then null; end;

  begin
    perform * from azcade_admin.reject_revision(
      '00000000-0000-4000-8000-000000000361',
      '10000000-0000-4000-8000-000000000362',
      '20000000-0000-4000-8000-000000000362',
      repeat('x', 1001)
    );
    raise exception 'overlong reason accepted';
  exception when invalid_parameter_value then null; end;

  select * into strict v_res
  from azcade_admin.reject_revision(
    '00000000-0000-4000-8000-000000000361',
    '10000000-0000-4000-8000-000000000362',
    '20000000-0000-4000-8000-000000000362',
    '  APK upload not confirmed  '
  );
  if v_res.review_state <> 'changesRequested'
    or v_res.reason <> 'APK upload not confirmed'
    or v_res.version <> 2 then
    raise exception 'unexpected reject result: %', v_res;
  end if;

  -- Verify deferred check_review_projection constraint trigger passes!
  set constraints all immediate;
  set constraints all deferred;
end $$;

-- 2g. Unpublish kill-switch immediately hides game from public catalog.
do $$
declare
  v_res record;
  v_count integer;
begin
  select * into strict v_res
  from azcade_admin.unpublish_game(
    '00000000-0000-4000-8000-000000000362',
    '10000000-0000-4000-8000-000000000361',
    'Policy violation'
  );
  if v_res.game_id <> '10000000-0000-4000-8000-000000000361'::uuid or not v_res.unpublished then
    raise exception 'unexpected unpublish result: %', v_res;
  end if;

  select count(*) into v_count from azcade_builder.list_published_catalog();
  if v_count <> 0 then
    raise exception 'unpublished game still visible in list_published_catalog';
  end if;
end $$;

-- 2h. service_role cannot read/modify azcade_admin.review_decisions directly.
do $$
begin
  begin
    perform * from azcade_admin.review_decisions;
    raise exception 'service_role read azcade_admin.review_decisions directly';
  exception when insufficient_privilege then null; end;
end $$;

reset role;

-- 3. Verify operator_audit rows, RLS, security definer, and role isolation.
do $$
declare
  r text;
  fn text;
begin
  if not exists (
    select 1 from azcade_admin.operator_audit
    where admin_id = '00000000-0000-4000-8000-000000000361'
      and action = 'approveAndPublish:20000000-0000-4000-8000-000000000361'
  ) then
    raise exception 'missing approveAndPublish audit row';
  end if;

  if not exists (
    select 1 from azcade_admin.operator_audit
    where admin_id = '00000000-0000-4000-8000-000000000361'
      and action = 'rejectRevision:20000000-0000-4000-8000-000000000362'
  ) then
    raise exception 'missing rejectRevision audit row';
  end if;

  if not exists (
    select 1 from azcade_admin.operator_audit
    where admin_id = '00000000-0000-4000-8000-000000000362'
      and action = 'unpublishGame:10000000-0000-4000-8000-000000000361'
  ) then
    raise exception 'missing unpublishGame audit row';
  end if;

  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'azcade_admin'
      and c.relkind = 'r'
      and not c.relrowsecurity
  ) then
    raise exception 'azcade_admin table missing RLS';
  end if;

  foreach r in array array['anon', 'authenticated'] loop
    foreach fn in array array[
      'azcade_admin.list_review_queue(uuid)',
      'azcade_admin.approve_and_publish_revision(uuid,uuid,uuid)',
      'azcade_admin.reject_revision(uuid,uuid,uuid,text)',
      'azcade_admin.unpublish_game(uuid,uuid,text)',
      'azcade_admin.latest_review_decision_outcome(uuid)'
    ] loop
      if has_function_privilege(r, fn, 'EXECUTE') then
        raise exception 'browser role % has execute on %', r, fn;
      end if;
    end loop;
  end loop;

  foreach fn in array array[
    'list_review_queue',
    'approve_and_publish_revision',
    'reject_revision',
    'unpublish_game',
    'latest_review_decision_outcome'
  ] loop
    if not exists (
      select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'azcade_admin'
        and p.proname = fn
        and p.prosecdef
        and ('search_path=""' = any(p.proconfig) or 'search_path=' = any(p.proconfig))
    ) then
      raise exception 'function azcade_admin.% missing security definer or empty search_path', fn;
    end if;
  end loop;
end $$;

rollback;
\echo 'admin review actions assertions passed'
