begin;

create or replace function azcade_builder.create_r2_upload(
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

  -- The draft lock serializes reservations for this game before lookup/reuse.
  select * into v_row from azcade_builder.r2_artifacts a
  where a.object_key = p_object_key
  for update;

  if found then
    if v_row.owner_id <> p_owner_id or v_row.game_id <> p_game_id
      or v_row.revision_id <> p_revision_id or v_row.byte_length <> p_byte_length
      or v_row.sha256 <> p_sha256 or v_row.status <> 'pending' then
      raise exception using errcode = '23505', message = 'Artifact object key already exists';
    end if;
    return query select v_row.id, v_row.object_key, v_row.byte_length,
      v_row.sha256, v_row.status, v_row.created_at;
    return;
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

commit;
