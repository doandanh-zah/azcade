\set ON_ERROR_STOP on
begin;
insert into azcade_builder.identities(id,wallet) values ('00000000-0000-4000-8000-000000000425',repeat('4',32));
insert into azcade_builder.games(id,owner_id,slug) values ('10000000-0000-4000-8000-000000000425','00000000-0000-4000-8000-000000000425','native-test');
insert into azcade_builder.revisions(id,game_id,metadata) values ('20000000-0000-4000-8000-000000000425','10000000-0000-4000-8000-000000000425','{"name":"Synthetic native"}');
update azcade_builder.games set draft_revision_id='20000000-0000-4000-8000-000000000425' where slug='native-test';
insert into azcade_admin.identities(id,wallet,active) values('00000000-0000-4000-8000-000000000426',repeat('6',32),true);
insert into azcade_admin.roles(admin_id,role) values('00000000-0000-4000-8000-000000000426','Reviewer');
do $$
declare g uuid:='10000000-0000-4000-8000-000000000425'; r uuid:='20000000-0000-4000-8000-000000000425';
 a record; reg jsonb; v bigint; started jsonb; result jsonb; n bigint;
begin
 select * into a from azcade_builder.create_r2_upload('00000000-0000-4000-8000-000000000425',g,r,'apks/'||g||'/'||r||'/'||repeat('a',64)||'.apk',10,repeat('a',64));
 perform * from azcade_builder.confirm_r2_upload('00000000-0000-4000-8000-000000000425',a.id);
 update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id=r;
 perform * from azcade_admin.approve_and_publish_revision('00000000-0000-4000-8000-000000000426',g,r);
 reg:=azcade_sdk.provision_android_registration(g,r,repeat('a',64),'com.example.synthetic',repeat('b',64),'Synthetic','synthetic toolchain evidence');
 v:=(reg->>'registrationVersion')::bigint;
 if reg->>'publishedRevisionId'<>r::text then raise exception 'revision binding missing'; end if;
 perform azcade_sdk.create_native_handoff(repeat('c',64),g,repeat('4',32),null,'{}',v);
 begin perform * from azcade_sdk.exchange_handoff(repeat('c',64),g); raise exception 'legacy exchange bypass'; exception when raise_exception then if sqlerrm<>'LOGIN_REGISTRATION_CHANGED' then raise; end if; end;
 begin perform azcade_sdk.exchange_handoff_for_sdk(repeat('c',64),g,false); raise exception 'disabled native bypass'; exception when raise_exception then if sqlerrm<>'SDK_NOT_CONFIGURED' then raise; end if; end;
 begin perform azcade_sdk.exchange_handoff_for_sdk(repeat('c',64),g,null); raise exception 'NULL native gate bypass'; exception when raise_exception then if sqlerrm<>'SDK_NOT_CONFIGURED' then raise; end if; end;
 begin perform azcade_sdk.exchange_handoff_for_sdk(repeat('c',64),g); raise exception 'default native gate bypass'; exception when raise_exception then if sqlerrm<>'SDK_NOT_CONFIGURED' then raise; end if; end;
 if (select consumed_at is not null from azcade_sdk.handoffs where code=repeat('c',64)) then raise exception 'disabled gate consumed code'; end if;
 if azcade_sdk.exchange_handoff_for_sdk(repeat('c',64),g,true)->>'registration_version'<>v::text then raise exception 'exchange binding'; end if;
 if azcade_sdk.exchange_handoff_for_sdk(repeat('c',64),g,true) is not null then raise exception 'replayed code'; end if;
 for n in select unnest(array[null,0,-1,v+1]::bigint[]) loop
  begin perform azcade_sdk.create_native_handoff(repeat('f',64),g,repeat('4',32),null,'{}',n); raise exception 'bad version issued'; exception when raise_exception then if sqlerrm<>'LOGIN_REGISTRATION_CHANGED' then raise; end if; end;
 end loop;
 if exists(select 1 from azcade_sdk.handoffs where code=repeat('f',64)) then raise exception 'bad version issued code'; end if;
 started:=azcade_sdk.start_native_round(g,repeat('4',32),null,repeat('d',32),v);
 begin perform * from azcade_sdk.submit_round((started->>'round_id')::uuid,g,repeat('4',32),repeat('d',32),'complete',0,0,null,0,25,500); raise exception 'legacy submit bypass'; exception when raise_exception then if sqlerrm<>'LOGIN_REGISTRATION_CHANGED' then raise; end if; end;
 result:=azcade_sdk.submit_native_round((started->>'round_id')::uuid,g,repeat('4',32),repeat('d',32),'complete',0,0,null,0,25,500,v);
 if result->>'status'<>'confirmed' then raise exception 'native submit failed'; end if;
 perform azcade_sdk.create_native_handoff(repeat('e',64),g,repeat('4',32),null,'{}',v);
 update azcade_builder.games set published_revision_id=null where id=g;
 select generation into n from azcade_sdk.android_registration_epochs where game_id=g;
 update azcade_builder.games set published_revision_id=null where id=g;
 if n<>(select generation from azcade_sdk.android_registration_epochs where game_id=g) then raise exception 'no-op advanced epoch'; end if;
 update azcade_builder.games set published_revision_id=r where id=g;
 if azcade_sdk.read_android_registration(g) is not null then raise exception 'republish resurrected registration'; end if;
 begin perform azcade_sdk.exchange_handoff_for_sdk(repeat('e',64),g,true); raise exception 'old code resurrected'; exception when raise_exception then if sqlerrm<>'LOGIN_REGISTRATION_CHANGED' then raise; end if; end;
 if (select consumed_at is not null from azcade_sdk.handoffs where code=repeat('e',64)) then raise exception 'invalidated code consumed'; end if;
 begin perform azcade_sdk.submit_native_round((started->>'round_id')::uuid,g,repeat('4',32),repeat('d',32),'complete',0,0,null,0,25,500,v); raise exception 'old replay accepted'; exception when raise_exception then if sqlerrm<>'LOGIN_REGISTRATION_CHANGED' then raise; end if; end;
 reg:=azcade_sdk.provision_android_registration(g,r,repeat('a',64),'com.example.synthetic',repeat('b',64),'Synthetic','synthetic new evidence');
 if (reg->>'registrationVersion')::bigint<=v then raise exception 'generation reused'; end if;
 begin perform azcade_sdk.read_android_registration(g,v); raise exception 'old token accepted'; exception when raise_exception then if sqlerrm<>'LOGIN_REGISTRATION_CHANGED' then raise; end if; end;
 if has_function_privilege('service_role','azcade_sdk.provision_android_registration(uuid,uuid,text,text,text,text,text)','EXECUTE') then raise exception 'service provision'; end if;
 if has_function_privilege('service_role','azcade_sdk.submit_round_legacy_impl(uuid,uuid,text,text,text,bigint,integer,jsonb,integer,integer,integer)','EXECUTE') then raise exception 'private submit bypass'; end if;
 if has_table_privilege('service_role','azcade_sdk.android_registrations','UPDATE') then raise exception 'direct registry write'; end if;
 if has_function_privilege('anon','azcade_sdk.read_android_registration(uuid,bigint)','EXECUTE') then raise exception 'anonymous registry'; end if;
