-- Admin review queue and moderation actions (Approve & Publish, Reject, Unpublish).
-- All functions run as security definer with search_path = '' and execute granted
-- exclusively to service_role. Underlying tables remain RLS-protected and inaccessible
-- to anon, authenticated, and service_role directly.
begin;

create table azcade_admin.review_decisions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references azcade_admin.identities(id),
  game_id uuid not null references azcade_builder.games(id),
  revision_id uuid,
  outcome text not null check (outcome in ('approve', 'requestChanges', 'unpublish')),
  reason text check (reason is null or length(btrim(reason)) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (game_id, revision_id) references azcade_builder.revisions(game_id, id),
  check ((outcome = 'unpublish') or (revision_id is not null)),
  check ((outcome <> 'requestChanges') or (reason is not null and length(btrim(reason)) between 1 and 1000))
);

create index admin_review_decisions_revision_idx
  on azcade_admin.review_decisions(revision_id, created_at desc, id desc)
  where revision_id is not null;

create index admin_review_decisions_game_idx
  on azcade_admin.review_decisions(game_id, created_at desc, id desc);

create trigger immutable_admin_review_decisions
  before update or delete or truncate on azcade_admin.review_decisions
  for each statement execute function azcade_admin.immutable_audit();

-- Security-definer lookup used by azcade_builder.check_review_projection() so
-- builder-side review triggers remain security invoker without exposing
-- azcade_admin.review_decisions to service_role.
create function azcade_admin.latest_review_decision_outcome(p_revision_id uuid)
returns table (
  outcome text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.outcome, d.created_at
  from azcade_admin.review_decisions d
  where d.revision_id = p_revision_id
    and d.outcome in ('approve', 'requestChanges')
  order by d.created_at desc, d.id desc
  limit 1;
$$;

-- Extend review projection check to recognize both legacy builder review_decisions
-- and azcade_admin.review_decisions without relaxing projection integrity.
create or replace function azcade_builder.check_review_projection() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  revision uuid;
  state text;
  head uuid;
  actual uuid;
  outcome text;
  builder_at timestamptz;
  admin_outcome text;
  admin_at timestamptz;
begin
  if tg_table_name = 'revisions' then
    revision := new.id;
  else
    revision := new.revision_id;
  end if;

  select review_state, latest_decision_id into state, head
  from azcade_builder.revisions
  where id = revision;

  select d.id, d.outcome, d.created_at into actual, outcome, builder_at
  from azcade_builder.review_decisions d
  where d.revision_id = revision
  order by d.created_at desc, d.id desc
  limit 1;

  select a.outcome, a.created_at into admin_outcome, admin_at
  from azcade_admin.latest_review_decision_outcome(revision) a;

  if head is distinct from actual then
    raise exception using errcode = '23514', message = 'Review projection does not match history';
  end if;

  if admin_outcome is not null and (actual is null or admin_at >= builder_at) then
    if state is distinct from (case admin_outcome
      when 'approve' then 'approved'
      when 'requestChanges' then 'changesRequested'
    end) then
      raise exception using errcode = '23514', message = 'Review projection does not match history';
    end if;
  else
    if (head is null and state not in ('draft', 'inReview')) or
      (head is not null and state is distinct from (case outcome
        when 'approve' then 'approved'
        when 'requestChanges' then 'changesRequested'
        when 'reject' then 'rejected'
      end)) then
      raise exception using errcode = '23514', message = 'Review projection does not match history';
    end if;
  end if;

  return null;
end;
$$;

create function azcade_admin.list_review_queue(p_admin_id uuid)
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
    where a.game_id = g.id
      and a.revision_id = r.id
      and a.status = 'uploaded'
      and a.confirmed_at is not null
    order by a.confirmed_at desc, a.id desc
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

create function azcade_admin.approve_and_publish_revision(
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
    where a.game_id = p_game_id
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

create function azcade_admin.reject_revision(
  p_admin_id uuid,
  p_game_id uuid,
  p_revision_id uuid,
  p_reason text
)
returns table (
  game_id uuid,
  revision_id uuid,
  review_state text,
  reason text,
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
  v_reason text;
  v_version bigint;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Admin authorization requires READ COMMITTED';
  end if;

  if p_admin_id is null or p_game_id is null or p_revision_id is null then
    raise exception using errcode = '22023', message = 'BAD_REQUEST: Missing required parameter';
  end if;

  v_reason := btrim(coalesce(p_reason, ''));
  if length(v_reason) < 1 or length(v_reason) > 1000 then
    raise exception using errcode = '22023', message = 'BAD_REQUEST: Reason must be between 1 and 1000 characters';
  end if;

  select * into v_identity
  from azcade_admin.identities
  where id = p_admin_id
  for update;

  if not found or not v_identity.active or not exists (
    select 1
    from azcade_admin.roles
    where admin_id = p_admin_id
      and role = 'Reviewer'
  ) then
    raise exception using errcode = '42501', message = 'FORBIDDEN: Active Reviewer role required';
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

  if v_revision.submitted_at is null then
    raise exception using errcode = '23514', message = 'CONFLICT: Draft revision cannot be rejected';
  end if;

  if v_game.published_revision_id = p_revision_id then
    raise exception using errcode = '23514', message = 'CONFLICT: Unpublish live revision before rejecting';
  end if;

  insert into azcade_admin.review_decisions(admin_id, game_id, revision_id, outcome, reason)
  values (p_admin_id, p_game_id, p_revision_id, 'requestChanges', v_reason);

  update azcade_builder.revisions r
  set
    review_state = 'changesRequested',
    version = r.version + 1
  where r.id = p_revision_id
  returning r.version into strict v_version;

  update azcade_builder.games g
  set updated_at = clock_timestamp()
  where g.id = p_game_id;

  insert into azcade_admin.operator_audit(admin_id, action, operator_name)
  values (p_admin_id, 'rejectRevision:' || p_revision_id::text, session_user);

  return query
  select
    p_game_id,
    p_revision_id,
    'changesRequested'::text,
    v_reason,
    v_version;
end;
$$;

create function azcade_admin.unpublish_game(
  p_admin_id uuid,
  p_game_id uuid,
  p_reason text default null
)
returns table (
  game_id uuid,
  unpublished boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_identity azcade_admin.identities;
  v_game azcade_builder.games;
  v_reason text;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Admin authorization requires READ COMMITTED';
  end if;

  if p_admin_id is null or p_game_id is null then
    raise exception using errcode = '22023', message = 'BAD_REQUEST: Missing required parameter';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is not null and length(v_reason) > 1000 then
    raise exception using errcode = '22023', message = 'BAD_REQUEST: Reason must be at most 1000 characters';
  end if;

  select * into v_identity
  from azcade_admin.identities
  where id = p_admin_id
  for update;

  if not found or not v_identity.active or not exists (
    select 1
    from azcade_admin.roles
    where admin_id = p_admin_id
      and role = 'Publisher'
  ) then
    raise exception using errcode = '42501', message = 'FORBIDDEN: Active Publisher role required';
  end if;

  select * into v_game
  from azcade_builder.games
  where id = p_game_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: Game not found';
  end if;

  update azcade_builder.games g
  set
    published_revision_id = null,
    updated_at = clock_timestamp()
  where g.id = p_game_id;

  insert into azcade_admin.review_decisions(admin_id, game_id, revision_id, outcome, reason)
  values (p_admin_id, p_game_id, v_game.published_revision_id, 'unpublish', v_reason);

  insert into azcade_admin.operator_audit(admin_id, action, operator_name)
  values (p_admin_id, 'unpublishGame:' || p_game_id::text, session_user);

  return query
  select
    p_game_id,
    true;
end;
$$;

alter table azcade_admin.review_decisions enable row level security;

revoke all on azcade_admin.review_decisions
  from public, anon, authenticated, service_role;

revoke all on function
  azcade_admin.latest_review_decision_outcome(uuid),
  azcade_admin.list_review_queue(uuid),
  azcade_admin.approve_and_publish_revision(uuid, uuid, uuid),
  azcade_admin.reject_revision(uuid, uuid, uuid, text),
  azcade_admin.unpublish_game(uuid, uuid, text)
  from public, anon, authenticated, service_role;

grant execute on function
  azcade_admin.latest_review_decision_outcome(uuid),
  azcade_admin.list_review_queue(uuid),
  azcade_admin.approve_and_publish_revision(uuid, uuid, uuid),
  azcade_admin.reject_revision(uuid, uuid, uuid, text),
  azcade_admin.unpublish_game(uuid, uuid, text)
  to service_role;

commit;
