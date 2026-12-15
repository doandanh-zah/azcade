begin;
create table azcade_builder.games (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references azcade_builder.identities(id),
  slug text not null unique check (length(slug) > 0),
  draft_revision_id uuid,
  published_revision_id uuid,
  updated_at timestamptz not null default now()
);
create index on azcade_builder.games(owner_id);
create table azcade_builder.revisions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references azcade_builder.games(id),
  version bigint not null default 1 check (version between 1 and 9007199254740991),
  metadata jsonb not null check (jsonb_typeof(metadata) = 'object'
    and metadata ? 'name' and jsonb_typeof(metadata->'name') = 'string'),
  artifact_reference uuid,
  review_state text not null default 'draft'
    check (review_state in ('draft','inReview','changesRequested','rejected','approved')),
  publication jsonb check (jsonb_typeof(publication) = 'object'),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  predecessor_revision_id uuid,
  unique (game_id, id),
  foreign key (game_id, predecessor_revision_id) references azcade_builder.revisions(game_id,id),
  check (predecessor_revision_id is distinct from id),
  check ((review_state = 'draft') = (submitted_at is null)),
  check (submitted_at is null or submitted_at >= created_at)
);
create unique index one_unsubmitted_draft on azcade_builder.revisions(game_id)
  where submitted_at is null;
alter table azcade_builder.games
  add foreign key (id,draft_revision_id) references azcade_builder.revisions(game_id,id),
  add foreign key (id,published_revision_id) references azcade_builder.revisions(game_id,id);

create table azcade_builder.game_audit (
  id uuid primary key default gen_random_uuid(),
  actor_builder_id uuid not null references azcade_builder.identities(id),
  action text not null check (length(action) > 0),
  game_id uuid not null references azcade_builder.games(id),
  revision_id uuid,
  created_at timestamptz not null default now(),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  foreign key (game_id,revision_id) references azcade_builder.revisions(game_id,id)
);
create index on azcade_builder.game_audit(game_id,created_at);
create table azcade_builder.game_operations (
  id uuid not null unique default gen_random_uuid(),
  builder_id uuid not null references azcade_builder.identities(id),
  route text not null check (length(route) > 0),
  idempotency_key text not null check (length(idempotency_key) > 0),
  canonical_body_hash text not null check (canonical_body_hash ~ '^[0-9a-f]{64}$'),
  original_status integer not null check (original_status between 100 and 599),
  original_result jsonb not null,
  resource_etag text,
  created_at timestamptz not null default now(),
  primary key (builder_id,route,idempotency_key)
);

create function azcade_builder.guard_game_identity() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (new.id,new.owner_id,new.slug) is distinct from (old.id,old.owner_id,old.slug) then
    raise exception using errcode = '23514', message = 'Game identity is immutable';
  end if;
  return new;
end;
$$;
create trigger guard_game_identity before update on azcade_builder.games
  for each row execute function azcade_builder.guard_game_identity();
create function azcade_builder.guard_revision_snapshot() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = '23514', message = 'Revision history cannot be deleted';
  end if;
  if (new.id,new.game_id,new.created_at,new.predecessor_revision_id) is distinct from
     (old.id,old.game_id,old.created_at,old.predecessor_revision_id)
     or (old.submitted_at is not null and
       (new.metadata,new.artifact_reference,new.submitted_at) is distinct from
       (old.metadata,old.artifact_reference,old.submitted_at)) then
    raise exception using errcode = '23514', message = 'Revision snapshot is immutable';
  end if;
  return new;
end;
$$;
create trigger guard_revision_snapshot before update or delete on azcade_builder.revisions
  for each row execute function azcade_builder.guard_revision_snapshot();
create function azcade_builder.guard_game_record() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  raise exception using errcode = '23514', message = 'Record is append only';
end;
$$;
create trigger guard_game_audit before update or delete on azcade_builder.game_audit
  for each row execute function azcade_builder.guard_game_record();
create trigger guard_game_operations before update or delete on azcade_builder.game_operations
  for each row execute function azcade_builder.guard_game_record();

alter table azcade_builder.games enable row level security;
alter table azcade_builder.revisions enable row level security;
alter table azcade_builder.game_audit enable row level security;
alter table azcade_builder.game_operations enable row level security;
revoke all on azcade_builder.games, azcade_builder.revisions,
  azcade_builder.game_audit, azcade_builder.game_operations from public, anon, authenticated;
grant select,insert,update on azcade_builder.games, azcade_builder.revisions to service_role;
grant select,insert on azcade_builder.game_audit, azcade_builder.game_operations to service_role;
revoke all on function azcade_builder.guard_game_identity(),
  azcade_builder.guard_revision_snapshot(), azcade_builder.guard_game_record()
  from public, anon, authenticated;
grant execute on function azcade_builder.guard_game_identity(),
  azcade_builder.guard_revision_snapshot(), azcade_builder.guard_game_record() to service_role;
commit;
