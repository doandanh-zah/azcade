begin;
create table azcade_curated.studio_approvals (
 id uuid primary key default gen_random_uuid(),
 approval_reference text not null check(length(btrim(approval_reference)) between 1 and 1000),
 recorded_at timestamptz not null default clock_timestamp()
);
create trigger studio_approval_immutable before update or delete or truncate on azcade_curated.studio_approvals
 for each statement execute function azcade_curated.immutable_publication();
create function azcade_curated.approve_studio(p_approval text) returns uuid
language sql security definer set search_path='' as $$
 insert into azcade_curated.studio_approvals(approval_reference) values(p_approval) returning id
$$;
create function azcade_curated.source_date(value jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
begin
 if value='null'::jsonb then return true; end if;
 if jsonb_typeof(value) is distinct from 'string' or value#>>'{}' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$' then return false; end if;
 perform (value#>>'{}')::timestamptz;
 return true;
exception when others then return false;
end $$;
create function azcade_curated.valid_editorial(items jsonb,stories boolean) returns boolean
language plpgsql stable set search_path='' as $$
declare e jsonb; slug jsonb; k text; ids text[]:='{}'; slugs text[]; keys text[];
begin
 if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>100 or octet_length(items::text)>262144 then return false; end if;
 keys:=case when stories then array['id','studioId','title','summary','body','artwork','gameSlugs','publishedAt'] else array['id','kind','title','summary','artwork','gameSlugs','startsAt','endsAt','updatedAt'] end;
 for e in select * from jsonb_array_elements(items) loop
  if jsonb_typeof(e)<>'object' or not(e ?& keys) or e-keys<>'{}'::jsonb then return false; end if;
  if jsonb_typeof(e->'id')<>'string' or (e->>'id') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$' or e->>'id'=any(ids) then return false; end if;
  ids:=array_append(ids,e->>'id');
  if jsonb_typeof(e->'title')<>'string' or length(btrim(e->>'title',E' \n\r\t'))=0 or not azcade_curated.plain(e->'title') or not azcade_curated.plain(e->'summary') then return false; end if;
  if e->'artwork'<>'null'::jsonb then
   if jsonb_typeof(e->'artwork')<>'object' or (e->'artwork')-array['kind','url']<>'{}'::jsonb or not(e->'artwork' ?& array['kind','url'])
    or jsonb_typeof(e->'artwork'->'kind')<>'string' or e->'artwork'->>'kind'<>'url' or e->'artwork'->'url'='null'::jsonb or not azcade_curated.https(e->'artwork'->'url') then return false; end if;
  end if;
  if jsonb_typeof(e->'gameSlugs')<>'array' or jsonb_array_length(e->'gameSlugs')>100 then return false; end if;
  slugs:='{}';
  for slug in select * from jsonb_array_elements(e->'gameSlugs') loop
   if jsonb_typeof(slug)<>'string' or length(slug#>>'{}')>160 or slug#>>'{}' !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or slug#>>'{}'=any(slugs) then return false; end if;
   slugs:=array_append(slugs,slug#>>'{}');
  end loop;
  if stories then
   if jsonb_typeof(e->'studioId')<>'string' or e->>'studioId'<>((e->>'studioId')::uuid)::text or not exists(select 1 from azcade_curated.studio_approvals s where s.id=(e->>'studioId')::uuid)
    or jsonb_typeof(e->'body')<>'string' or length(btrim(e->>'body',E' \n\r\t'))=0 or not azcade_curated.plain(e->'body') or not azcade_curated.source_date(e->'publishedAt') then return false; end if;
  else
   if jsonb_typeof(e->'kind')<>'string' or e->>'kind' not in ('editorial','weekendPicks') or not azcade_curated.source_date(e->'startsAt') or not azcade_curated.source_date(e->'endsAt') or not azcade_curated.source_date(e->'updatedAt') then return false; end if;
   if e->'startsAt'<>'null'::jsonb and e->'endsAt'<>'null'::jsonb and (e->>'startsAt')::timestamptz>(e->>'endsAt')::timestamptz then return false; end if;
  end if;
 end loop;
 return true;
exception when others then return false;
end $$;
create table azcade_curated.discovery_publications (
 id uuid primary key default gen_random_uuid(),
 collections jsonb not null check(azcade_curated.valid_editorial(collections,false)),
 stories jsonb not null check(azcade_curated.valid_editorial(stories,true)),
 editor_approval text not null check(length(btrim(editor_approval)) between 1 and 1000),
 rights_reference text,
 version bigint not null unique,
 recorded_at timestamptz not null default clock_timestamp(),
 check(not jsonb_path_exists(collections||stories,'$[*] ? (@.artwork != null)') or coalesce(length(btrim(rights_reference)) between 1 and 1000,false))
);
create trigger discovery_publication_immutable before update or delete or truncate on azcade_curated.discovery_publications
 for each statement execute function azcade_curated.immutable_publication();
create function azcade_curated.publish_discovery(p_collections jsonb,p_stories jsonb,p_editor_approval text,p_rights_reference text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v bigint; result uuid;
begin
 -- No game/revision/registration lock is acquired after the shared clock.
 update azcade_curated.clock set version=version+1,changed_at=clock_timestamp() returning version into v;
 insert into azcade_curated.discovery_publications(collections,stories,editor_approval,rights_reference,version)
  values(p_collections,p_stories,p_editor_approval,p_rights_reference,v) returning id into result;
 return result;
end $$;
create function azcade_curated.read_discovery() returns jsonb
language sql stable security definer set search_path='' set timezone='UTC' as $$
 with live as materialized (
  select g.slug from azcade_builder.games g
  join azcade_builder.revisions r on r.id=g.published_revision_id and r.game_id=g.id
  join azcade_builder.r2_artifacts a on a.id=r.r2_artifact_id and a.game_id=g.id and a.revision_id=r.id
  where r.review_state='approved' and a.status='uploaded' and a.confirmed_at is not null
 ), current_source as (
  select collections,stories from azcade_curated.discovery_publications order by version desc limit 1
 ), projection as (
  select jsonb_build_object('availability',case when exists(select 1 from current_source) then 'available' else 'notProvided' end,
   'collections',(select coalesce(jsonb_agg(e.value||jsonb_build_object('gameSlugs',
    (select coalesce(jsonb_agg(g.value order by g.ordinality),'[]') from jsonb_array_elements(e.value->'gameSlugs') with ordinality g(value,ordinality) where exists(select 1 from live l where l.slug=g.value#>>'{}'))) order by e.ordinality),'[]')
    from current_source s cross join lateral jsonb_array_elements(s.collections) with ordinality e(value,ordinality) having count(*)>=0 and exists(select 1 from current_source)),
   'stories',(select coalesce(jsonb_agg(e.value||jsonb_build_object('gameSlugs',
    (select coalesce(jsonb_agg(g.value order by g.ordinality),'[]') from jsonb_array_elements(e.value->'gameSlugs') with ordinality g(value,ordinality) where exists(select 1 from live l where l.slug=g.value#>>'{}'))) order by e.ordinality),'[]')
    from current_source s cross join lateral jsonb_array_elements(s.stories) with ordinality e(value,ordinality) having count(*)>=0 and exists(select 1 from current_source)),
   'preferenceVocabulary',jsonb_build_object('version',1,'ids',jsonb_build_array('quick-runs','slow-cozy','puzzles','racing','tactics'))) body
 ) select body||jsonb_build_object('snapshotId',md5(body::text||c.version::text)::uuid,'asOf',c.changed_at)
 from projection cross join azcade_curated.clock c
$$;
alter table azcade_curated.studio_approvals enable row level security;
alter table azcade_curated.discovery_publications enable row level security;
revoke all on azcade_curated.studio_approvals,azcade_curated.discovery_publications from public,anon,authenticated,service_role;
revoke all on function azcade_curated.approve_studio(text),azcade_curated.source_date(jsonb),azcade_curated.valid_editorial(jsonb,boolean),azcade_curated.publish_discovery(jsonb,jsonb,text,text),azcade_curated.read_discovery() from public,anon,authenticated,service_role;
grant execute on function azcade_curated.read_discovery() to service_role;
commit;
