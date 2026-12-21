\set ON_ERROR_STOP on
begin;
insert into azcade_builder.identities(id,wallet) values ('00000000-0000-4000-8000-000000000408',repeat('4',32));
insert into azcade_builder.games(id,owner_id,slug) values ('10000000-0000-4000-8000-000000000408','00000000-0000-4000-8000-000000000408','binding-test');
insert into azcade_builder.revisions(id,game_id,metadata) values ('20000000-0000-4000-8000-000000000408','10000000-0000-4000-8000-000000000408','{"name":"Synthetic binding"}');
update azcade_builder.games set draft_revision_id='20000000-0000-4000-8000-000000000408' where slug='binding-test';
insert into azcade_admin.identities(id,wallet,active) values ('00000000-0000-4000-8000-000000000409',repeat('6',32),true);
insert into azcade_admin.roles(admin_id,role) values ('00000000-0000-4000-8000-000000000409','Reviewer');
do $$
declare
 o constant uuid:='00000000-0000-4000-8000-000000000408';
 g constant uuid:='10000000-0000-4000-8000-000000000408';
 r constant uuid:='20000000-0000-4000-8000-000000000408';
 a record; b record; c record; v bigint; result record;
begin
 select * into a from azcade_builder.create_r2_upload(o,g,r,'apks/'||g||'/'||r||'/'||repeat('a',64)||'.apk',10,repeat('a',64));
 select * into b from azcade_builder.create_r2_upload(o,g,r,'apks/'||g||'/'||r||'/'||repeat('b',64)||'.apk',20,repeat('b',64));
 select * into c from azcade_builder.create_r2_upload(o,g,r,'apks/'||g||'/'||r||'/'||repeat('c',64)||'.apk',30,repeat('c',64));
 perform * from azcade_builder.confirm_r2_upload(o,a.id);
 select version into v from azcade_builder.revisions where id=r;
 if v<>2 then raise exception 'first confirmation did not advance version'; end if;
 perform * from azcade_builder.confirm_r2_upload(o,b.id);
 perform * from azcade_builder.confirm_r2_upload(o,a.id);
 select * into result from azcade_builder.get_revision_r2_artifact(o,g,r);
 if result.id<>b.id or result.byte_length<>20 then raise exception 'replay changed selection'; end if;
 select version into v from azcade_builder.revisions where id=r;
 if v<>3 then raise exception 'replay advanced version'; end if;
 if exists(select 1 from azcade_builder.get_revision_r2_artifact('00000000-0000-4000-8000-000000000499',g,r)) then raise exception 'nonowner projection'; end if;
 update azcade_builder.revisions set submitted_at=clock_timestamp(),review_state='inReview',version=version+1 where id=r;
 perform * from azcade_builder.confirm_r2_upload(o,b.id);
 begin
  perform * from azcade_builder.confirm_r2_upload(o,c.id);
  raise exception 'late pending accepted';
 exception when check_violation then null; end;
 begin
  perform * from azcade_builder.confirm_r2_upload(o,a.id);
  raise exception 'late different uploaded accepted';
 exception when check_violation then null; end;
 begin
  update azcade_builder.revisions set r2_artifact_id=a.id where id=r;
  raise exception 'submitted binding mutated';
 exception when check_violation then null; end;
 begin
  update azcade_builder.r2_artifacts set sha256=repeat('d',64) where id=b.id;
  raise exception 'confirmed descriptor mutated';
 exception when check_violation then null; end;
 perform * from azcade_admin.approve_and_publish_revision('00000000-0000-4000-8000-000000000409',g,r);
 -- Changing the other upload's ordering cannot change the approved download.
 update azcade_builder.r2_artifacts set confirmed_at=clock_timestamp()+interval '1 hour' where id=a.id;
 select * into result from azcade_builder.list_published_catalog() where slug='binding-test';
 if result.artifact_id<>b.id or result.sha256<>repeat('b',64) then raise exception 'catalog used latest unbound upload'; end if;
 select * into result from azcade_admin.list_review_queue('00000000-0000-4000-8000-000000000409') where game_id=g;
 if result.artifact_id<>b.id then raise exception 'admin used latest unbound upload'; end if;
 if has_table_privilege('service_role','azcade_builder.r2_artifacts','SELECT') then raise exception 'table grant widened'; end if;
 if has_function_privilege('anon','azcade_builder.get_revision_r2_artifact(uuid,uuid,uuid)','EXECUTE') then raise exception 'anonymous getter'; end if;
end $$;
rollback;
