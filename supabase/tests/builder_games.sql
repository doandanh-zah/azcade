-- Synthetic fixtures only; assertions and fixtures roll back together.
begin;
create function pg_temp.expect_failure(command text, expected text) returns void
language plpgsql as $$
begin
  begin
    execute command;
  exception when others then
    if sqlstate = expected then return; end if;
    raise;
  end;
  raise exception 'Expected SQLSTATE % for %', expected, command;
end;
$$;
create function pg_temp.assert_true(ok boolean) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Assertion failed'; end if;
end;
$$;
set local role service_role;
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-0000-0000-000000000001',repeat('1',32)),
 ('00000000-0000-0000-0000-000000000002',repeat('2',32));
insert into azcade_builder.games(id,owner_id,slug) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','synthetic-one'),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','synthetic-two');
insert into azcade_builder.revisions(id,game_id,metadata) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','{"name":"Synthetic"}'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','{"name":"Synthetic two"}');
select pg_temp.expect_failure($q$update azcade_builder.games set owner_id='00000000-0000-0000-0000-000000000002' where id='10000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.games set slug='rewritten' where id='10000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000002' where id='10000000-0000-0000-0000-000000000001'$q$, '23503');
select pg_temp.expect_failure($q$update azcade_builder.games set published_revision_id='20000000-0000-0000-0000-000000000002' where id='10000000-0000-0000-0000-000000000001'$q$, '23503');
select pg_temp.expect_failure($q$insert into azcade_builder.revisions(game_id,metadata) values('10000000-0000-0000-0000-000000000001','{"name":"Duplicate"}')$q$, '23505');
select pg_temp.expect_failure($q$update azcade_builder.revisions set version=0 where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set version=-1 where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set version=9007199254740992 where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set metadata='{}' where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set metadata='[]' where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set metadata='{"name":null}' where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set metadata='{"name":3}' where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set review_state='unknown' where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set review_state='inReview' where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
update azcade_builder.revisions set submitted_at=now(),review_state='inReview' where id='20000000-0000-0000-0000-000000000001';
select pg_temp.expect_failure($q$update azcade_builder.revisions set metadata='{"name":"changed"}' where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set artifact_reference=gen_random_uuid() where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.revisions set submitted_at=null where id='20000000-0000-0000-0000-000000000001'$q$, '23514');
-- Approval is an actual immutable decision, committed with its projection.
insert into azcade_builder.review_decisions(id,revision_id,outcome,actor_builder_id)
 values('30000000-0000-0000-0000-000000000001',
 '20000000-0000-0000-0000-000000000001','approve',
 '00000000-0000-0000-0000-000000000001');
update azcade_builder.revisions set review_state='approved',
 latest_decision_id='30000000-0000-0000-0000-000000000001',
 version=9007199254740991,publication='{"state":"publishing"}'
 where id='20000000-0000-0000-0000-000000000001';
set constraints all immediate;
set constraints all deferred;
select pg_temp.expect_failure($q$insert into azcade_builder.revisions(game_id,metadata,predecessor_revision_id) values('10000000-0000-0000-0000-000000000001','{"name":"Next"}','20000000-0000-0000-0000-000000000002')$q$, '23503');
insert into azcade_builder.revisions(game_id,metadata,predecessor_revision_id) values('10000000-0000-0000-0000-000000000001','{"name":"Next"}','20000000-0000-0000-0000-000000000001');
update azcade_builder.games set published_revision_id='20000000-0000-0000-0000-000000000001' where id='10000000-0000-0000-0000-000000000001';
insert into azcade_builder.game_audit(actor_builder_id,action,game_id,revision_id,data)
 values('00000000-0000-0000-0000-000000000001','synthetic.submit',
 '10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','{}');
insert into azcade_builder.game_operations(builder_id,route,idempotency_key,canonical_body_hash,original_status,original_result,resource_etag)
 values('00000000-0000-0000-0000-000000000001','synthetic.route','synthetic-key',repeat('a',64),201,'{"synthetic":true}','"synthetic-etag"');
select pg_temp.expect_failure($q$insert into azcade_builder.game_operations(builder_id,route,idempotency_key,canonical_body_hash,original_status,original_result) select builder_id,route,idempotency_key,canonical_body_hash,original_status,original_result from azcade_builder.game_operations$q$, '23505');
select pg_temp.expect_failure($q$delete from azcade_builder.game_audit$q$, '42501');
select pg_temp.expect_failure($q$update azcade_builder.game_audit set created_at=now()$q$, '42501');
select pg_temp.expect_failure($q$delete from azcade_builder.game_operations$q$, '42501');
select pg_temp.expect_failure($q$update azcade_builder.game_operations set created_at=now()$q$, '42501');
reset role;
select pg_temp.expect_failure($q$delete from azcade_builder.game_audit$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.game_audit set created_at=now()$q$, '23514');
select pg_temp.expect_failure($q$delete from azcade_builder.game_operations$q$, '23514');
select pg_temp.expect_failure($q$update azcade_builder.game_operations set created_at=now()$q$, '23514');
select pg_temp.assert_true(count(*) = 4 and bool_and(relrowsecurity)) from pg_class
 where relnamespace='azcade_builder'::regnamespace
 and relname in ('games','revisions','game_audit','game_operations');
select pg_temp.assert_true(not exists(select from pg_proc where pronamespace='azcade_builder'::regnamespace and prosecdef and oid <> all(array_remove(array[
  to_regprocedure('azcade_builder.lease_artifact(uuid,text)')::oid,
  to_regprocedure('azcade_builder.report_artifact(uuid,text,uuid,bigint,jsonb)')::oid,
  to_regprocedure('azcade_builder.resolve_privy_identity(text)')::oid],null))));
set local role anon;
select pg_temp.expect_failure($q$select * from azcade_builder.games$q$, '42501');
select pg_temp.expect_failure($q$delete from azcade_builder.games$q$, '42501');
select pg_temp.expect_failure($q$insert into azcade_builder.games default values$q$, '42501');
select pg_temp.expect_failure($q$select * from azcade_builder.revisions$q$, '42501');
select pg_temp.expect_failure($q$delete from azcade_builder.revisions$q$, '42501');
select pg_temp.expect_failure($q$insert into azcade_builder.revisions default values$q$, '42501');
select pg_temp.expect_failure($q$select * from azcade_builder.game_audit$q$, '42501');
select pg_temp.expect_failure($q$delete from azcade_builder.game_audit$q$, '42501');
select pg_temp.expect_failure($q$insert into azcade_builder.game_audit default values$q$, '42501');
select pg_temp.expect_failure($q$select * from azcade_builder.game_operations$q$, '42501');
select pg_temp.expect_failure($q$delete from azcade_builder.game_operations$q$, '42501');
select pg_temp.expect_failure($q$insert into azcade_builder.game_operations default values$q$, '42501');
reset role;
set local role authenticated;
select pg_temp.expect_failure($q$select * from azcade_builder.games$q$, '42501');
select pg_temp.expect_failure($q$delete from azcade_builder.games$q$, '42501');
select pg_temp.expect_failure($q$insert into azcade_builder.games default values$q$, '42501');
select pg_temp.expect_failure($q$select * from azcade_builder.revisions$q$, '42501');
select pg_temp.expect_failure($q$delete from azcade_builder.revisions$q$, '42501');
select pg_temp.expect_failure($q$insert into azcade_builder.revisions default values$q$, '42501');
select pg_temp.expect_failure($q$select * from azcade_builder.game_audit$q$, '42501');
select pg_temp.expect_failure($q$delete from azcade_builder.game_audit$q$, '42501');
select pg_temp.expect_failure($q$insert into azcade_builder.game_audit default values$q$, '42501');
select pg_temp.expect_failure($q$select * from azcade_builder.game_operations$q$, '42501');
select pg_temp.expect_failure($q$delete from azcade_builder.game_operations$q$, '42501');
select pg_temp.expect_failure($q$insert into azcade_builder.game_operations default values$q$, '42501');
reset role;
savepoint atomic_write;
set local role service_role;
insert into azcade_builder.games(owner_id,slug)
 values('00000000-0000-0000-0000-000000000001','synthetic-rollback');
rollback to atomic_write;
select pg_temp.assert_true(not exists(select from azcade_builder.games where slug='synthetic-rollback'));
rollback;
select not exists(select from azcade_builder.games) as fixtures_rolled_back \gset
\if :fixtures_rolled_back
\else
  \quit 1
\endif
