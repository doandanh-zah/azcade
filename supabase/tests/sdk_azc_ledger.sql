\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. All fixtures are synthetic, with no associated keypair.
begin;

-- Seed a synthetic builder identity + published game so FK references to azcade_builder.games hold.
insert into azcade_builder.identities (id, wallet)
values ('10000000-0000-4000-8000-000000000372', repeat('9', 32));

insert into azcade_builder.games (id, owner_id, slug)
values (
  '20000000-0000-4000-8000-000000000372',
  '10000000-0000-4000-8000-000000000372',
  'synthetic-sdk-game'
);

insert into azcade_builder.revisions (id, game_id, metadata, review_state, submitted_at)
values (
  '30000000-0000-4000-8000-000000000372',
  '20000000-0000-4000-8000-000000000372',
  '{"name":"Synthetic SDK Game","azcPerRound":25}'::jsonb,
  'approved',
  clock_timestamp()
);

update azcade_builder.games
set published_revision_id = '30000000-0000-4000-8000-000000000372'
where id = '20000000-0000-4000-8000-000000000372';

insert into azcade_builder.games (id, owner_id, slug)
values (
  '20000000-0000-4000-8000-000000000373',
  '10000000-0000-4000-8000-000000000372',
  'other-sdk-game'
);

set local role service_role;

-- 1. resolve_published_game resolves by slug or UUID and ignores unpublished games.
do $$
declare
  g record;
begin
  select * into g from azcade_sdk.resolve_published_game('synthetic-sdk-game');
  if not found or g.game_id <> '20000000-0000-4000-8000-000000000372' then
    raise exception 'resolve_published_game by slug failed';
  end if;

  select * into g from azcade_sdk.resolve_published_game('20000000-0000-4000-8000-000000000372');
  if not found or g.slug <> 'synthetic-sdk-game' then
    raise exception 'resolve_published_game by uuid failed';
  end if;

  if exists (select 1 from azcade_sdk.resolve_published_game('other-sdk-game')) then
    raise exception 'unpublished game was resolved';
  end if;
end $$;

-- 2. Handoff create, single-use exchange, replay rejection, wrong game rejection, payload cap.
do $$
declare
  h azcade_sdk.handoffs;
  exchanged azcade_sdk.handoffs;
  n int;
  v_game uuid := '20000000-0000-4000-8000-000000000372';
  v_other_game uuid := '20000000-0000-4000-8000-000000000373';
begin
  h := azcade_sdk.create_handoff(
    repeat('a', 64),
    'auth',
    v_game,
    repeat('1', 32),
    repeat('A', 32),
    '{"source":"lobby"}'::jsonb,
    120
  );
  if h.code <> repeat('a', 64) or h.consumed_at is not null then
    raise exception 'create_handoff failed';
  end if;

  -- Oversized payload (> 4096 bytes) must fail check constraint.
  begin
    perform azcade_sdk.create_handoff(
      repeat('b', 64),
      'auth',
      v_game,
      repeat('1', 32),
      repeat('A', 32),
      jsonb_build_object('blob', repeat('x', 4100)),
      120
    );
    raise exception 'oversized handoff payload allowed';
  exception when check_violation then null;
  end;

  -- Wrong game_id must not consume the handoff.
  select count(*) into n
  from azcade_sdk.exchange_handoff(repeat('a', 64), v_other_game);
  if n <> 0 then
    raise exception 'wrong game consumed handoff';
  end if;

  -- Correct game_id exchanges once and marks consumed_at.
  select * into exchanged
  from azcade_sdk.exchange_handoff(repeat('a', 64), v_game);
  if not found or exchanged.consumed_at is null or exchanged.sgt_mint <> repeat('A', 32) then
    raise exception 'exchange_handoff failed';
  end if;

  -- Replay exchange must return 0 rows.
  select count(*) into n
  from azcade_sdk.exchange_handoff(repeat('a', 64), v_game);
  if n <> 0 then
    raise exception 'handoff replay allowed';
  end if;
end $$;

-- Test expired handoff cannot be exchanged (temporarily backdate as owner).
reset role;
insert into azcade_sdk.handoffs (
  code, purpose, game_id, wallet, sgt_mint, payload, created_at, expires_at
) values (
  repeat('e', 64),
  'checkout',
  '20000000-0000-4000-8000-000000000372',
  repeat('1', 32),
  repeat('A', 32),
  '{"item":"pass"}'::jsonb,
  clock_timestamp() - interval '5 minutes',
  clock_timestamp() - interval '1 minute'
);
set local role service_role;

do $$
declare
  n int;
