begin;

create index if not exists games_published_revision_idx
  on azcade_builder.games(published_revision_id)
  where published_revision_id is not null;

create function azcade_builder.list_published_catalog()
returns table (
  slug text,
  published_revision_id uuid,
  metadata jsonb,
  artifact_id uuid,
  object_key text,
  byte_length bigint,
  sha256 text,
  content_type text,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    g.slug,
    g.published_revision_id,
    r.metadata,
    art.id as artifact_id,
    art.object_key,
    art.byte_length,
    art.sha256,
    art.content_type,
    g.updated_at
  from azcade_builder.games g
  join azcade_builder.revisions r
    on r.id = g.published_revision_id
    and r.game_id = g.id
  join lateral (
    select
      a.id,
      a.object_key,
      a.byte_length,
      a.sha256,
      a.content_type,
      a.confirmed_at
    from azcade_builder.r2_artifacts a
    where a.game_id = g.id
      and a.revision_id = r.id
      and a.status = 'uploaded'
      and a.confirmed_at is not null
    order by a.confirmed_at desc, a.id desc
    limit 1
  ) art on true
  where g.published_revision_id is not null
    and r.submitted_at is not null
    and r.review_state = 'approved'
  order by g.updated_at desc, g.slug asc;
$$;

create function azcade_builder.get_published_catalog_game(
  p_slug text
)
returns table (
  slug text,
  published_revision_id uuid,
  metadata jsonb,
  artifact_id uuid,
  object_key text,
  byte_length bigint,
  sha256 text,
  content_type text,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    g.slug,
    g.published_revision_id,
    r.metadata,
    art.id as artifact_id,
    art.object_key,
    art.byte_length,
    art.sha256,
    art.content_type,
    g.updated_at
  from azcade_builder.games g
  join azcade_builder.revisions r
    on r.id = g.published_revision_id
    and r.game_id = g.id
  join lateral (
    select
      a.id,
      a.object_key,
      a.byte_length,
      a.sha256,
      a.content_type,
      a.confirmed_at
    from azcade_builder.r2_artifacts a
    where a.game_id = g.id
      and a.revision_id = r.id
      and a.status = 'uploaded'
      and a.confirmed_at is not null
    order by a.confirmed_at desc, a.id desc
    limit 1
  ) art on true
  where p_slug is not null
    and g.slug = p_slug
    and g.published_revision_id is not null
    and r.submitted_at is not null
    and r.review_state = 'approved'
  limit 1;
$$;

revoke all on function
  azcade_builder.list_published_catalog(),
  azcade_builder.get_published_catalog_game(text)
  from public, anon, authenticated;

grant execute on function
  azcade_builder.list_published_catalog(),
  azcade_builder.get_published_catalog_game(text)
  to service_role;

commit;
