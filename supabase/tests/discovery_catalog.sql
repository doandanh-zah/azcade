\set ON_ERROR_STOP on
begin;
insert into azcade_builder.identities(id,wallet) values(md5('discovery529owner')::uuid,repeat('3',32));
insert into azcade_admin.identities(id,wallet,active) values(md5('discovery529reviewer')::uuid,repeat('5',32),true);
insert into azcade_admin.roles(admin_id,role) values(md5('discovery529reviewer')::uuid,'Reviewer');
create function public.synthetic_discovery529(n integer,publish boolean default true) returns uuid language plpgsql as $$
declare g uuid:=md5('discovery529game'||n)::uuid; r uuid:=md5('discovery529revision'||n)::uuid; a record;
begin
 insert into azcade_builder.games(id,owner_id,slug) values(g,md5('discovery529owner')::uuid,'discovery529-'||n);
 insert into azcade_builder.revisions(id,game_id,metadata) values(r,g,'{"name":"Synthetic release test","releaseNotes":"Synthetic notes"}');
 update azcade_builder.games set draft_revision_id=r where id=g;
 select * into a from azcade_builder.create_r2_upload(md5('discovery529owner')::uuid,g,r,'apks/'||g||'/'||r||'/'||repeat('a',64)||'.apk',10,repeat('a',64));
 perform * from azcade_builder.confirm_r2_upload(md5('discovery529owner')::uuid,a.id);
 update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id=r;
 if publish then perform * from azcade_admin.approve_and_publish_revision(md5('discovery529reviewer')::uuid,g,r); end if;
 return g;
end $$;
select public.synthetic_discovery529(n) from generate_series(1,3) n;
do $$
declare before jsonb; result jsonb; c jsonb; story jsonb; bad jsonb; studio uuid; n bigint;
begin
 before:=azcade_curated.read_discovery();
 if before->>'availability'<>'notProvided' or before->'collections'<>'null'::jsonb or before->'stories'<>'null'::jsonb then raise exception 'unknown fabricated'; end if;
 select count(*) into n from azcade_curated.discovery_publications;
 if before is distinct from azcade_curated.read_discovery() or n<>(select count(*) from azcade_curated.discovery_publications) then raise exception 'GET unstable/writes'; end if;
 perform azcade_curated.publish_discovery('[]','[]','private-editor');
 result:=azcade_curated.read_discovery();
 if result->>'availability'<>'available' or result->'collections'<>'[]'::jsonb or result->'stories'<>'[]'::jsonb then raise exception 'configured empty lost'; end if;
 studio:=azcade_curated.approve_studio('private-studio-approval');
 c:='{"id":"synthetic-picks","kind":"weekendPicks","title":"Synthetic editorial","summary":null,"artwork":{"kind":"url","url":"https://media.example/synthetic.png"},"gameSlugs":["discovery529-3","discovery529-1","unknown"],"startsAt":null,"endsAt":null,"updatedAt":"2024-02-29T00:00:00Z"}';
 story:=jsonb_build_object('id','synthetic-story','studioId',studio,'title','Synthetic story','summary',null,'body','Synthetic approved text','artwork',null,'gameSlugs',jsonb_build_array('discovery529-1'),'publishedAt',null);
 perform azcade_curated.publish_discovery(jsonb_build_array(c),jsonb_build_array(story),'private-editor','private-rights');
 result:=azcade_curated.read_discovery();
 if result->'collections'->0->'gameSlugs'<>'["discovery529-3","discovery529-1"]'::jsonb or result->'stories'->0->>'studioId'<>studio::text then raise exception 'editor order/studio lost'; end if;
 if result->'preferenceVocabulary'<>'{"version":1,"ids":["quick-runs","slow-cozy","puzzles","racing","tactics"]}'::jsonb then raise exception 'vocab changed'; end if;
 if result::text like '%private-%' then raise exception 'private evidence leaked'; end if;
 before:=result;
 foreach bad in array array[c||'{"kind":null}',c||'{"title":" "}',c||'{"artwork":"https://media.example/a"}',c||'{"artwork":{"kind":null,"url":"https://media.example/a"}}',c||'{"updatedAt":"2026-02-31T00:00:00Z"}',c||'{"owner_id":"private"}',c||'{"artwork":{"kind":"url","url":"https://media.example/a?token=secret"}}',c||'{"gameSlugs":["discovery529-1","discovery529-1"]}',c||'{"startsAt":"2026-02-02T00:00:00Z","endsAt":"2026-02-01T00:00:00Z"}'] loop
  begin perform azcade_curated.publish_discovery(jsonb_build_array(bad),'[]','editor','rights'); raise exception 'bad source accepted'; exception when check_violation then null; end;
 end loop;
 begin perform azcade_curated.publish_discovery(jsonb_build_array(c,c),'[]','editor','rights'); raise exception 'duplicate id accepted'; exception when check_violation then null; end;
 begin perform azcade_curated.publish_discovery('[]',jsonb_build_array(story||'{"studioId":"00000000-0000-4000-8000-000000000000"}'),'editor'); raise exception 'unapproved studio accepted'; exception when check_violation then null; end;
 begin perform azcade_curated.publish_discovery(jsonb_build_array(c),'[]','editor'); raise exception 'missing rights accepted'; exception when check_violation then null; end;
 begin perform azcade_curated.publish_discovery('[]',jsonb_build_array(story||jsonb_build_object('studioId',replace(studio::text,'-',''))),'editor'); raise exception 'noncanonical studio accepted'; exception when check_violation then null; end;
 if before is distinct from azcade_curated.read_discovery() then raise exception 'rejected authoring changed clock'; end if;
 update azcade_builder.games set published_revision_id=null where id=md5('discovery529game3')::uuid;
 result:=azcade_curated.read_discovery();
 if result->'collections'->0->'gameSlugs'<>'["discovery529-1"]'::jsonb or before->>'snapshotId'=result->>'snapshotId' then raise exception 'withdrawal stale/fallback'; end if;
 begin delete from azcade_curated.studio_approvals where id=studio; raise exception 'studio mutable'; exception when raise_exception then if sqlerrm<>'Curated publication is immutable' then raise; end if; end;
 begin update azcade_curated.discovery_publications set stories='[]'; raise exception 'source mutable'; exception when raise_exception then if sqlerrm<>'Curated publication is immutable' then raise; end if; end;
 if has_function_privilege('service_role','azcade_curated.publish_discovery(jsonb,jsonb,text,text)','EXECUTE') or has_function_privilege('service_role','azcade_curated.approve_studio(text)','EXECUTE') or has_function_privilege('service_role','azcade_curated.valid_editorial(jsonb,boolean)','EXECUTE') or has_table_privilege('service_role','azcade_curated.studio_approvals','SELECT') or has_function_privilege('anon','azcade_curated.read_discovery()','EXECUTE') then raise exception 'privilege leaked'; end if;
 if exists(select 1 from pg_tables where schemaname='azcade_curated' and not rowsecurity) then raise exception 'RLS missing'; end if;
end $$;
set local role service_role;
select azcade_curated.read_discovery()->>'availability';
reset role;
\if :{?discovery_race_setup}
commit;
\else
rollback;
\endif