begin
  select count(*) into n
  from azcade_sdk.exchange_handoff(
    repeat('e', 64),
    '20000000-0000-4000-8000-000000000372'
  );
  if n <> 0 then
    raise exception 'expired handoff was exchanged';
  end if;
end $$;

-- 3. Round start + hourly rate limit enforcement.
do $$
declare
  r1 record;
  r2 record;
  v_game uuid := '20000000-0000-4000-8000-000000000372';
  v_wallet text := repeat('2', 32);
begin
  select * into r1 from azcade_sdk.start_round(v_game, v_wallet, repeat('B', 32), repeat('1', 32), 2);
  if not found or r1.nonce <> repeat('1', 32) then
    raise exception 'start_round 1 failed';
  end if;

  select * into r2 from azcade_sdk.start_round(v_game, v_wallet, repeat('B', 32), repeat('2', 32), 2);
  if not found or r2.nonce <> repeat('2', 32) then
    raise exception 'start_round 2 failed';
  end if;

  begin
    perform * from azcade_sdk.start_round(v_game, v_wallet, repeat('B', 32), repeat('3', 32), 2);
    raise exception 'hourly rate limit bypassed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'RATE_LIMITED' then raise; end if;
  end;
end $$;

-- 4. Submit round: SGT wallet happy path, replay idempotency, conflict, partial clamp & capReached.
do $$
declare
  v_game uuid := '20000000-0000-4000-8000-000000000372';
  v_wallet text := repeat('3', 32);
  v_sgt text := repeat('C', 32);
  r1 record;
  r2 record;
  r3 record;
  s1 record;
  s1_replay record;
  s2 record;
  s3 record;
  summary record;
begin
  select * into r1 from azcade_sdk.start_round(v_game, v_wallet, v_sgt, repeat('a', 31) || '1', 10);
  select * into s1 from azcade_sdk.submit_round(
    r1.round_id, v_game, v_wallet, r1.nonce,
    'win', 1200, 15000, '{"stage":1}'::jsonb,
    0, 30, 50
  );
  if s1.status <> 'confirmed' or s1.azc_requested <> 30 or s1.azc_awarded <> 30
     or s1.cap_reached <> false or s1.balance <> 30 or s1.earned_today <> 30
     or s1.daily_cap <> 50 or s1.seeker_verified <> true then
    raise exception 'SGT happy path failed: %', s1;
  end if;

  -- Identical replay must return stored result without double-crediting.
  select * into s1_replay from azcade_sdk.submit_round(
    r1.round_id, v_game, v_wallet, r1.nonce,
    'win', 1200, 15000, '{"stage":1}'::jsonb,
    0, 30, 50
  );
  if s1_replay.status <> 'confirmed' or s1_replay.azc_awarded <> 30
     or s1_replay.balance <> 30 or s1_replay.earned_today <> 30 then
    raise exception 'replay double-credited or mismatched: %', s1_replay;
  end if;

  -- Conflicting replay (different score) must raise P0001 CONFLICT.
  begin
    perform * from azcade_sdk.submit_round(
      r1.round_id, v_game, v_wallet, r1.nonce,
      'win', 9999, 15000, '{"stage":1}'::jsonb,
      0, 30, 50
    );
    raise exception 'conflicting replay allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'CONFLICT' then raise; end if;
  end;

  -- Second round partially clamped by daily cap (remaining = 20 of 50).
  select * into r2 from azcade_sdk.start_round(v_game, v_wallet, v_sgt, repeat('a', 31) || '2', 10);
  select * into s2 from azcade_sdk.submit_round(
    r2.round_id, v_game, v_wallet, r2.nonce,
    'complete', 800, 12000, null,
    0, 30, 50
  );
  if s2.status <> 'confirmed' or s2.azc_requested <> 30 or s2.azc_awarded <> 20
     or s2.cap_reached <> true or s2.balance <> 50 or s2.earned_today <> 50 then
    raise exception 'partial cap clamp failed: %', s2;
  end if;

  -- Third round at 0 remaining allowance must return capReached with 0 awarded.
  select * into r3 from azcade_sdk.start_round(v_game, v_wallet, v_sgt, repeat('a', 31) || '3', 10);
  select * into s3 from azcade_sdk.submit_round(
    r3.round_id, v_game, v_wallet, r3.nonce,
    'win', 1500, 18000, null,
    0, 30, 50
  );
  if s3.status <> 'capReached' or s3.azc_requested <> 30 or s3.azc_awarded <> 0
     or s3.cap_reached <> true or s3.balance <> 50 or s3.earned_today <> 50 then
    raise exception 'capReached check failed: %', s3;
  end if;

  -- get_player_azc_summary matches accumulated balance and earned_today.
  select * into summary from azcade_sdk.get_player_azc_summary(v_sgt, 50);
  if summary.balance <> 50 or summary.earned_today <> 50 or summary.daily_cap <> 50 then
    raise exception 'get_player_azc_summary failed: %', summary;
  end if;
