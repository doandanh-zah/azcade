begin;

-- Do not guess the approved bytes of an existing live publication.
do $$ begin
  if exists (select 1 from azcade_builder.games where published_revision_id is not null) then
    raise exception 'R2 binding migration requires explicit live publication provenance reconciliation';
  end if;
end $$;

alter table azcade_builder.revisions add column r2_artifact_id uuid
  references azcade_builder.r2_artifacts(id);

-- A submitted pointer cannot be changed, including historical unbound snapshots.
create function azcade_builder.guard_r2_binding() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.submitted_at is not null
    and new.r2_artifact_id is distinct from old.r2_artifact_id then
    raise exception using errcode='23514', message='Submitted R2 binding is immutable';
  end if;
  if new.r2_artifact_id is not null and not exists (
    select 1 from azcade_builder.r2_artifacts a
    join azcade_builder.games g on g.id=new.game_id
    where a.id=new.r2_artifact_id and a.game_id=new.game_id
      and a.revision_id=new.id and a.owner_id=g.owner_id
      and a.status='uploaded' and a.confirmed_at is not null
  ) then
    raise exception using errcode='23514', message='Confirmed owned R2 binding required';
  end if;
  return new;
end $$;
create trigger guard_r2_binding before insert or update on azcade_builder.revisions
  for each row execute function azcade_builder.guard_r2_binding();
revoke all on function azcade_builder.guard_r2_binding() from public,anon,authenticated;

-- Confirmation cannot later change the identity of bytes referenced by a revision.
create function azcade_builder.guard_r2_descriptor() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if old.status='uploaded' and
    (new.id,new.owner_id,new.game_id,new.revision_id,new.object_key,new.byte_length,new.sha256,new.content_type)
    is distinct from
    (old.id,old.owner_id,old.game_id,old.revision_id,old.object_key,old.byte_length,old.sha256,old.content_type) then
    raise exception using errcode='23514',message='Confirmed R2 identity is immutable';
  end if;
  return new;
end $$;
create trigger guard_r2_descriptor before update on azcade_builder.r2_artifacts
  for each row execute function azcade_builder.guard_r2_descriptor();
revoke all on function azcade_builder.guard_r2_descriptor() from public,anon,authenticated;

-- Deterministic transition for editable drafts only; one represented version bump.
with chosen as (
  select distinct on (r.id) r.id,a.id as artifact_id
  from azcade_builder.revisions r
  join azcade_builder.games g on g.id=r.game_id and g.draft_revision_id=r.id
  join azcade_builder.r2_artifacts a on a.game_id=g.id and a.revision_id=r.id
    and a.owner_id=g.owner_id and a.status='uploaded' and a.confirmed_at is not null
  where r.submitted_at is null and r.review_state='draft'
  order by r.id,a.confirmed_at desc,a.id desc
)
update azcade_builder.revisions r set r2_artifact_id=c.artifact_id,version=r.version+1
from chosen c where r.id=c.id;

create function azcade_builder.get_revision_r2_artifact(p_owner_id uuid,p_game_id uuid,p_revision_id uuid)
returns table(id uuid,byte_length bigint,sha256 text,status text,confirmed_at timestamptz)
language sql stable security definer set search_path='' as $$
  select a.id,a.byte_length,a.sha256,a.status,a.confirmed_at
  from azcade_builder.games g
  join azcade_builder.revisions r on r.game_id=g.id
  join azcade_builder.r2_artifacts a on a.id=r.r2_artifact_id
    and a.game_id=g.id and a.revision_id=r.id and a.owner_id=g.owner_id
  where g.id=p_game_id and g.owner_id=p_owner_id and r.id=p_revision_id
    and a.status='uploaded' and a.confirmed_at is not null;
