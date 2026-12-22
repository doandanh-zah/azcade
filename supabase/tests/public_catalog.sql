\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. Synthetic fixtures; all changes roll back.
begin;

-- 1. Empty catalog returns zero rows
set local role service_role;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from azcade_builder.list_published_catalog();
  if v_count <> 0 then
    raise exception 'expected empty catalog, got %', v_count;
  end if;

  if exists (select 1 from azcade_builder.get_published_catalog_game('missing-slug')) then
    raise exception 'missing slug returned a row';
  end if;

  if exists (select 1 from azcade_builder.get_published_catalog_game(null)) then
    raise exception 'null slug returned a row';
  end if;
end $$;
reset role;

-- Seed synthetic builder identity and games
insert into azcade_builder.identities(id, wallet) values
  ('00000000-0000-4000-8000-000000000329', repeat('3', 32));

insert into azcade_builder.games(id, owner_id, slug) values
  ('10000000-0000-4000-8000-000000000321', '00000000-0000-4000-8000-000000000329', 'draft-only-game'),
  ('10000000-0000-4000-8000-000000000322', '00000000-0000-4000-8000-000000000329', 'in-review-game'),
  ('10000000-0000-4000-8000-000000000323', '00000000-0000-4000-8000-000000000329', 'pending-r2-game'),
  ('10000000-0000-4000-8000-000000000324', '00000000-0000-4000-8000-000000000329', 'failed-r2-game'),
  ('10000000-0000-4000-8000-000000000325', '00000000-0000-4000-8000-000000000329', 'published-live-game');

insert into azcade_builder.revisions(id, game_id, metadata, review_state, submitted_at) values
  (
    '20000000-0000-4000-8000-000000000321',
    '10000000-0000-4000-8000-000000000321',
    '{"name":"Draft Only","description":"Draft","maker":null,"category":"puzzle","themeKey":"cometCourier","icon":{"kind":"url","url":"https://example.invalid/i.png"},"keyArt":{"kind":"url","url":"https://example.invalid/k.png"},"screenshots":[{"kind":"url","url":"https://example.invalid/s.png"}]}'::jsonb,
    'draft',
    null
  ),
  (
    '20000000-0000-4000-8000-000000000322',
    '10000000-0000-4000-8000-000000000322',
    '{"name":"In Review","description":"Review","maker":null,"category":"action","themeKey":"cometCourier","icon":{"kind":"url","url":"https://example.invalid/i.png"},"keyArt":{"kind":"url","url":"https://example.invalid/k.png"},"screenshots":[{"kind":"url","url":"https://example.invalid/s.png"}]}'::jsonb,
    'draft',
    null
  ),
  (
    '20000000-0000-4000-8000-000000000323',
    '10000000-0000-4000-8000-000000000323',
    '{"name":"Pending R2","description":"Pending","maker":null,"category":"action","themeKey":"cometCourier","icon":{"kind":"url","url":"https://example.invalid/i.png"},"keyArt":{"kind":"url","url":"https://example.invalid/k.png"},"screenshots":[{"kind":"url","url":"https://example.invalid/s.png"}]}'::jsonb,
    'draft',
    null
  ),
  (
    '20000000-0000-4000-8000-000000000324',
    '10000000-0000-4000-8000-000000000324',
    '{"name":"Failed R2","description":"Failed","maker":null,"category":"action","themeKey":"cometCourier","icon":{"kind":"url","url":"https://example.invalid/i.png"},"keyArt":{"kind":"url","url":"https://example.invalid/k.png"},"screenshots":[{"kind":"url","url":"https://example.invalid/s.png"}]}'::jsonb,
    'draft',
    null
  ),
  (
    '20000000-0000-4000-8000-000000000325',
    '10000000-0000-4000-8000-000000000325',
    '{"name":"Published Live","description":"Live game","maker":"Studio Synthetic","category":"puzzle","themeKey":"cometCourier","icon":{"kind":"url","url":"https://example.invalid/i.png"},"keyArt":{"kind":"url","url":"https://example.invalid/k.png"},"screenshots":[{"kind":"url","url":"https://example.invalid/s.png"}]}'::jsonb,
    'draft',
    null
  );