end $$;
set local role service_role;
do $$
declare g uuid:='10000000-0000-4000-8000-000000000425'; v bigint; x jsonb; h record; r record;
begin
 v:=(azcade_sdk.read_android_registration(g)->>'registrationVersion')::bigint;
 perform azcade_sdk.create_native_handoff(repeat('7',64),g,repeat('4',32),null,'{}',v);
 if azcade_sdk.exchange_handoff_for_sdk(repeat('7',64),g,true) is null then raise exception 'service native exchange'; end if;
 x:=azcade_sdk.start_native_round(g,repeat('4',32),null,repeat('7',32),v);
 perform azcade_sdk.submit_native_round((x->>'round_id')::uuid,g,repeat('4',32),repeat('7',32),'complete',0,0,null,0,25,500,v);
 select * into h from azcade_sdk.create_handoff(repeat('8',64),'auth',g,repeat('4',32),null);
 if not exists(select 1 from azcade_sdk.exchange_handoff(repeat('8',64),g)) then raise exception 'service legacy exchange'; end if;
 select * into r from azcade_sdk.start_round(g,repeat('4',32),null,repeat('8',32));
 perform * from azcade_sdk.submit_round(r.round_id,g,repeat('4',32),repeat('8',32),'complete',0,0,null,0,25,500);
end $$;
reset role;
rollback;