$$;
revoke all on function azcade_builder.get_revision_r2_artifact(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function azcade_builder.get_revision_r2_artifact(uuid,uuid,uuid) to service_role;



create or replace function azcade_builder.confirm_r2_upload(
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
  v_revision azcade_builder.revisions;
  v_game_id uuid;
  v_revision_id uuid;
begin
  select a.game_id,a.revision_id into v_game_id,v_revision_id
  from azcade_builder.r2_artifacts a where a.id=p_artifact_id and a.owner_id=p_owner_id;
  if not found then return; end if;
  perform 1 from azcade_builder.games g where g.id=v_game_id and g.owner_id=p_owner_id for update;
  if not found then return; end if;
  select * into strict v_revision from azcade_builder.revisions r
    where r.id=v_revision_id and r.game_id=v_game_id for update;
  select * into strict v_row from azcade_builder.r2_artifacts a where a.id=p_artifact_id for update;
  if v_row.status='uploaded' then
    if v_revision.submitted_at is not null and v_revision.r2_artifact_id is distinct from v_row.id then
      raise exception using errcode='23514', message='R2 confirmation conflicts with revision state';
    end if;
  elsif v_row.status='failed' then
    raise exception using errcode='23514', message='Failed artifact cannot be confirmed';
  else
    if v_revision.submitted_at is not null or v_revision.review_state<>'draft'
      or not exists(select 1 from azcade_builder.games g where g.id=v_game_id and g.draft_revision_id=v_revision_id) then
      raise exception using errcode='23514', message='R2 confirmation conflicts with revision state';
    end if;
    update azcade_builder.r2_artifacts a set status='uploaded',confirmed_at=clock_timestamp()
      where a.id=v_row.id returning * into strict v_row;
    update azcade_builder.revisions r set r2_artifact_id=(select a.id from azcade_builder.r2_artifacts a
      where a.game_id=v_game_id and a.revision_id=v_revision_id and a.owner_id=p_owner_id
        and a.status='uploaded' and a.confirmed_at is not null
      order by a.confirmed_at desc,a.id desc limit 1),version=r.version+1 where r.id=v_revision_id;
  end if;
  return query select v_row.id,v_row.owner_id,v_row.game_id,v_row.revision_id,
    v_row.object_key,v_row.byte_length,v_row.sha256,v_row.content_type,v_row.status,v_row.created_at,v_row.confirmed_at;
end;
$$;

create or replace function azcade_admin.list_review_queue(p_admin_id uuid)
returns table (
  game_id uuid,
  slug text,
  revision_id uuid,
  version bigint,
  review_state text,
  metadata jsonb,
  submitted_at timestamptz,
  is_published boolean,
  published_revision_id uuid,
  artifact_id uuid,
  object_key text,
  byte_length bigint,
  sha256 text,
  artifact_status text,
  latest_reason text,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_admin_id is null then
    raise exception using errcode = '42501', message = 'FORBIDDEN: Active Reviewer or Publisher role required';
  end if;

  if not exists (
    select 1
    from azcade_admin.identities i
    join azcade_admin.roles r on r.admin_id = i.id
    where i.id = p_admin_id
      and i.active
      and r.role in ('Reviewer', 'Publisher')
  ) then
    raise exception using errcode = '42501', message = 'FORBIDDEN: Active Reviewer or Publisher role required';
  end if;

  return query
  select
    g.id as game_id,
    g.slug,
    r.id as revision_id,
    r.version,
    r.review_state,
    r.metadata,
    r.submitted_at,
    (g.published_revision_id = r.id) as is_published,
    g.published_revision_id,
    art.id as artifact_id,
    art.object_key,
    art.byte_length,
    art.sha256,
    art.status as artifact_status,
    dec.reason as latest_reason,
    g.updated_at
  from azcade_builder.games g
  join azcade_builder.revisions r
    on r.game_id = g.id
  left join lateral (
    select
      a.id,
      a.object_key,
      a.byte_length,
      a.sha256,
      a.status
    from azcade_builder.r2_artifacts a
    where a.id = r.r2_artifact_id
      and a.game_id = g.id
      and a.revision_id = r.id
      and a.status = 'uploaded'
      and a.confirmed_at is not null
    limit 1
  ) art on true
  left join lateral (
    select d.reason
    from azcade_admin.review_decisions d
    where d.revision_id = r.id
    order by d.created_at desc, d.id desc
    limit 1
  ) dec on true
  where (
      r.submitted_at is not null
      and r.review_state in ('inReview', 'changesRequested')
    )
    or g.published_revision_id = r.id
  order by r.submitted_at desc nulls last, g.updated_at desc, r.id desc;
end;
$$;

create or replace function azcade_admin.approve_and_publish_revision(
  p_admin_id uuid,
  p_game_id uuid,
  p_revision_id uuid
)
returns table (
  game_id uuid,
  revision_id uuid,
  published_revision_id uuid,
  review_state text,
  version bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_identity azcade_admin.identities;
  v_game azcade_builder.games;
  v_revision azcade_builder.revisions;
  v_version bigint;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Admin authorization requires READ COMMITTED';
  end if;

  if p_admin_id is null or p_game_id is null or p_revision_id is null then
    raise exception using errcode = '22023', message = 'BAD_REQUEST: Missing required parameter';
  end if;

  select * into v_identity
  from azcade_admin.identities
  where id = p_admin_id
  for update;

  if not found or not v_identity.active or not exists (
    select 1
    from azcade_admin.roles
    where admin_id = p_admin_id
      and role in ('Reviewer', 'Publisher')
  ) then
    raise exception using errcode = '42501', message = 'FORBIDDEN: Active Reviewer or Publisher role required';
  end if;

  select * into v_game
  from azcade_builder.games
  where id = p_game_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: Game not found';
  end if;

  select * into v_revision
  from azcade_builder.revisions
  where id = p_revision_id
    and azcade_builder.revisions.game_id = p_game_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: Revision not found';
  end if;

  if v_revision.submitted_at is null or v_revision.review_state not in ('inReview', 'changesRequested', 'approved') then
    raise exception using errcode = '23514', message = 'CONFLICT: Revision must be submitted before approval';
  end if;

  if not exists (
    select 1
    from azcade_builder.r2_artifacts a
    where a.id = v_revision.r2_artifact_id
      and a.game_id = p_game_id
      and a.revision_id = p_revision_id
      and a.status = 'uploaded'
      and a.confirmed_at is not null
  ) then
    raise exception using errcode = '23514', message = 'CONFLICT: Confirmed uploaded R2 artifact required before approval';
  end if;

  insert into azcade_admin.review_decisions(admin_id, game_id, revision_id, outcome, reason)
  values (p_admin_id, p_game_id, p_revision_id, 'approve', null);

  update azcade_builder.revisions r
  set
    review_state = 'approved',
    version = r.version + 1
  where r.id = p_revision_id
  returning r.version into strict v_version;

  update azcade_builder.games g
  set
    published_revision_id = p_revision_id,
    updated_at = clock_timestamp()
  where g.id = p_game_id;

  insert into azcade_admin.operator_audit(admin_id, action, operator_name)
  values (p_admin_id, 'approveAndPublish:' || p_revision_id::text, session_user);

  return query
  select
    p_game_id,
    p_revision_id,
    p_revision_id,
    'approved'::text,
    v_version;
end;
$$;

create or replace function azcade_builder.list_published_catalog()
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
    where a.id = r.r2_artifact_id
      and a.game_id = g.id
      and a.revision_id = r.id
      and a.status = 'uploaded'
      and a.confirmed_at is not null
    limit 1
  ) art on true
  where g.published_revision_id is not null
    and r.submitted_at is not null
    and r.review_state = 'approved'
  order by g.updated_at desc, g.slug asc;
$$;

create or replace function azcade_builder.get_published_catalog_game(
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
    where a.id = r.r2_artifact_id
      and a.game_id = g.id
      and a.revision_id = r.id
      and a.status = 'uploaded'
      and a.confirmed_at is not null
    limit 1
  ) art on true
  where p_slug is not null
    and g.slug = p_slug
    and g.published_revision_id is not null
    and r.submitted_at is not null
    and r.review_state = 'approved'
  limit 1;
$$;

commit;
