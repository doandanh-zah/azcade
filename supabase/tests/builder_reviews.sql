begin;
create function pg_temp.assert_true(ok boolean) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Assertion failed'; end if;
end;
$$;
create function pg_temp.expect_failure(command text, expected text) returns void
language plpgsql as $$
begin
  begin
    execute command;
    set constraints all immediate;
  exception when others then
    if sqlstate = expected then return; end if;
    raise;
  end;
  raise exception 'Expected SQLSTATE % for %', expected, command;
end;
$$;
set local role service_role;
insert into azcade_builder.identities(id,wallet)
 values('00000000-0000-0000-0000-000000000001',repeat('1',32));
insert into azcade_builder.games(id,owner_id,slug)
 values('10000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000001','synthetic-review');
insert into azcade_builder.revisions(id,game_id,metadata)
 values('20000000-0000-0000-0000-000000000001',
 '10000000-0000-0000-0000-000000000001','{"name":"Synthetic"}');
set constraints all immediate;
select pg_temp.assert_true(latest_decision_id is null and review_state='draft')
 from azcade_builder.revisions;
set constraints all deferred;
update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp();
set constraints all immediate;
set constraints all deferred;
-- Each decision and projection is validated together at the transaction boundary.
do $$
declare head uuid; next_id uuid; outcome text; projection text; n integer:=0;
begin
  foreach outcome in array array['requestChanges','reject','approve'] loop
    n:=n+1;
    next_id:=gen_random_uuid();
    projection:=case outcome when 'approve' then 'approved'
      when 'reject' then 'rejected' else 'changesRequested' end;
    insert into azcade_builder.review_decisions
      (id,revision_id,outcome,actor_builder_id,prior_decision_id)
      values(next_id,'20000000-0000-0000-0000-000000000001',outcome,
        '00000000-0000-0000-0000-000000000001',head);
    insert into azcade_builder.feedback(revision_id,decision_id,message)
      values('20000000-0000-0000-0000-000000000001',next_id,'Synthetic feedback '||n);
    update azcade_builder.revisions set latest_decision_id=next_id,
      review_state=projection,version=version+1;
    set constraints all immediate;
    set constraints all deferred;
    head:=next_id;
  end loop;
end;
$$;
set constraints all immediate;
select pg_temp.assert_true(array_agg(outcome order by created_at,id)=
 array['requestChanges','reject','approve']) from azcade_builder.review_decisions;
select pg_temp.assert_true(count(*)=1 and min(f.message)='Synthetic feedback 3')
 from azcade_builder.revisions r join azcade_builder.feedback f
 on f.revision_id=r.id and f.decision_id=r.latest_decision_id;
insert into azcade_builder.revisions(id,game_id,metadata,predecessor_revision_id)
 values('20000000-0000-0000-0000-000000000002',
 '10000000-0000-0000-0000-000000000001','{"name":"Next"}',
 '20000000-0000-0000-0000-000000000001');
select pg_temp.assert_true(count(*)=3) from azcade_builder.review_decisions
 where revision_id='20000000-0000-0000-0000-000000000001';
select pg_temp.expect_failure($q$update azcade_builder.revisions
 set latest_decision_id=(select latest_decision_id from azcade_builder.revisions
 where id='20000000-0000-0000-0000-000000000001')
 where id='20000000-0000-0000-0000-000000000002'$q$,'23503');
set constraints all deferred;
select pg_temp.expect_failure($q$update azcade_builder.revisions set review_state='rejected'
 where id='20000000-0000-0000-0000-000000000001'$q$,'23514');
select pg_temp.expect_failure($q$insert into azcade_builder.review_decisions
 (revision_id,outcome,actor_builder_id,prior_decision_id)
 select id,'reject','00000000-0000-0000-0000-000000000001',latest_decision_id
 from azcade_builder.revisions where id='20000000-0000-0000-0000-000000000001'$q$,'23514');
select pg_temp.expect_failure($q$insert into azcade_builder.feedback(revision_id,decision_id,message)
 select '20000000-0000-0000-0000-000000000002',id,'Wrong revision'
 from azcade_builder.review_decisions limit 1$q$,'23503');
select pg_temp.expect_failure('update azcade_builder.feedback set message=''changed''','42501');
select pg_temp.expect_failure('delete from azcade_builder.review_decisions','42501');
select pg_temp.expect_failure('update azcade_builder.review_decisions set outcome=''reject''','42501');
select pg_temp.expect_failure('delete from azcade_builder.feedback','42501');
reset role;
select pg_temp.expect_failure('update azcade_builder.review_decisions set outcome=''reject''','23514');
select pg_temp.expect_failure('delete from azcade_builder.feedback','23514');
select pg_temp.expect_failure('delete from azcade_builder.review_decisions','23514');
select pg_temp.expect_failure('update azcade_builder.feedback set message=''changed''','23514');
select pg_temp.assert_true(count(*)=2 and bool_and(relrowsecurity)) from pg_class
 where relnamespace='azcade_builder'::regnamespace and relname in ('review_decisions','feedback');
select pg_temp.assert_true(not exists(select from pg_proc
 where pronamespace='azcade_builder'::regnamespace and prosecdef));
set local role anon;
select pg_temp.expect_failure('select * from azcade_builder.review_decisions','42501');
select pg_temp.expect_failure('insert into azcade_builder.feedback default values','42501');
set local role authenticated;
select pg_temp.expect_failure('select * from azcade_builder.feedback','42501');
select pg_temp.expect_failure('insert into azcade_builder.review_decisions default values','42501');
reset role;
grant usage on schema azcade_builder to anon,authenticated;
grant select on azcade_builder.review_decisions,azcade_builder.feedback to anon,authenticated;
set local role anon;
select pg_temp.assert_true(count(*)=0) from azcade_builder.review_decisions;
set local role authenticated;
select pg_temp.assert_true(count(*)=0) from azcade_builder.feedback;
reset role;
rollback;
select not exists(select from azcade_builder.review_decisions) as fixtures_rolled_back \gset
\if :fixtures_rolled_back
\else
  \quit 1
\endif