-- Point published_revision_id on games 322, 323, 324, 325 (draft game 321 has only draft_revision_id)
update azcade_builder.games
set draft_revision_id = '20000000-0000-4000-8000-000000000321'
where id = '10000000-0000-4000-8000-000000000321';

update azcade_builder.games
set published_revision_id = '20000000-0000-4000-8000-000000000322'
where id = '10000000-0000-4000-8000-000000000322';

update azcade_builder.games
set published_revision_id = '20000000-0000-4000-8000-000000000323'
where id = '10000000-0000-4000-8000-000000000323';

update azcade_builder.games
set published_revision_id = '20000000-0000-4000-8000-000000000324'
where id = '10000000-0000-4000-8000-000000000324';

update azcade_builder.games
set published_revision_id = '20000000-0000-4000-8000-000000000325'
where id = '10000000-0000-4000-8000-000000000325';

-- Attach R2 artifacts across states
insert into azcade_builder.r2_artifacts(
  id, owner_id, game_id, revision_id, object_key, byte_length, sha256, status, created_at, confirmed_at
) values
  -- Draft game has an uploaded artifact (still must be excluded!)
  (
    '30000000-0000-4000-8000-000000000321',
    '00000000-0000-4000-8000-000000000329',
    '10000000-0000-4000-8000-000000000321',
    '20000000-0000-4000-8000-000000000321',
    'apks/10000000-0000-4000-8000-000000000321/20000000-0000-4000-8000-000000000321/' || repeat('1', 64) || '.apk',
    1024,
    repeat('1', 64),
    'uploaded',
    now(),
    now()
  ),
  -- In-review game has an uploaded artifact (still must be excluded!)
  (
    '30000000-0000-4000-8000-000000000322',
    '00000000-0000-4000-8000-000000000329',
    '10000000-0000-4000-8000-000000000322',
    '20000000-0000-4000-8000-000000000322',
    'apks/10000000-0000-4000-8000-000000000322/20000000-0000-4000-8000-000000000322/' || repeat('2', 64) || '.apk',
    2048,
    repeat('2', 64),
    'uploaded',
    now(),
    now()
  ),
  -- Approved published game with pending artifact only (must be excluded!)
  (
    '30000000-0000-4000-8000-000000000323',
    '00000000-0000-4000-8000-000000000329',
    '10000000-0000-4000-8000-000000000323',
    '20000000-0000-4000-8000-000000000323',
    'apks/10000000-0000-4000-8000-000000000323/20000000-0000-4000-8000-000000000323/' || repeat('3', 64) || '.apk',
    3072,
    repeat('3', 64),
    'pending',
    now(),
    null
  ),
  -- Approved published game with failed artifact only (must be excluded!)
  (
    '30000000-0000-4000-8000-000000000324',
    '00000000-0000-4000-8000-000000000329',
    '10000000-0000-4000-8000-000000000324',
    '20000000-0000-4000-8000-000000000324',
    'apks/10000000-0000-4000-8000-000000000324/20000000-0000-4000-8000-000000000324/' || repeat('4', 64) || '.apk',
    4096,
    repeat('4', 64),
    'failed',
    now(),
    null
  ),
  -- Published live game has an earlier failed attempt AND a confirmed uploaded artifact
  (
    '30000000-0000-4000-8000-000000000325',
    '00000000-0000-4000-8000-000000000329',
    '10000000-0000-4000-8000-000000000325',
    '20000000-0000-4000-8000-000000000325',
    'apks/10000000-0000-4000-8000-000000000325/20000000-0000-4000-8000-000000000325/' || repeat('5', 64) || '.apk',
    5120,
    repeat('5', 64),
    'failed',
    now(),
    null
  ),
  (
    '30000000-0000-4000-8000-000000000326',
    '00000000-0000-4000-8000-000000000329',
    '10000000-0000-4000-8000-000000000325',
    '20000000-0000-4000-8000-000000000325',
    'apks/10000000-0000-4000-8000-000000000325/20000000-0000-4000-8000-000000000325/' || repeat('6', 64) || '.apk',
    6144,
    repeat('6', 64),
    'uploaded',
    now(),
    now()
  );

