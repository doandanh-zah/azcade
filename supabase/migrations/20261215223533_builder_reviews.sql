begin;
create table azcade_builder.review_decisions (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null references azcade_builder.revisions(id),
  outcome text not null check (outcome in ('approve','requestChanges','reject')),
  created_at timestamptz not null default clock_timestamp(),
  actor_builder_id uuid not null references azcade_builder.identities(id),
  prior_decision_id uuid,
  created_transaction_id xid8 not null,
  unique (revision_id,id),
  unique nulls not distinct (revision_id,prior_decision_id),
  foreign key (revision_id,prior_decision_id)
    references azcade_builder.review_decisions(revision_id,id),
  check (prior_decision_id is distinct from id)
);
create index on azcade_builder.review_decisions(revision_id,created_at,id);
create table azcade_builder.feedback (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null,
  decision_id uuid not null,
  message text not null check (length(btrim(message)) > 0),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (revision_id,decision_id)
    references azcade_builder.review_decisions(revision_id,id)
);
create index on azcade_builder.feedback(revision_id,decision_id,created_at,id);
alter table azcade_builder.revisions add column latest_decision_id uuid,
  add foreign key (id,latest_decision_id)
    references azcade_builder.review_decisions(revision_id,id);

-- Refuse to silently bless terminal projections without actual history.
do $$
begin
  if exists(select from azcade_builder.revisions
    where review_state not in ('draft','inReview')) then
    raise exception 'Review history migration requires undecided baseline revisions';
  end if;
end;
$$;

-- Serialize additions with revision updates. A second decision must name the
-- current head, and callers must advance the head before adding another.
create function azcade_builder.guard_review_chain() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare head uuid;
begin
  -- Always overwrite caller input, including non-null forged markers.
  new.created_transaction_id := pg_catalog.pg_current_xact_id();
  select latest_decision_id into head from azcade_builder.revisions
    where id=new.revision_id for update;
  if new.prior_decision_id is distinct from head then
    raise exception using errcode='23514', message='Review predecessor must be current head';
  end if;
  if head is not null and exists (
    select from azcade_builder.review_decisions d where d.id=head
      and (new.created_at,new.id) <= (d.created_at,d.id)
  ) then
    raise exception using errcode='23514', message='Review history must be ordered';
  end if;
  return new;
end;
$$;
create trigger guard_review_chain before insert on azcade_builder.review_decisions
  for each row execute function azcade_builder.guard_review_chain();

-- Membership is sealed at commit, including the latest decision. The full
-- transaction ID identifies the top-level transaction across savepoints.
create function azcade_builder.guard_feedback_membership() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare decision_transaction xid8;
begin
  select created_transaction_id into decision_transaction
    from azcade_builder.review_decisions
    where revision_id=new.revision_id and id=new.decision_id;
  if found and decision_transaction <> pg_catalog.pg_current_xact_id() then
    raise exception using errcode='23514', message='Decision feedback is sealed';
  end if;
  return new;
end;
$$;
create trigger guard_feedback_membership before insert on azcade_builder.feedback
  for each row execute function azcade_builder.guard_feedback_membership();

-- Re-read final rows, rather than queued NEW images, at transaction end.
-- Both sides schedule this check: inserting a decision without moving the
-- pointer must fail just as changing state without a decision does.
create function azcade_builder.check_review_projection() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare revision uuid; state text; head uuid; actual uuid; outcome text;
begin
  if tg_table_name='revisions' then revision := new.id;
  else revision := new.revision_id; end if;
  select review_state,latest_decision_id into state,head
    from azcade_builder.revisions where id=revision;
  select d.id,d.outcome into actual,outcome
    from azcade_builder.review_decisions d where d.revision_id=revision
    order by d.created_at desc,d.id desc limit 1;
  if head is distinct from actual or
    (head is null and state not in ('draft','inReview')) or
    (head is not null and state is distinct from case outcome
      when 'approve' then 'approved' when 'requestChanges' then 'changesRequested'
      when 'reject' then 'rejected' end) then
    raise exception using errcode='23514', message='Review projection does not match history';
  end if;
  return null;
end;
$$;
create constraint trigger check_revision_review after insert or update
  on azcade_builder.revisions deferrable initially deferred
  for each row execute function azcade_builder.check_review_projection();
create constraint trigger check_decision_review after insert
  on azcade_builder.review_decisions deferrable initially deferred
  for each row execute function azcade_builder.check_review_projection();
create trigger immutable_review_decisions before update or delete
  on azcade_builder.review_decisions for each row
  execute function azcade_builder.guard_game_record();
create trigger immutable_feedback before update or delete
  on azcade_builder.feedback for each row
  execute function azcade_builder.guard_game_record();
alter table azcade_builder.review_decisions enable row level security;
alter table azcade_builder.feedback enable row level security;
revoke all on azcade_builder.review_decisions,azcade_builder.feedback
  from public,anon,authenticated;
grant select,insert on azcade_builder.review_decisions,azcade_builder.feedback to service_role;
revoke all on function azcade_builder.guard_review_chain(),
  azcade_builder.check_review_projection(),azcade_builder.guard_feedback_membership()
  from public,anon,authenticated;
grant execute on function azcade_builder.guard_review_chain(),
  azcade_builder.check_review_projection(),azcade_builder.guard_feedback_membership()
  to service_role;
commit;
