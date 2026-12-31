\set ON_ERROR_STOP on
begin;
insert into azcade_builder.identities(id,wallet) values(md5('release513owner')::uuid,repeat('3',32));
insert into azcade_admin.identities(id,wallet,active) values(md5('release513reviewer')::uuid,repeat('5',32),true);
insert into azcade_admin.roles(admin_id,role) values(md5('release513reviewer')::uuid,'Reviewer');
create function public.synthetic_release513(n integer,publish boolean default true) returns uuid language plpgsql as $$
declare g uuid:=md5('release513game'||n)::uuid; r uuid:=md5('release513revision'||n)::uuid; a record;
begin
 insert into azcade_builder.games(id,owner_id,slug) values(g,md5('release513owner')::uuid,'release513-'||n);
 insert into azcade_builder.revisions(id,game_id,metadata) values(r,g,'{"name":"Synthetic release test","releaseNotes":"Synthetic notes"}');
 update azcade_builder.games set draft_revision_id=r where id=g;
 select * into a from azcade_builder.create_r2_upload(md5('release513owner')::uuid,g,r,'apks/'||g||'/'||r||'/'||repeat('a',64)||'.apk',10,repeat('a',64));
 perform * from azcade_builder.confirm_r2_upload(md5('release513owner')::uuid,a.id);
 update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id=r;
 if publish then perform * from azcade_admin.approve_and_publish_revision(md5('release513reviewer')::uuid,g,r); end if;
 return g;
end $$;
select public.synthetic_release513(n) from generate_series(1,3) n;
do $$
declare first jsonb; page jsonb; history jsonb; item jsonb; cur text; snap uuid; count_before bigint;
 g uuid:=md5('release513game1')::uuid; r uuid:=md5('release513revision1')::uuid;
begin
 first:=azcade_releases.get_release_page(null,1);
 if jsonb_array_length(first->'items')<>1 or first->>'complete'<>'false' then raise exception 'first page invalid'; end if;
 if first is distinct from azcade_releases.get_release_page(null,1) then raise exception 'snapshot was not reused'; end if;
 cur:=first->>'nextCursor'; snap:=(first->>'snapshotId')::uuid;
 select count(*) into count_before from azcade_releases.snapshots;
 perform azcade_releases.get_release_page(null,1);
 if count_before<>(select count(*) from azcade_releases.snapshots) then raise exception 'public cache grew per GET'; end if;
 update azcade_builder.games set published_revision_id=null where id=g;
 item:=azcade_releases.get_game_release('release513-1');
 if item->>'state'<>'withdrawn' or item->'release'<>'null'::jsonb or item->>'publicationVersion'<>'2' then raise exception 'tombstone invalid'; end if;
 update azcade_builder.games set published_revision_id=null where id=g;
 if azcade_releases.get_game_release('release513-1')->>'publicationVersion'<>'2' then raise exception 'retry changed publication version'; end if;
 history:=azcade_releases.get_release_versions('release513-1');
 if jsonb_array_length(history->'items')<>1 or history->'items'->0->>'isCurrent'<>'false' then raise exception 'withdrawn version incorrectly current'; end if;
 page:=azcade_releases.get_release_page(cur,1);
 if page->>'snapshotId'<>snap::text or page->>'complete'<>'false' then raise exception 'continuation changed snapshot'; end if;
 page:=azcade_releases.get_release_page(page->>'nextCursor',1);
 if page->>'complete'<>'true' or page->'nextCursor'<>'null'::jsonb then raise exception 'terminal page invalid'; end if;
 if exists(select 1 from azcade_releases.snapshot_items si where snapshot_id=snap and si.item->>'state'<>'live') then raise exception 'frozen snapshot mutated'; end if;
 begin perform azcade_releases.get_release_page(cur,2); raise exception 'limit mismatch accepted'; exception when invalid_parameter_value then null; end;
 begin perform azcade_releases.get_release_versions('release513-1',cur,1); raise exception 'resource mismatch accepted'; exception when invalid_parameter_value then null; end;
 begin perform azcade_releases.get_release_page('malformed',1); raise exception 'bad cursor accepted'; exception when invalid_parameter_value then null; end;
 begin perform azcade_releases.get_release_page('00000000-0000-4000-8000-000000000000',1); raise exception 'missing cursor accepted'; exception when raise_exception then if sqlerrm<>'SNAPSHOT_EXPIRED' then raise; end if; end;
 update azcade_releases.snapshots set expires_at=clock_timestamp()-interval '1 second' where id=snap;
 begin perform azcade_releases.get_release_page(cur,1); raise exception 'expired cursor accepted'; exception when raise_exception then if sqlerrm<>'SNAPSHOT_EXPIRED' then raise; end if; end;
 if azcade_releases.get_game_release('unknown') is not null or azcade_releases.get_release_versions('unknown') is not null then raise exception 'unknown resource fabricated'; end if;
 update azcade_builder.games set published_revision_id=r where id=g;
 item:=azcade_releases.get_game_release('release513-1');
 if item->>'publicationVersion'<>'3' or item->'release'->'identityVerification'->>'status'<>'unverified' or item->'release'->'packageName'<>'null'::jsonb or item->'release'->'byteLength'<>'null'::jsonb then raise exception 'republish metadata fabricated'; end if;
 begin perform azcade_releases.record_identity_proof(g,r,repeat('b',64),10,'com.example.synthetic','1',1,repeat('c',64),'synthetic-profile','synthetic inspected evidence'); raise exception 'hash mismatch accepted'; exception when raise_exception then if sqlerrm<>'APK_EVIDENCE_MISMATCH' then raise; end if; end;
 begin perform azcade_releases.record_identity_proof(g,r,repeat('a',64),11,'com.example.synthetic','1',1,repeat('c',64),'synthetic-profile','synthetic inspected evidence'); raise exception 'length mismatch accepted'; exception when raise_exception then if sqlerrm<>'APK_EVIDENCE_MISMATCH' then raise; end if; end;
 perform azcade_releases.record_identity_proof(g,r,repeat('a',64),10,'com.example.synthetic','1',1,repeat('c',64),'synthetic-profile','synthetic inspected evidence');
 item:=azcade_releases.get_game_release('release513-1');
 if item->>'publicationVersion'<>'4' or item->'release'->'identityVerification'->>'status'<>'verified' or item->'release'->>'versionCode'<>'1' then raise exception 'proof projection failed'; end if;
 begin perform azcade_releases.record_identity_proof(g,r,repeat('a',64),10,'com.example.changed','2',2,repeat('d',64),'synthetic-profile','synthetic conflicting evidence'); raise exception 'second proof replaced source'; exception when unique_violation then null; end;
 if azcade_releases.get_game_release('release513-1')->>'publicationVersion'<>'4' then raise exception 'rejected proof advanced version'; end if;
 if exists(select 1 from pg_tables where schemaname='azcade_releases' and not rowsecurity) then raise exception 'RLS missing'; end if;
 if has_table_privilege('service_role','azcade_releases.journal','INSERT') or has_function_privilege('service_role','azcade_releases.record_identity_proof(uuid,uuid,text,bigint,text,text,bigint,text,text,text)','EXECUTE') then raise exception 'operator privilege leaked'; end if;
 if has_function_privilege('anon','azcade_releases.get_release_page(text,integer)','EXECUTE') then raise exception 'browser DB access'; end if;
end $$;
set local role service_role;
select azcade_releases.get_release_page(null,50);
select azcade_releases.get_game_release('release513-1');
reset role;
\if :{?release_race_setup}
select public.synthetic_release513(4,false),public.synthetic_release513(5,false);
commit;
\else
rollback;
\endif