-- Build synthetic submitted snapshots with explicit bindings, never a latest fallback.
update azcade_builder.revisions r set
  r2_artifact_id=(select a.id from azcade_builder.r2_artifacts a where a.revision_id=r.id and a.status='uploaded'),
  review_state=case when r.id='20000000-0000-4000-8000-000000000322' then 'inReview' else 'approved' end,
  submitted_at=clock_timestamp()
where r.id in ('20000000-0000-4000-8000-000000000322','20000000-0000-4000-8000-000000000323','20000000-0000-4000-8000-000000000324','20000000-0000-4000-8000-000000000325');

-- 2. Verify only the published game with uploaded artifact is visible
set local role service_role;
do $$
declare
  v_count integer;
  v_row record;
begin
  select count(*) into v_count from azcade_builder.list_published_catalog();
  if v_count <> 1 then
    raise exception 'expected exactly 1 published game, got %', v_count;
  end if;

  select * into strict v_row from azcade_builder.list_published_catalog();
  if v_row.slug <> 'published-live-game'
    or v_row.published_revision_id <> '20000000-0000-4000-8000-000000000325'::uuid
    or v_row.artifact_id <> '30000000-0000-4000-8000-000000000326'::uuid
    or v_row.sha256 <> repeat('6', 64)
    or v_row.byte_length <> 6144
    or v_row.content_type <> 'application/vnd.android.package-archive'
    or v_row.metadata->>'name' <> 'Published Live' then
    raise exception 'unexpected published catalog row';
  end if;

  -- Direct lookup returns the published game
  select * into strict v_row from azcade_builder.get_published_catalog_game('published-live-game');
  if v_row.sha256 <> repeat('6', 64) or v_row.byte_length <> 6144 then
    raise exception 'get_published_catalog_game returned wrong artifact';
  end if;

  -- Draft, in-review, pending-r2, and failed-r2 games must never be returned by slug
  if exists (select 1 from azcade_builder.get_published_catalog_game('draft-only-game'))
    or exists (select 1 from azcade_builder.get_published_catalog_game('in-review-game'))
    or exists (select 1 from azcade_builder.get_published_catalog_game('pending-r2-game'))
    or exists (select 1 from azcade_builder.get_published_catalog_game('failed-r2-game')) then
    raise exception 'non-published or non-uploaded game leaked via get_published_catalog_game';
  end if;
end $$;
reset role;

-- 3. Unpublish (clear published_revision_id) immediately hides the game
update azcade_builder.games
set published_revision_id = null
where id = '10000000-0000-4000-8000-000000000325';

set local role service_role;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from azcade_builder.list_published_catalog();
  if v_count <> 0 then
    raise exception 'unpublished game still present in list_published_catalog';
  end if;

  if exists (select 1 from azcade_builder.get_published_catalog_game('published-live-game')) then
    raise exception 'unpublished game still present in get_published_catalog_game';
  end if;
end $$;
reset role;

-- 4. Verify role isolation, security definer, and search_path
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'azcade_builder.games', 'SELECT')
      or has_table_privilege(r, 'azcade_builder.revisions', 'SELECT')
      or has_table_privilege(r, 'azcade_builder.r2_artifacts', 'SELECT') then
      raise exception 'browser role % has direct table privilege', r;
    end if;

    if has_function_privilege(r, 'azcade_builder.list_published_catalog()', 'EXECUTE')
      or has_function_privilege(r, 'azcade_builder.get_published_catalog_game(text)', 'EXECUTE') then
      raise exception 'browser role % has execute privilege on public catalog function', r;
    end if;
  end loop;

  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'azcade_builder'
      and p.proname = 'list_published_catalog'
      and p.prosecdef
      and ('search_path=""' = any(p.proconfig) or 'search_path=' = any(p.proconfig))
  ) then
    raise exception 'list_published_catalog missing security definer or empty search_path';
  end if;

  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'azcade_builder'
      and p.proname = 'get_published_catalog_game'
      and p.prosecdef
      and ('search_path=""' = any(p.proconfig) or 'search_path=' = any(p.proconfig))
  ) then
    raise exception 'get_published_catalog_game missing security definer or empty search_path';
  end if;
end $$;

rollback;
\echo 'public catalog assertions passed'