end $$;

-- 5. Anti-Sybil: non-SGT wallet completes round with 0 $AZC and 0 ledger rows.
do $$
declare
  v_game uuid := '20000000-0000-4000-8000-000000000372';
  v_wallet text := repeat('4', 32);
  r record;
  s record;
begin
  select * into r from azcade_sdk.start_round(v_game, v_wallet, null, repeat('b', 31) || '1', 10);
  select * into s from azcade_sdk.submit_round(
    r.round_id, v_game, v_wallet, r.nonce,
    'win', 500, 10000, '{"ok":true}'::jsonb,
    0, 25, 500
  );
  if s.status <> 'confirmed' or s.azc_requested <> 0 or s.azc_awarded <> 0
     or s.cap_reached <> false or s.balance <> 0 or s.earned_today <> 0
     or s.seeker_verified <> false then
    raise exception 'non-SGT anti-Sybil check failed: %', s;
  end if;
end $$;

-- Verify 0 ledger rows exist for non-SGT wallet (as owner).
reset role;
do $$
declare
  n int;
begin
  select count(*) into n
  from azcade_sdk.azc_ledger
  where wallet = repeat('4', 32);
  if n <> 0 then
    raise exception 'non-SGT wallet wrote to azc_ledger';
  end if;
end $$;

-- 6. Anti-cheat: too-short duration (client or server elapsed) rejected with 0 awarded.
set local role service_role;
do $$
declare
  v_game uuid := '20000000-0000-4000-8000-000000000372';
  v_wallet text := repeat('5', 32);
  v_sgt text := repeat('D', 32);
  r record;
  s record;
begin
  select * into r from azcade_sdk.start_round(v_game, v_wallet, v_sgt, repeat('c', 31) || '1', 10);
  -- Server elapsed time is < 5000ms even if client claims 10000ms.
  select * into s from azcade_sdk.submit_round(
    r.round_id, v_game, v_wallet, r.nonce,
    'win', 100, 10000, null,
    5000, 25, 500
  );
  if s.status <> 'rejected' or s.azc_awarded <> 0 or s.balance <> 0 then
    raise exception 'server elapsed anti-cheat failed: %', s;
  end if;
end $$;

-- 7. Ledger immutability: UPDATE, DELETE, TRUNCATE on azc_ledger must fail.
reset role;
do $$
begin
  begin
    update azcade_sdk.azc_ledger set amount = 999;
    raise exception 'azc_ledger UPDATE allowed';
  exception when check_violation then null;
  end;

  begin
    delete from azcade_sdk.azc_ledger;
    raise exception 'azc_ledger DELETE allowed';
  exception when check_violation then null;
  end;

  begin
    truncate table azcade_sdk.azc_ledger;
    raise exception 'azc_ledger TRUNCATE allowed';
  exception when check_violation then null;
  end;
end $$;

-- 8. Role isolation and RLS checks.
do $$
declare
  r text;
  t text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_schema_privilege(r, 'azcade_sdk', 'USAGE') then
      raise exception 'azcade_sdk schema exposed to %', r;
    end if;
    foreach t in array array['handoffs', 'rounds', 'azc_ledger', 'azc_daily_totals'] loop
      if has_table_privilege(r, 'azcade_sdk.' || t, 'SELECT,INSERT,UPDATE,DELETE') then
        raise exception 'azcade_sdk.% exposed to %', t, r;
      end if;
    end loop;
    if has_function_privilege(r, 'azcade_sdk.get_player_azc_summary(text,integer)', 'EXECUTE') then
      raise exception 'azcade_sdk function exposed to %', r;
    end if;
  end loop;

  foreach t in array array['handoffs', 'rounds', 'azc_ledger', 'azc_daily_totals'] loop
    if has_table_privilege('service_role', 'azcade_sdk.' || t, 'SELECT,INSERT,UPDATE,DELETE') then
      raise exception 'service_role has direct table privilege on azcade_sdk.%', t;
    end if;
  end loop;

  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'azcade_sdk'
      and c.relkind = 'r'
      and not c.relrowsecurity
  ) then
    raise exception 'missing RLS on azcade_sdk table';
  end if;
end $$;

set local role service_role;
do $$ begin
  begin
    perform * from azcade_sdk.azc_ledger;
    raise exception 'service_role direct azc_ledger read allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role anon;
do $$ begin
  begin
    perform * from azcade_sdk.get_player_azc_summary(repeat('C', 32), 500);
    raise exception 'anon execute succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
\echo 'sdk azc ledger assertions passed'
