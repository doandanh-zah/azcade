begin;

create table azcade_builder.r2_artifacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references azcade_builder.identities(id),
  game_id uuid not null references azcade_builder.games(id),
  revision_id uuid not null references azcade_builder.revisions(id),
  object_key text not null unique
    check (object_key ~ '^apks/[0-9a-f-]+/[0-9a-f-]+/[0-9a-f]{64}\.apk$'),
  byte_length bigint not null check (byte_length between 1 and 536870912),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  content_type text not null default 'application/vnd.android.package-archive'
    check (content_type = 'application/vnd.android.package-archive'),
  status text not null default 'pending'
    check (status in ('pending', 'uploaded', 'failed')),
  created_at timestamptz not null default clock_timestamp(),
  confirmed_at timestamptz,
  foreign key (game_id, revision_id) references azcade_builder.revisions(game_id, id),
  check ((status = 'uploaded') = (confirmed_at is not null)),
  check (confirmed_at is null or confirmed_at >= created_at)
);

create index r2_artifacts_owner_game_revision_idx
  on azcade_builder.r2_artifacts(owner_id, game_id, revision_id);
create index r2_artifacts_revision_idx
  on azcade_builder.r2_artifacts(revision_id);

create function azcade_builder.create_r2_upload(
  p_owner_id uuid,
  p_game_id uuid,
  p_revision_id uuid,
  p_object_key text,
  p_byte_length bigint,
  p_sha256 text
) returns table (
  id uuid,
  object_key text,
  byte_length bigint,
  sha256 text,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row azcade_builder.r2_artifacts;
begin
  if p_owner_id is null or p_game_id is null or p_revision_id is null
    or p_object_key is null or p_byte_length is null or p_sha256 is null then
    raise exception using errcode = '23514', message = 'Missing required R2 upload parameter';
  end if;

  perform 1
  from azcade_builder.games g
  join azcade_builder.revisions r
    on r.id = g.draft_revision_id and r.game_id = g.id
  where g.id = p_game_id
    and g.owner_id = p_owner_id
    and r.id = p_revision_id
    and r.submitted_at is null
    and r.review_state = 'draft'
  for update of g, r;

  if not found then
    raise exception using errcode = '23514', message = 'Owned current editable draft required';
  end if;

  insert into azcade_builder.r2_artifacts (
    owner_id,
    game_id,
    revision_id,
    object_key,
    byte_length,
    sha256,
    content_type,
    status
  )
  values (
    p_owner_id,
    p_game_id,
    p_revision_id,
    p_object_key,
    p_byte_length,
    p_sha256,
    'application/vnd.android.package-archive',
    'pending'
  )
  returning * into strict v_row;

  return query
  select
    v_row.id,
    v_row.object_key,
    v_row.byte_length,
    v_row.sha256,
    v_row.status,
    v_row.created_at;
end;
$$;

create function azcade_builder.confirm_r2_upload(
  p_owner_id uuid,
  p_artifact_id uuid
) returns table (
  id uuid,
  owner_id uuid,
  game_id uuid,
  revision_id uuid,
  object_key text,
  byte_length bigint,
  sha256 text,
  content_type text,
  status text,
  created_at timestamptz,
  confirmed_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row azcade_builder.r2_artifacts;
begin
  if p_owner_id is null or p_artifact_id is null then
    return;
  end if;

  select * into v_row
  from azcade_builder.r2_artifacts a
  where a.id = p_artifact_id
    and a.owner_id = p_owner_id
  for update;

  if not found then
    return;
  end if;

  if v_row.status = 'failed' then
    raise exception using errcode = '23514', message = 'Failed artifact cannot be confirmed';
  end if;

  if v_row.status = 'pending' then
    update azcade_builder.r2_artifacts a
    set
      status = 'uploaded',
      confirmed_at = clock_timestamp()
    where a.id = v_row.id
    returning * into strict v_row;
  end if;

  return query
  select
    v_row.id,
    v_row.owner_id,
    v_row.game_id,
    v_row.revision_id,
    v_row.object_key,
    v_row.byte_length,
    v_row.sha256,
    v_row.content_type,
    v_row.status,
    v_row.created_at,
    v_row.confirmed_at;
end;
$$;

create function azcade_builder.get_r2_artifact(
  p_owner_id uuid,
  p_artifact_id uuid
) returns table (
  id uuid,
  owner_id uuid,
  game_id uuid,
  revision_id uuid,
  object_key text,
  byte_length bigint,
  sha256 text,
  content_type text,
  status text,
  created_at timestamptz,
  confirmed_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select
    a.id,
    a.owner_id,
    a.game_id,
    a.revision_id,
    a.object_key,
    a.byte_length,
    a.sha256,
    a.content_type,
    a.status,
    a.created_at,
    a.confirmed_at
  from azcade_builder.r2_artifacts a
  where a.id = p_artifact_id
    and a.owner_id = p_owner_id;
$$;

alter table azcade_builder.r2_artifacts enable row level security;

revoke all on azcade_builder.r2_artifacts
  from public, anon, authenticated, service_role;

revoke all on function
  azcade_builder.create_r2_upload(uuid, uuid, uuid, text, bigint, text),
  azcade_builder.confirm_r2_upload(uuid, uuid),
  azcade_builder.get_r2_artifact(uuid, uuid)
  from public, anon, authenticated;

grant execute on function
  azcade_builder.create_r2_upload(uuid, uuid, uuid, text, bigint, text),
  azcade_builder.confirm_r2_upload(uuid, uuid),
  azcade_builder.get_r2_artifact(uuid, uuid)
  to service_role;

commit;
