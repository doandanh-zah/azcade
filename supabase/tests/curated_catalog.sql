\set ON_ERROR_STOP on
begin;
insert into azcade_builder.identities(id,wallet) values(md5('curated525owner')::uuid,repeat('3',32));
insert into azcade_admin.identities(id,wallet,active) values(md5('curated525reviewer')::uuid,repeat('5',32),true);
insert into azcade_admin.roles(admin_id,role) values(md5('curated525reviewer')::uuid,'Reviewer');
create function public.synthetic_curated525(n integer,publish boolean default true) returns uuid language plpgsql as $$
declare g uuid:=md5('curated525game'||n)::uuid; r uuid:=md5('curated525revision'||n)::uuid; a record;
begin
 insert into azcade_builder.games(id,owner_id,slug) values(g,md5('curated525owner')::uuid,'curated525-'||n);
 insert into azcade_builder.revisions(id,game_id,metadata) values(r,g,'{"name":"Synthetic release test","releaseNotes":"Synthetic notes"}');
 update azcade_builder.games set draft_revision_id=r where id=g;
 select * into a from azcade_builder.create_r2_upload(md5('curated525owner')::uuid,g,r,'apks/'||g||'/'||r||'/'||repeat('a',64)||'.apk',10,repeat('a',64));
 perform * from azcade_builder.confirm_r2_upload(md5('curated525owner')::uuid,a.id);
 update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id=r;
 if publish then perform * from azcade_admin.approve_and_publish_revision(md5('curated525reviewer')::uuid,g,r); end if;
 return g;
end $$;
select public.synthetic_curated525(n) from generate_series(1,3) n;
select public.synthetic_curated525(4,false);
do $$
declare a jsonb; b jsonb; source uuid; g uuid:=md5('curated525game1')::uuid; r uuid:=md5('curated525revision1')::uuid; bad jsonb;
begin
 a:=azcade_curated.read_details('curated525-1');
 if a->>'availability'<>'notProvided' or a->'relatedGameSlugs'<>'null'::jsonb or a->'capabilities'->'offlineSupported'<>'null'::jsonb then raise exception 'unknown fabricated'; end if;
 if a is distinct from azcade_curated.read_details('curated525-1') then raise exception 'GET unstable'; end if;
 if azcade_curated.read_details('curated525-4') is not null then raise exception 'unpublished details leaked'; end if;
 if azcade_curated.read_details('unknown') is not null then raise exception 'unknown game projected'; end if;
 source:=azcade_curated.publish_details(g,r,'{"relatedGameSlugs":[],"awards":[]}', 'private-owner-source','private-editor-source');
 a:=azcade_curated.read_details('curated525-1');
 if a->>'availability'<>'available' or a->'awards'<>'[]'::jsonb or a->'relatedGameSlugs'<>'[]'::jsonb then raise exception 'configured empty lost'; end if;
 source:=azcade_curated.publish_details(g,r,'{"descriptionLong":"Approved plain text","relatedGameSlugs":["curated525-2","curated525-3","never-public"],"capabilities":{"offlineSupported":false,"oneHandedSupported":true,"sessionMinutes":{"min":0,"max":0},"playModes":[],"preferenceTags":["quick-runs"]}}','private-owner-source','private-editor-source');
 a:=azcade_curated.read_details('curated525-1');
 if a->'capabilities'->>'offlineSupported'<>'false' or a->'capabilities'->'playModes'<>'[]'::jsonb or jsonb_array_length(a->'relatedGameSlugs')<>2 or a->'capabilitiesProvenance'->>'revisionId'<>r::text then raise exception 'known declaration/source lost'; end if;
 if a::text like '%private-owner%' or a::text like '%private-editor%' then raise exception 'approval evidence leaked'; end if;
 update azcade_builder.games set published_revision_id=null where id=md5('curated525game2')::uuid;
 b:=azcade_curated.read_details('curated525-1');
 if jsonb_array_length(b->'relatedGameSlugs')<>1 or b->>'snapshotId'=a->>'snapshotId' then raise exception 'withdrawn related/title snapshot stale'; end if;
 if azcade_curated.read_details('curated525-2') is not null then raise exception 'withdrawn detail exposed'; end if;
 foreach bad in array array['{"awards":[{"title":"","issuer":"Synthetic","awardedAt":null,"evidenceUrl":"https://evidence.example/a"}]}'::jsonb,'{"awards":[{"title":"Synthetic","issuer":"Synthetic","awardedAt":"2026-02-31T00:00:00Z","evidenceUrl":"https://evidence.example/a"}]}'::jsonb,'{"owner_id":"private"}'::jsonb,'{"supportUrl":"https://public.example/path?token=secret"}'::jsonb,'{"descriptionLong":"<script>bad</script>"}'::jsonb,'{"capabilities":{"preferenceTags":["guessed"]}}'::jsonb,'{"capabilities":{"sessionMinutes":{"min":2,"max":1}}}'::jsonb,'{"trailer":{"url":"https://media.example/a.mp4","posterUrl":null,"durationSeconds":1}}'::jsonb] loop
  begin perform azcade_curated.publish_details(g,r,bad,'owner','editor'); raise exception 'invalid source accepted'; exception when check_violation then null; end;
 end loop;
 begin perform azcade_curated.publish_details(g,md5('curated525revision2')::uuid,'{}','owner','editor'); raise exception 'revision mismatch accepted'; exception when raise_exception then if sqlerrm<>'CURRENT_PUBLICATION_REQUIRED' then raise; end if; end;
 source:=azcade_curated.publish_details(g,r,'{"trailer":{"url":"https://media.example/synthetic.mp4","posterUrl":null,"durationSeconds":1.5},"awards":[{"title":"Synthetic fixture only","issuer":"Synthetic issuer","awardedAt":"2024-02-29T00:00:00Z","evidenceUrl":"https://evidence.example/synthetic"}]}','private-owner-source','private-editor-source','private-media-rights');
 if azcade_curated.read_details('curated525-1')->'trailer'->>'durationSeconds'<>'1.5' then raise exception 'valid media source rejected'; end if;
 begin update azcade_curated.details_publications set data='{}' where id=source; raise exception 'source mutable'; exception when raise_exception then if sqlerrm<>'Curated publication is immutable' then raise; end if; end;
 if has_function_privilege('service_role','azcade_curated.publish_details(uuid,uuid,jsonb,text,text,text)','EXECUTE') or has_table_privilege('service_role','azcade_curated.details_publications','INSERT') or has_function_privilege('anon','azcade_curated.read_details(text)','EXECUTE') then raise exception 'privilege leaked'; end if;
 if exists(select 1 from pg_tables where schemaname='azcade_curated' and not rowsecurity) then raise exception 'RLS missing'; end if;
end $$;
set local role service_role;
select azcade_curated.read_details('curated525-1')->>'availability';
reset role;
\if :{?curated_race_setup}
commit;
\else
rollback;
\endif
