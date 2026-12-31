\set ON_ERROR_STOP on
begin;
insert into azcade_builder.identities(id,wallet) values(md5('release513owner')::uuid,repeat('3',32));
insert into azcade_admin.identities(id,wallet,active) values(md5('release513reviewer')::uuid,repeat('5',32),true);
insert into azcade_admin.roles(admin_id,role) values(md5('release513reviewer')::uuid,'Reviewer'),(md5('release513reviewer')::uuid,'Publisher');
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
select public.synthetic_release513(1,false),public.synthetic_release513(2),public.synthetic_release513(3,false),public.synthetic_release513(4,false),public.synthetic_release513(5,false);
-- Legacy approval without atomic publish audit has no known publication date.
insert into azcade_admin.review_decisions(admin_id,game_id,revision_id,outcome)
select md5('release513reviewer')::uuid,md5('release513game'||n)::uuid,md5('release513revision'||n)::uuid,'approve' from unnest(array[1,3]) n;
update azcade_builder.revisions set review_state='approved' where id=md5('release513revision1')::uuid;
update azcade_builder.games set published_revision_id=md5('release513revision1')::uuid where id=md5('release513game1')::uuid;
select * from azcade_admin.unpublish_game(md5('release513reviewer')::uuid,md5('release513game2')::uuid,'Synthetic withdrawal');
-- A known historical sibling sorts ahead of the current unknown-date release.
do $$
declare g uuid:=md5('release513game1')::uuid; r uuid:=md5('release513legacyhistory')::uuid; a record;
begin
 insert into azcade_builder.revisions(id,game_id,metadata) values(r,g,'{"name":"Synthetic public history"}');
 update azcade_builder.games set draft_revision_id=r where id=g;
 select * into a from azcade_builder.create_r2_upload(md5('release513owner')::uuid,g,r,'apks/'||g||'/'||r||'/'||repeat('b',64)||'.apk',10,repeat('b',64));
 perform * from azcade_builder.confirm_r2_upload(md5('release513owner')::uuid,a.id);
 update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id=r;
 perform * from azcade_admin.approve_and_publish_revision(md5('release513reviewer')::uuid,g,r);
 update azcade_builder.games set published_revision_id=md5('release513revision1')::uuid where id=g;
end $$;
-- Approved alone is private evidence, not proof of publication.
update azcade_builder.revisions set review_state='approved' where id=md5('release513revision3')::uuid;
select * from azcade_admin.unpublish_game(md5('release513reviewer')::uuid,md5('release513game5')::uuid,'Synthetic never-public withdrawal');
commit;
