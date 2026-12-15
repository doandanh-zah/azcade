begin;
-- Activation is privileged provisioning, never inferred from a documented plan.
create table azcade_builder.artifact_policy (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  enforced_cap bigint check (enforced_cap between 1 and 52428800),
  verified_at timestamptz,
  evidence_reference uuid,
  effective_cap_approved boolean not null default false,
  check (not enabled or (enforced_cap is not null and verified_at is not null
    and evidence_reference is not null and effective_cap_approved
    and 314572800 >= 6 * enforced_cap))
);
insert into azcade_builder.artifact_policy(id) values(true);
create table azcade_builder.artifact_uploads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references azcade_builder.identities(id),
  game_id uuid not null,
  revision_id uuid not null,
  cap_bytes bigint not null check (cap_bytes between 1 and 52428800),
  declared_bytes bigint not null check (declared_bytes > 0 and declared_bytes <= cap_bytes),
  declared_sha256 text not null check (declared_sha256 ~ '^[0-9a-f]{64}$'),
  staging_key text not null unique,
  final_key text not null unique,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  -- Nullable until the provider adapter records the ORIGINAL grant, encrypted.
  capability_ciphertext bytea,
  capability_nonce bytea,
  capability_key_version integer,
  staging_charge bigint not null,
  copy_charge bigint not null,
  copy_unresolved boolean not null default true,
  foreign key (game_id,revision_id) references azcade_builder.revisions(game_id,id),
  unique (id,game_id,revision_id),
  check (expires_at > created_at),
  check (staging_key = 'staging/' || id::text and final_key = 'final/' || id::text),
  check (staging_charge = cap_bytes and copy_charge between 0 and cap_bytes),
  check ((capability_ciphertext is null and capability_nonce is null and capability_key_version is null)
    or (octet_length(capability_ciphertext) > 0 and octet_length(capability_nonce) > 0
      and capability_key_version > 0 and capability_ciphertext is not null
      and capability_nonce is not null and capability_key_version is not null))
);
create index on azcade_builder.artifact_uploads(owner_id);
create table azcade_builder.artifacts (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null unique,
  game_id uuid not null,
  revision_id uuid not null,
  verified_bytes bigint check (verified_bytes > 0 and verified_bytes <= 52428800),
  verified_sha256 text check (verified_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending' check (status in ('pending','passed','failed','quarantined')),
  failure_code text check (failure_code in ('size','digest','apk','signature','toolchain')),
  foreign key (upload_id,game_id,revision_id)
    references azcade_builder.artifact_uploads(id,game_id,revision_id),
  check ((verified_bytes is null) = (verified_sha256 is null)),
  check (status <> 'passed' or (verified_bytes is not null and failure_code is null)),
  check (status not in ('failed','quarantined') or failure_code is not null)
);
create table azcade_builder.artifact_jobs (
  id uuid primary key default gen_random_uuid(),
  artifact_id uuid not null unique references azcade_builder.artifacts(id),
  status text not null default 'pending' check (status in ('pending','leased','completed','failed')),
  lease_id uuid,
  lease_expires_at timestamptz,
  check ((status = 'leased') = (lease_id is not null and lease_expires_at is not null)),
  check ((lease_id is null) = (lease_expires_at is null))
);
-- Records are append-only in this foundation. No release, completion, lease or
-- capability-writing command exists until its provider/worker adapter is reviewed.
create trigger guard_artifact_uploads before update or delete on azcade_builder.artifact_uploads
  for each row execute function azcade_builder.guard_game_record();
create trigger guard_artifacts before update or delete on azcade_builder.artifacts
  for each row execute function azcade_builder.guard_game_record();
create trigger guard_artifact_jobs before update or delete on azcade_builder.artifact_jobs
  for each row execute function azcade_builder.guard_game_record();

-- Internal transaction primitive, NOT a public RPC or an HTTP command adapter.
-- Caller must wrap this, sanitized audit and P2 operation receipt in one transaction.
create function azcade_builder.reserve_artifact(
  actor uuid, expected_game uuid, expected_revision uuid, byte_length bigint, sha256 text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  policy azcade_builder.artifact_policy;
  owner_bytes bigint;
  global_bytes bigint;
  active_count bigint;
  upload_id uuid := gen_random_uuid();
  sampled_at timestamptz;
begin
  -- One global lock serializes every admission; owner and game follow it.
  select * into strict policy from azcade_builder.artifact_policy where id for update;
  if not policy.enabled then
    raise exception using errcode = 'P0001', message = 'PILOT_NOT_ACTIVE';
  end if;
  perform 1 from azcade_builder.identities where id = actor for update;
  perform 1 from azcade_builder.games g join azcade_builder.revisions r
    on r.id = g.draft_revision_id and r.game_id = g.id
    where g.id = expected_game and g.owner_id = actor and r.id = expected_revision
      and r.submitted_at is null and r.review_state = 'draft' for update of g,r;
  if not found then
    raise exception using errcode = '23514', message = 'Owned current editable draft required';
  end if;
  if byte_length is null or byte_length < 1 or byte_length > policy.enforced_cap
    or sha256 is null or sha256 !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '23514', message = 'Invalid declared artifact identity';
  end if;
  sampled_at := clock_timestamp();
  select coalesce(sum(staging_charge + copy_charge),0),
    coalesce(sum(staging_charge + copy_charge) filter (where owner_id = actor),0),
    count(*) filter (where owner_id = actor and (expires_at > sampled_at or copy_unresolved))
    into global_bytes,owner_bytes,active_count from azcade_builder.artifact_uploads;
  if owner_bytes + 2 * policy.enforced_cap > 314572800
    or global_bytes + 2 * policy.enforced_cap > 536870912 or active_count >= 3 then
    raise exception using errcode = 'P0001', message = 'PILOT_NOT_ACTIVE';
  end if;
  insert into azcade_builder.artifact_uploads(id,owner_id,game_id,revision_id,cap_bytes,
    declared_bytes,declared_sha256,staging_key,final_key,created_at,expires_at,staging_charge,copy_charge)
    values(upload_id,actor,expected_game,expected_revision,policy.enforced_cap,byte_length,sha256,
      'staging/' || upload_id::text,'final/' || upload_id::text,sampled_at,
      sampled_at + interval '2 hours',policy.enforced_cap,policy.enforced_cap);
  return upload_id;
end;
$$;
alter table azcade_builder.artifact_policy enable row level security;
alter table azcade_builder.artifact_uploads enable row level security;
alter table azcade_builder.artifacts enable row level security;
alter table azcade_builder.artifact_jobs enable row level security;
revoke all on azcade_builder.artifact_policy,azcade_builder.artifact_uploads,
  azcade_builder.artifacts,azcade_builder.artifact_jobs from public,anon,authenticated,service_role;
-- No direct ledger insert/update grants: only provisioning may change policy.
-- Invoker primitive needs insert privileges, so trusted service can insert rows;
-- all HTTP authorization must therefore remain in its reviewed adapter.
grant select,update on azcade_builder.artifact_policy to service_role;
grant select on azcade_builder.artifact_uploads,azcade_builder.artifacts,
  azcade_builder.artifact_jobs to service_role;
grant insert on azcade_builder.artifact_uploads,azcade_builder.artifacts,
  azcade_builder.artifact_jobs to service_role;
revoke all on function azcade_builder.reserve_artifact(uuid,uuid,uuid,bigint,text)
  from public,anon,authenticated;
grant execute on function azcade_builder.reserve_artifact(uuid,uuid,uuid,bigint,text) to service_role;
commit;
