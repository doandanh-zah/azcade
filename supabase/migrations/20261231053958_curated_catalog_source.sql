begin;
lock table azcade_builder.games in share row exclusive mode;
create schema azcade_curated;
revoke all on schema azcade_curated from public,anon,authenticated,service_role;
grant usage on schema azcade_curated to service_role;

create function azcade_curated.plain(value jsonb) returns boolean
language sql immutable set search_path='' as $$
 select value='null'::jsonb or (jsonb_typeof(value)='string' and length(value#>>'{}')<=16000 and translate(value#>>'{}',E'\n\r\t','') !~ '[<>[:cntrl:]]')
$$;
-- Authoring accepts public static HTTPS resources only. Approval/evidence remains
-- a separate operator responsibility; URL syntax does not establish media rights.
create function azcade_curated.https(value jsonb) returns boolean
language sql immutable set search_path='' as $$
 select value='null'::jsonb or (jsonb_typeof(value)='string' and length(value#>>'{}')<=2048
  and (value#>>'{}') ~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(/[^[:space:]<>?#@]*)?$')
$$;
create function azcade_curated.valid_details(data jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare key text; value jsonb; caps jsonb; entry jsonb; limits jsonb;
begin
 if jsonb_typeof(data) is distinct from 'object' then return false; end if;
 for key,value in select * from jsonb_each(data) loop
  if key not in ('descriptionLong','trailer','supportUrl','relatedGameSlugs','awards','copyright','capabilities') then return false; end if;
  if key in ('descriptionLong','copyright') and not azcade_curated.plain(value) then return false; end if;
  if key='supportUrl' and not azcade_curated.https(value) then return false; end if;
 end loop;
 if data ? 'trailer' and data->'trailer'<>'null'::jsonb then
  entry:=data->'trailer';
  if jsonb_typeof(entry)<>'object' or not(entry ?& array['url','posterUrl','durationSeconds']) or entry-array['url','posterUrl','durationSeconds']<>'{}'::jsonb
   or entry->'url'='null'::jsonb or not azcade_curated.https(entry->'url') or not azcade_curated.https(entry->'posterUrl')
   or (entry->'durationSeconds'<>'null'::jsonb and (jsonb_typeof(entry->'durationSeconds')<>'number' or (entry->>'durationSeconds')::numeric<0 or (entry->>'durationSeconds')::numeric>9007199254740991)) then return false; end if;
 end if;
 if data ? 'relatedGameSlugs' and data->'relatedGameSlugs'<>'null'::jsonb then
  if jsonb_typeof(data->'relatedGameSlugs')<>'array' or jsonb_array_length(data->'relatedGameSlugs')>100 then return false; end if;
  for entry in select * from jsonb_array_elements(data->'relatedGameSlugs') loop
   if jsonb_typeof(entry)<>'string' or length(entry#>>'{}') not between 1 and 160 or (entry#>>'{}') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then return false; end if;
  end loop;
 end if;
 if data ? 'awards' and data->'awards'<>'null'::jsonb then
  if jsonb_typeof(data->'awards')<>'array' or jsonb_array_length(data->'awards')>50 then return false; end if;
  for entry in select * from jsonb_array_elements(data->'awards') loop
   if jsonb_typeof(entry)<>'object' or not(entry ?& array['title','issuer','awardedAt','evidenceUrl']) or entry-array['title','issuer','awardedAt','evidenceUrl']<>'{}'::jsonb
    or jsonb_typeof(entry->'title')<>'string' or jsonb_typeof(entry->'issuer')<>'string'
    or not azcade_curated.plain(entry->'title') or not azcade_curated.plain(entry->'issuer')
    or length(btrim(entry->>'title',E' \n\r\t'))=0 or length(btrim(entry->>'issuer',E' \n\r\t'))=0
    or entry->'evidenceUrl'='null'::jsonb or not azcade_curated.https(entry->'evidenceUrl')
    or (entry->'awardedAt'<>'null'::jsonb and (jsonb_typeof(entry->'awardedAt')<>'string' or (entry->>'awardedAt') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$')) then return false; end if;
   if entry->'awardedAt'<>'null'::jsonb then perform (entry->>'awardedAt')::timestamptz; end if;
  end loop;
 end if;
 caps:=data->'capabilities';
 if caps is not null and caps<>'null'::jsonb then
  if jsonb_typeof(caps)<>'object' or caps-array['orientation','offlineSupported','oneHandedSupported','sessionMinutes','playModes','preferenceTags']<>'{}'::jsonb then return false; end if;
  if caps ? 'orientation' and caps->'orientation'<>'null'::jsonb and caps->>'orientation' not in ('portrait','landscape','both') then return false; end if;
  foreach key in array array['offlineSupported','oneHandedSupported'] loop
   if caps ? key and jsonb_typeof(caps->key) not in ('boolean','null') then return false; end if;
  end loop;
  limits:=caps->'sessionMinutes';
  if limits is not null and limits<>'null'::jsonb then
   if jsonb_typeof(limits)<>'object' or not(limits ?& array['min','max']) or limits-array['min','max']<>'{}'::jsonb
    or jsonb_typeof(limits->'min')<>'number' or jsonb_typeof(limits->'max')<>'number' then return false; end if;
   if (limits->>'min')::numeric<0 or (limits->>'max')::numeric>9007199254740991 or (limits->>'min')::numeric>(limits->>'max')::numeric
    or trunc((limits->>'min')::numeric)<>(limits->>'min')::numeric or trunc((limits->>'max')::numeric)<>(limits->>'max')::numeric then return false; end if;
  end if;
  foreach key in array array['playModes','preferenceTags'] loop
   if caps ? key and caps->key<>'null'::jsonb then
    if jsonb_typeof(caps->key)<>'array' then return false; end if;
    for entry in select * from jsonb_array_elements(caps->key) loop
     if jsonb_typeof(entry)<>'string' then return false; end if;
     if key='playModes' and entry#>>'{}' not in ('singlePlayer','localMultiplayer','onlineMultiplayer') then return false; end if;
     if key='preferenceTags' and entry#>>'{}' not in ('quick-runs','slow-cozy','puzzles','racing','tactics') then return false; end if;
    end loop;
   end if;
  end loop;
 end if;
 return true;
exception when others then return false;
end $$;
create table azcade_curated.clock (
 singleton boolean primary key default true check(singleton),
 version bigint not null check(version between 0 and 9007199254740991),
 changed_at timestamptz not null default clock_timestamp()
);
insert into azcade_curated.clock(singleton,version) values(true,0);
create table azcade_curated.details_publications (
 id uuid primary key default gen_random_uuid(),
 game_id uuid not null,
 revision_id uuid not null,
 data jsonb not null check(azcade_curated.valid_details(data)),
 owner_approval text not null check(length(btrim(owner_approval)) between 1 and 1000),
 editor_approval text not null check(length(btrim(editor_approval)) between 1 and 1000),
 media_rights text,
 published_at timestamptz not null default clock_timestamp(),
 version bigint not null unique,
 foreign key(game_id,revision_id) references azcade_builder.revisions(game_id,id),
 check(data->'trailer' is null or data->'trailer'='null'::jsonb or coalesce(length(btrim(media_rights))>0,false))
);
create index curated_details_lookup on azcade_curated.details_publications(game_id,revision_id,version desc);
create function azcade_curated.immutable_publication() returns trigger
language plpgsql set search_path='' as $$ begin raise exception 'Curated publication is immutable'; end $$;
create trigger curated_immutable before update or delete or truncate on azcade_curated.details_publications
 for each statement execute function azcade_curated.immutable_publication();
create function azcade_curated.publication_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.published_revision_id is distinct from old.published_revision_id then
  update azcade_curated.clock set version=version+1,changed_at=clock_timestamp();
 end if;
 return new;
end $$;
create trigger curated_publication_changed after update of published_revision_id on azcade_builder.games
 for each row execute function azcade_curated.publication_changed();

create function azcade_curated.publish_details(p_game uuid,p_revision uuid,p_data jsonb,p_owner_approval text,p_editor_approval text,p_media_rights text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v bigint; id uuid;
begin
 perform 1 from azcade_builder.games g join azcade_builder.revisions r on r.id=g.published_revision_id
  where g.id=p_game and r.id=p_revision and r.game_id=g.id and r.review_state='approved' for update of g;
 if not found then raise exception 'CURRENT_PUBLICATION_REQUIRED'; end if;
 update azcade_curated.clock set version=version+1,changed_at=clock_timestamp() returning version into v;
 insert into azcade_curated.details_publications(game_id,revision_id,data,owner_approval,editor_approval,media_rights,version)
  values(p_game,p_revision,p_data,p_owner_approval,p_editor_approval,p_media_rights,v) returning details_publications.id into id;
 return id;
end $$;

-- STABLE uses the calling statement's single MVCC snapshot for live pointers,
-- exact-revision source and related games. No persistent rows are written by GET.
create function azcade_curated.read_details(p_slug text) returns jsonb
language sql stable security definer set search_path='' set timezone='UTC' as $$
 with live as materialized (
  select g.id,g.slug,g.published_revision_id from azcade_builder.games g
  join azcade_builder.revisions r on r.id=g.published_revision_id and r.game_id=g.id
  join azcade_builder.r2_artifacts a on a.id=r.r2_artifact_id and a.game_id=g.id and a.revision_id=r.id
  where r.review_state='approved' and a.status='uploaded' and a.confirmed_at is not null
 ), source as (
  select g.*,d.id source_id,d.data,d.published_at from live g
  left join lateral(select * from azcade_curated.details_publications d where d.game_id=g.id and d.revision_id=g.published_revision_id order by version desc limit 1) d on true
  where g.slug=p_slug
 ), projection as (
  select jsonb_build_object('gameId',s.id,'slug',s.slug,'availability',case when source_id is null then 'notProvided' else 'available' end,
   'descriptionLong',data->'descriptionLong','trailer',data->'trailer','supportUrl',data->'supportUrl','copyright',data->'copyright','awards',data->'awards',
   'relatedGameSlugs',case when data->'relatedGameSlugs' is null or data->'relatedGameSlugs'='null'::jsonb then null else
    (select coalesce(jsonb_agg(e.value order by e.ordinality),'[]') from jsonb_array_elements(data->'relatedGameSlugs') with ordinality e(value,ordinality)
     where exists(select 1 from live l where l.slug=e.value#>>'{}' and l.id<>s.id)) end,
   'deliveryFormat','androidApk','capabilities',jsonb_build_object('orientation',null,'offlineSupported',null,'oneHandedSupported',null,'sessionMinutes',null,'playModes',null,'preferenceTags',null)||coalesce(nullif(data->'capabilities','null'::jsonb),'{}'),
   'capabilitiesProvenance',case when data->'capabilities' is null or data->'capabilities'='null'::jsonb then null else jsonb_build_object('source','publisherDeclaration','revisionId',s.published_revision_id,'updatedAt',s.published_at) end) body
  from source s
 ) select body||jsonb_build_object('snapshotId',md5(body::text||c.version::text)::uuid,'asOf',c.changed_at)
 from projection cross join azcade_curated.clock c
$$;
alter table azcade_curated.clock enable row level security;
alter table azcade_curated.details_publications enable row level security;
revoke all on all tables in schema azcade_curated from public,anon,authenticated,service_role;
revoke all on all functions in schema azcade_curated from public,anon,authenticated,service_role;
grant execute on function azcade_curated.read_details(text) to service_role;
commit;
