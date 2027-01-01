begin;

-- Fence publication writers throughout baseline capture and trigger installation.
lock table azcade_builder.games in share row exclusive mode;

create schema azcade_releases;
revoke all on schema azcade_releases from public,anon,authenticated,service_role;
grant usage on schema azcade_releases to service_role;

-- This row is transactional, unlike a sequence: committed heads cannot have gaps
-- belonging to still-uncommitted publishers. Snapshot readers never lock games.
create table azcade_releases.head (
  singleton boolean primary key default true check (singleton),
  version bigint not null check (version between 0 and 9007199254740991)
);
insert into azcade_releases.head values(true,0);
create table azcade_releases.identity_proofs (
  revision_id uuid primary key references azcade_builder.revisions(id),
  artifact_id uuid not null references azcade_builder.r2_artifacts(id),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  byte_length bigint not null check (byte_length > 0),
  package_name text not null check (package_name ~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$'),
  version_name text not null check (length(btrim(version_name)) between 1 and 128),
  version_code bigint not null check (version_code between 1 and 9007199254740991),
  certificate_sha256 text not null check (certificate_sha256 ~ '^[a-f0-9]{64}$'),
  profile_id text not null check (length(btrim(profile_id)) between 1 and 128),
  evidence_reference text not null check (length(btrim(evidence_reference)) between 1 and 1024),
  verified_at timestamptz not null default clock_timestamp()
);
create table azcade_releases.journal (
  event_id bigint primary key check (event_id between 1 and 9007199254740991),
  game_id uuid not null,
  revision_id uuid,
  published_at timestamptz,
  item jsonb not null check (jsonb_typeof(item)='object')
);
create function azcade_releases.immutable_source() returns trigger
language plpgsql security invoker set search_path='' as $$
begin raise exception 'Release source is append only'; end $$;
create trigger immutable_release_journal before update or delete or truncate on azcade_releases.journal
 for each statement execute function azcade_releases.immutable_source();
create trigger immutable_release_proofs before update or delete or truncate on azcade_releases.identity_proofs
 for each statement execute function azcade_releases.immutable_source();
create index release_journal_game on azcade_releases.journal(game_id,event_id desc);
create table azcade_releases.snapshots (
  id uuid primary key default gen_random_uuid(),
  resource text not null check(resource in ('releases','versions')),
  slug text not null,
  head_version bigint not null,
  page_limit integer not null check(page_limit between 1 and 50),
  bucket bigint not null,
  as_of timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp()+interval '10 minutes',
  unique(resource,slug,head_version,page_limit,bucket)
);
create table azcade_releases.snapshot_items (
  snapshot_id uuid references azcade_releases.snapshots(id) on delete cascade,
  ordinal bigint not null,
  item jsonb not null,
  primary key(snapshot_id,ordinal)
);
create table azcade_releases.cursors (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references azcade_releases.snapshots(id) on delete cascade,
  next_index bigint not null check(next_index > 0),
  unique(snapshot_id,next_index)
);

-- Called under the game's existing publication lock. Do not take revision or
-- artifact row locks here: native invalidation already holds registration locks.
create function azcade_releases.project(p_game uuid,p_revision uuid,p_published_at timestamptz,p_withdrawn_at timestamptz default null)
returns void language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare g record; a record; proof azcade_releases.identity_proofs; release jsonb;
 v bigint; pv bigint; stamp timestamptz:=clock_timestamp();
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_REQUIRED'; end if;
 select id,slug into strict g from azcade_builder.games where id=p_game;
 if p_revision is not null then
  select r.id,r.metadata,obj.id artifact_id,obj.sha256,obj.byte_length into strict a
  from azcade_builder.revisions r join azcade_builder.r2_artifacts obj on obj.id=r.r2_artifact_id
  where r.id=p_revision and r.game_id=p_game and obj.game_id=p_game and obj.revision_id=r.id
   and obj.status='uploaded' and obj.confirmed_at is not null;
  select * into proof from azcade_releases.identity_proofs where revision_id=p_revision
   and artifact_id=a.artifact_id and sha256=a.sha256 and byte_length=a.byte_length;
  release:=jsonb_build_object('publishedRevisionId',p_revision,'artifactId',a.artifact_id,
   'apkSha256',a.sha256,'byteLength',proof.byte_length,'publishedAt',p_published_at,
   'packageName',proof.package_name,'versionName',proof.version_name,'versionCode',proof.version_code,
   'signingCertificateSha256',proof.certificate_sha256,
   'identityVerification',jsonb_build_object('status',case when proof.revision_id is null then 'unverified' else 'verified' end,
    'verifiedAt',proof.verified_at,'verificationProfileId',proof.profile_id),
   'releaseNotes',case when jsonb_typeof(a.metadata->'releaseNotes')='string' then a.metadata->>'releaseNotes' else null end);
 elsif not exists(select 1 from azcade_releases.journal where game_id=p_game) then
  return; -- Absence of a current pointer alone is not evidence of past publicity.
 end if;
 update azcade_releases.head set version=version+1 returning version into v;
 select coalesce(max((item->>'publicationVersion')::bigint),0)+1 into pv from azcade_releases.journal where game_id=p_game;
 insert into azcade_releases.journal values(v,p_game,p_revision,p_published_at,
  jsonb_build_object('gameId',p_game,'slug',g.slug,'publicationVersion',pv,
   'state',case when p_revision is null then 'withdrawn' else 'live' end,'changedAt',stamp,
   'release',release,'withdrawal',case when p_revision is null then
    jsonb_build_object('effectiveAt',coalesce(p_withdrawn_at,stamp),'reasonCode','publisherWithdrawn') else null end));
end $$;

-- Historical visibility needs affirmative, atomic publish evidence. R2 confirm,
-- review approval and games.updated_at do not establish a publication date.
do $$
declare g record; r record; stamp timestamptz;
begin
 for g in select id,published_revision_id from azcade_builder.games order by id loop
  for r in select rev.id,min(a.created_at) published_at
   from azcade_builder.revisions rev join azcade_admin.operator_audit a on a.action='approveAndPublish:'||rev.id::text
   where rev.game_id=g.id and rev.id is distinct from g.published_revision_id
   group by rev.id order by min(a.created_at),rev.id loop
   perform azcade_releases.project(g.id,r.id,r.published_at);
  end loop;
  if g.published_revision_id is not null then
   select min(created_at) into stamp from azcade_admin.operator_audit where action='approveAndPublish:'||g.published_revision_id::text;
   perform azcade_releases.project(g.id,g.published_revision_id,stamp);
  elsif exists(select 1 from azcade_releases.journal where game_id=g.id) then
   select max(created_at) into stamp from azcade_admin.review_decisions where game_id=g.id and outcome='unpublish' and revision_id is not null;
   if stamp is null then raise exception 'Release history requires explicit withdrawal provenance reconciliation'; end if;
   perform azcade_releases.project(g.id,null,null,stamp);
  end if;
 end loop;
end $$;

create function azcade_releases.publication_changed() returns trigger
language plpgsql security definer set search_path='' set timezone='UTC' as $$
begin
 if new.published_revision_id is distinct from old.published_revision_id then
  perform azcade_releases.project(new.id,new.published_revision_id,case when new.published_revision_id is not null then clock_timestamp() else null end);
 end if;
 return new;
end $$;
create trigger release_publication_changed after update of published_revision_id on azcade_builder.games
 for each row execute function azcade_releases.publication_changed();

-- Database-owner operation only. Evidence must identify independently inspected
-- exact APK bytes and tool/profile. It is not an HTTP client declaration.
create function azcade_releases.record_identity_proof(p_game uuid,p_revision uuid,p_sha256 text,p_bytes bigint,
 p_package text,p_version_name text,p_version_code bigint,p_certificate text,p_profile text,p_evidence text)
returns void language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare a record; stamp timestamptz;
begin
 perform 1 from azcade_builder.games where id=p_game and published_revision_id=p_revision for update;
 if not found then raise exception 'CURRENT_PUBLICATION_REQUIRED'; end if;
 select r.r2_artifact_id,obj.sha256,obj.byte_length into strict a from azcade_builder.revisions r
 join azcade_builder.r2_artifacts obj on obj.id=r.r2_artifact_id where r.id=p_revision and r.game_id=p_game;
 if a.sha256 is distinct from p_sha256 or a.byte_length is distinct from p_bytes then raise exception 'APK_EVIDENCE_MISMATCH'; end if;
 insert into azcade_releases.identity_proofs values(p_revision,a.r2_artifact_id,p_sha256,p_bytes,p_package,p_version_name,p_version_code,p_certificate,p_profile,p_evidence,clock_timestamp());
 select published_at into stamp from azcade_releases.journal where game_id=p_game and revision_id=p_revision order by event_id desc limit 1;
 perform azcade_releases.project(p_game,p_revision,stamp);
end $$;

create function azcade_releases.get_game_release(p_slug text) returns jsonb
language sql stable security definer set search_path='' set timezone='UTC' as $$
 select item from azcade_releases.journal where item->>'slug'=p_slug order by event_id desc limit 1
$$;

create function azcade_releases.page(p_resource text,p_slug text,p_cursor text,p_limit integer) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare s azcade_releases.snapshots; c azcade_releases.cursors; head bigint; token uuid;
 pos bigint:=0; cache_bucket bigint; next_token uuid; total bigint; result jsonb; inserted uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_REQUIRED'; end if;
 if p_limit is null or p_limit<1 or p_limit>50 then raise exception using errcode='22023',message='BAD_REQUEST'; end if;
 if p_cursor is not null then
  if p_cursor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception using errcode='22023',message='BAD_REQUEST'; end if;
  select * into c from azcade_releases.cursors where id=p_cursor::uuid;
  if not found then raise exception 'SNAPSHOT_EXPIRED'; end if;
  select * into s from azcade_releases.snapshots where id=c.snapshot_id for share;
  if not found or s.expires_at<=clock_timestamp() then raise exception 'SNAPSHOT_EXPIRED'; end if;
  if (s.resource,s.slug,s.page_limit) is distinct from (p_resource,p_slug,p_limit) then raise exception using errcode='22023',message='BAD_REQUEST'; end if;
  pos:=c.next_index;
 else
  -- Bounded cleanup. Journal/proofs are durable and are never pruned here.
  delete from azcade_releases.snapshots where id in (select id from azcade_releases.snapshots where expires_at<=clock_timestamp() order by expires_at limit 100 for update skip locked);
  cache_bucket:=floor(extract(epoch from clock_timestamp())/600)::bigint;
  select version into head from azcade_releases.head where singleton for share;
  if p_resource='versions' and not exists(select 1 from azcade_releases.journal where item->>'slug'=p_slug) then return null; end if;
  insert into azcade_releases.snapshots(resource,slug,head_version,page_limit,bucket)
   values(p_resource,p_slug,head,p_limit,cache_bucket)
   on conflict do nothing returning id into inserted;
  if inserted is not null then
   select * into s from azcade_releases.snapshots where id=inserted;
   if p_resource='releases' then
    insert into azcade_releases.snapshot_items
     select s.id,row_number() over(order by game_id),item from
      (select distinct on(game_id) game_id,item from azcade_releases.journal where event_id<=head order by game_id,event_id desc) latest;
   else
    insert into azcade_releases.snapshot_items
     select s.id,row_number() over(order by published_at desc nulls last,revision_id desc),
      release || jsonb_build_object('isCurrent',coalesce(revision_id=(select j.revision_id from azcade_releases.journal j where j.item->>'slug'=p_slug and event_id<=head order by event_id desc limit 1),false))
     from (select distinct on(revision_id) revision_id,published_at,item->'release' release
      from azcade_releases.journal where item->>'slug'=p_slug and revision_id is not null and event_id<=head order by revision_id,event_id desc) versions;
   end if;
  else
   select * into strict s from azcade_releases.snapshots where resource=p_resource and slug=p_slug and head_version=head and page_limit=p_limit
    and bucket=cache_bucket for share;
  end if;
 end if;
 select count(*) into total from azcade_releases.snapshot_items where snapshot_id=s.id;
 select coalesce(jsonb_agg(item order by ordinal),'[]') into result from azcade_releases.snapshot_items where snapshot_id=s.id and ordinal>pos and ordinal<=pos+p_limit;
 if pos+p_limit<total then
  insert into azcade_releases.cursors(snapshot_id,next_index) values(s.id,pos+p_limit)
   on conflict(snapshot_id,next_index) do update set next_index=excluded.next_index returning id into next_token;
 end if;
 result:=jsonb_build_object('snapshotId',s.id,'asOf',s.as_of,'items',result,'nextCursor',next_token);
 if p_resource='releases' then result:=result||jsonb_build_object('complete',next_token is null); end if;
 return result;
end $$;
create function azcade_releases.get_release_page(p_cursor text default null,p_limit integer default 20) returns jsonb
language sql security definer set search_path='' set timezone='UTC' as $$ select azcade_releases.page('releases','',p_cursor,p_limit) $$;
create function azcade_releases.get_release_versions(p_slug text,p_cursor text default null,p_limit integer default 20) returns jsonb
language sql security definer set search_path='' set timezone='UTC' as $$ select azcade_releases.page('versions',p_slug,p_cursor,p_limit) $$;

alter table azcade_releases.head enable row level security;
alter table azcade_releases.identity_proofs enable row level security;
alter table azcade_releases.journal enable row level security;
alter table azcade_releases.snapshots enable row level security;
alter table azcade_releases.snapshot_items enable row level security;
alter table azcade_releases.cursors enable row level security;
revoke all on all tables in schema azcade_releases from public,anon,authenticated,service_role;
revoke all on all functions in schema azcade_releases from public,anon,authenticated,service_role;
grant execute on function azcade_releases.get_game_release(text),azcade_releases.get_release_page(text,integer),azcade_releases.get_release_versions(text,text,integer) to service_role;
commit;
