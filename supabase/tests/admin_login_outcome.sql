\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. Synthetic fixtures only; no real wallet or key.
-- For 2-session concurrency checks, load with -v login_outcome_race=1 and run
-- the documented helper functions from two connections.

-- 1. Reject non-READ COMMITTED isolation levels.
begin isolation level repeatable read;
set local role service_role;
do $$
begin
  perform * from azcade_admin.consume_and_create_session_with_outcome(
    repeat('0', 64), repeat('1', 32), 'synthetic', gen_random_uuid(), repeat('0', 64)
  );
  raise exception 'repeatable read accepted';
exception when raise_exception then
  if sqlerrm <> 'Admin authorization requires READ COMMITTED' then raise; end if;
end $$;
rollback;

-- 2. Single-session outcome, proof-before-role, replay, and privilege assertions.
begin;
insert into azcade_admin.identities(id, wallet, active) values
  ('00000000-0000-4000-8000-000000000311', repeat('5', 32), true),
  ('00000000-0000-4000-8000-000000000312', repeat('6', 32), true),
  ('00000000-0000-4000-8000-000000000313', repeat('7', 32), false);
insert into azcade_admin.roles values
  ('00000000-0000-4000-8000-000000000311', 'Reviewer'),
  ('00000000-0000-4000-8000-000000000311', 'Publisher'),
  ('00000000-0000-4000-8000-000000000313', 'Reviewer');

set local role service_role;
-- Issue challenges for: active+roles (5), active+no-roles (6), inactive+role (7), no-identity (8).
select azcade_admin.issue_challenge(repeat('1', 64), repeat('5', 32), 'msg active', clock_timestamp());
select azcade_admin.issue_challenge(repeat('2', 64), repeat('6', 32), 'msg roleless', clock_timestamp());
select azcade_admin.issue_challenge(repeat('3', 64), repeat('7', 32), 'msg inactive', clock_timestamp());
select azcade_admin.issue_challenge(repeat('4', 64), repeat('8', 32), 'msg unknown', clock_timestamp());
select azcade_admin.issue_challenge(repeat('5', 64), repeat('8', 32), 'msg expired', clock_timestamp());
select azcade_admin.issue_challenge(repeat('6', 64), repeat('5', 32), 'msg future', clock_timestamp());
reset role;

update azcade_admin.challenges
set issued_at = now() - interval '10 minutes', expires_at = now() - interval '5 minutes'
where nonce = repeat('5', 64);

update azcade_admin.challenges
set issued_at = now() + interval '1 minute', expires_at = now() + interval '6 minutes'
where nonce = repeat('6', 64);

set local role service_role;
do $$
declare
  r record;
begin
  -- Proof failures MUST return invalid_proof even for wallets with no identity/roles.
  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('9', 64), repeat('8', 32), 'msg unknown', gen_random_uuid(), repeat('a', 64)
  );
  if r.outcome <> 'invalid_proof' or r.session_id is not null or r.expires_at is not null or r.admin is not null then
    raise exception 'missing nonce did not return invalid_proof';
  end if;

  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('1', 64), repeat('8', 32), 'msg active', gen_random_uuid(), repeat('a', 64)
  );
  if r.outcome <> 'invalid_proof' or r.session_id is not null then
    raise exception 'wallet mismatch disclosed role status';
  end if;

  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('4', 64), repeat('8', 32), 'wrong msg', gen_random_uuid(), repeat('a', 64)
  );
  if r.outcome <> 'invalid_proof' or r.session_id is not null then
    raise exception 'message mismatch disclosed missing identity';
  end if;

  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('2', 64), repeat('6', 32), null, gen_random_uuid(), repeat('a', 64)
  );
  if r.outcome <> 'invalid_proof' or r.session_id is not null then
    raise exception 'null message disclosed roleless identity';
  end if;

  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('5', 64), repeat('8', 32), 'msg expired', gen_random_uuid(), repeat('a', 64)
  );
  if r.outcome <> 'invalid_proof' or r.session_id is not null then
    raise exception 'expired challenge disclosed missing identity';
  end if;

  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('6', 64), repeat('5', 32), 'msg future', gen_random_uuid(), repeat('a', 64)
  );
  if r.outcome <> 'invalid_proof' or r.session_id is not null then
    raise exception 'future challenge accepted';
  end if;

  -- Valid proof + missing identity / inactive identity / empty roles => forbidden (403).
  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('4', 64), repeat('8', 32), 'msg unknown', gen_random_uuid(), repeat('a', 64)
  );
  if r.outcome <> 'forbidden' or r.session_id is not null or r.expires_at is not null or r.admin is not null then
    raise exception 'unknown wallet did not return forbidden';
  end if;

  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('3', 64), repeat('7', 32), 'msg inactive', gen_random_uuid(), repeat('a', 64)
  );
  if r.outcome <> 'forbidden' or r.session_id is not null or r.admin is not null then
    raise exception 'inactive identity did not return forbidden';
  end if;

  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('2', 64), repeat('6', 32), 'msg roleless', gen_random_uuid(), repeat('a', 64)
  );
  if r.outcome <> 'forbidden' or r.session_id is not null or r.admin is not null then
    raise exception 'roleless identity did not return forbidden';
  end if;

  -- Failed insert rolls back atomically without consuming the challenge.
  begin
    perform * from azcade_admin.consume_and_create_session_with_outcome(
      repeat('1', 64), repeat('5', 32), 'msg active', gen_random_uuid(), 'not-a-sha256'
    );
    raise exception 'invalid token hash accepted';
  exception when check_violation then null; end;

  -- Happy path: valid proof + active identity with sorted roles and capabilities.
  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('1', 64),
    repeat('5', 32),
    'msg active',
    '00000000-0000-4000-8000-000000000319',
    repeat('a', 64)
  );
  if r.outcome <> 'ok'
    or r.session_id <> '00000000-0000-4000-8000-000000000319'
    or r.expires_at is null
    or r.admin->>'id' <> '00000000-0000-4000-8000-000000000311'
    or r.admin->>'wallet' <> repeat('5', 32)
    or r.admin->'roles' <> '["Publisher","Reviewer"]'::jsonb
    or r.admin->'capabilities' <> '["admin:read","artifact:download","audit:read","distribution:write","publication:write","review:write"]'::jsonb
  then
    raise exception 'valid login returned unexpected payload: %', r;
  end if;

  -- Replay of consumed challenge returns invalid_proof (401), never ok.
  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('1', 64), repeat('5', 32), 'msg active', gen_random_uuid(), repeat('b', 64)
  );
  if r.outcome <> 'invalid_proof' or r.session_id is not null then
    raise exception 'replayed challenge did not return invalid_proof';
  end if;
end $$;
reset role;

-- Verify no sessions created on denials, and denied challenges remain unconsumed.
do $$
begin
  if (
    select count(*) from azcade_admin.sessions
    where admin_id in (
      '00000000-0000-4000-8000-000000000311',
      '00000000-0000-4000-8000-000000000312',
      '00000000-0000-4000-8000-000000000313'
    )
  ) <> 1 then
    raise exception 'unexpected session count after denials and single login';
  end if;
  if exists (
    select 1 from azcade_admin.challenges
    where nonce in (repeat('2', 64), repeat('3', 64), repeat('4', 64))
      and consumed_at is not null
  ) then
    raise exception 'denied challenge was consumed';
  end if;
  if (select consumed_at from azcade_admin.challenges where nonce = repeat('1', 64)) is null then
    raise exception 'accepted challenge was not consumed';
  end if;
end $$;

-- After revoking roles, replaying the already-consumed challenge MUST still
-- return invalid_proof (401), not forbidden (403).
delete from azcade_admin.roles where admin_id = '00000000-0000-4000-8000-000000000311';
set local role service_role;
do $$
declare
  r record;
begin
  select * into r from azcade_admin.consume_and_create_session_with_outcome(
    repeat('1', 64), repeat('5', 32), 'msg active', gen_random_uuid(), repeat('c', 64)
  );
  if r.outcome <> 'invalid_proof' or r.session_id is not null then
    raise exception 'consumed challenge after role revoke leaked forbidden';
  end if;
end $$;
reset role;

-- Verify least privilege on new type and function.
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_type_privilege(r, 'azcade_admin.login_outcome', 'USAGE') then
      raise exception 'browser role % has type usage', r;
    end if;
    if has_function_privilege(
      r,
      'azcade_admin.consume_and_create_session_with_outcome(text,text,text,uuid,text)',
      'EXECUTE'
    ) then
      raise exception 'browser role % has function execute', r;
    end if;
  end loop;
  if not has_function_privilege(
    'service_role',
    'azcade_admin.consume_and_create_session_with_outcome(text,text,text,uuid,text)',
    'EXECUTE'
  ) then
    raise exception 'service_role missing execute privilege';
  end if;
end $$;
rollback;
\echo 'admin login outcome assertions passed'

\if :{?login_outcome_race}
-- 3. Persistent fixtures for 2-session concurrency tests.
insert into azcade_admin.identities(id, wallet, active) values
  ('00000000-0000-4000-8000-000000000321', repeat('a', 32), true),
  ('00000000-0000-4000-8000-000000000322', repeat('b', 32), true),
  ('00000000-0000-4000-8000-000000000323', repeat('c', 32), true);
insert into azcade_admin.roles values
  ('00000000-0000-4000-8000-000000000321', 'Reviewer'),
  ('00000000-0000-4000-8000-000000000322', 'Reviewer'),
  ('00000000-0000-4000-8000-000000000323', 'Publisher');

select azcade_admin.issue_challenge(repeat('d', 64), repeat('a', 32), 'race replay', clock_timestamp());
select azcade_admin.issue_challenge(repeat('e', 64), repeat('b', 32), 'race revoke', clock_timestamp());
select azcade_admin.issue_challenge(repeat('f', 64), repeat('c', 32), 'race deactivate', clock_timestamp());

create function public.race_login_replay(p_token_hash text)
returns table(outcome azcade_admin.login_outcome, session_id uuid)
language sql security invoker as $$
  select outcome, session_id
  from azcade_admin.consume_and_create_session_with_outcome(
    repeat('d', 64), repeat('a', 32), 'race replay', gen_random_uuid(), p_token_hash
  );
$$;

create function public.race_login_revoke(p_token_hash text)
returns table(outcome azcade_admin.login_outcome, session_id uuid)
language sql security invoker as $$
  select outcome, session_id
  from azcade_admin.consume_and_create_session_with_outcome(
    repeat('e', 64), repeat('b', 32), 'race revoke', gen_random_uuid(), p_token_hash
  );
$$;

create function public.race_login_deactivate(p_token_hash text)
returns table(outcome azcade_admin.login_outcome, session_id uuid)
language sql security invoker as $$
  select outcome, session_id
  from azcade_admin.consume_and_create_session_with_outcome(
    repeat('f', 64), repeat('c', 32), 'race deactivate', gen_random_uuid(), p_token_hash
  );
$$;

grant execute on function public.race_login_replay(text),
  public.race_login_revoke(text),
  public.race_login_deactivate(text) to service_role;
\endif
