-- Backend-only SDK handoff, round session anti-cheat, and off-chain $AZC ledger.
-- Decision 0011: $AZC balances and daily caps are recorded off-chain in Postgres
-- during Phase 2. Anti-Sybil: only verified SGT wallets (sgt_mint IS NOT NULL)
-- earn $AZC; non-SGT wallets can play and complete rounds with 0 $AZC awarded.
-- No browser role receives schema, table, or function privileges.
-- service_role receives schema usage and function execution only.
begin;

create schema azcade_sdk;
revoke all on schema azcade_sdk from public, anon, authenticated, service_role;
grant usage on schema azcade_sdk to service_role;

create table azcade_sdk.handoffs (
  code text primary key check (code ~ '^[0-9a-f]{64}$'),
  purpose text not null check (purpose in ('auth', 'checkout')),
  game_id uuid not null references azcade_builder.games(id),
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  sgt_mint text check (sgt_mint is null or sgt_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 4096),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null check (expires_at > created_at),
  consumed_at timestamptz
);

create index handoffs_game_expires_idx
  on azcade_sdk.handoffs (game_id, expires_at);

create table azcade_sdk.rounds (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references azcade_builder.games(id),
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  sgt_mint text check (sgt_mint is null or sgt_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  nonce text not null unique check (nonce ~ '^[0-9a-f]{32}$'),
  started_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null check (expires_at = started_at + interval '1 hour'),
  submitted_at timestamptz,
  status text not null default 'open'
    check (status in ('open', 'confirmed', 'rejected', 'capReached')),
  outcome text check (outcome is null or outcome in ('win', 'loss', 'complete')),
  score bigint check (score is null or score >= 0),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  evidence jsonb check (evidence is null or octet_length(evidence::text) <= 4096),
  azc_requested integer not null default 0 check (azc_requested >= 0),
  azc_awarded integer not null default 0 check (azc_awarded >= 0 and azc_awarded <= azc_requested)
);

create index rounds_rate_limit_idx
  on azcade_sdk.rounds (game_id, wallet, started_at desc);

create table azcade_sdk.azc_ledger (
  id uuid primary key default gen_random_uuid(),
  sgt_mint text not null check (sgt_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  game_id uuid not null references azcade_builder.games(id),
  round_id uuid not null unique references azcade_sdk.rounds(id),
  utc_day date not null,
  amount integer not null check (amount > 0),
  created_at timestamptz not null default clock_timestamp()
);

create index azc_ledger_sgt_mint_idx
  on azcade_sdk.azc_ledger (sgt_mint, created_at desc);

create table azcade_sdk.azc_daily_totals (
  sgt_mint text not null check (sgt_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  utc_day date not null,
  earned_today integer not null default 0 check (earned_today >= 0),
  primary key (sgt_mint, utc_day)
);

create function azcade_sdk.guard_azc_ledger_immutable() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  raise exception using
    errcode = '23514',
    message = 'AZC ledger is append-only and immutable';
end;
$$;

create trigger guard_azc_ledger_row_immutable
  before update or delete on azcade_sdk.azc_ledger
  for each row execute function azcade_sdk.guard_azc_ledger_immutable();

create trigger guard_azc_ledger_truncate_immutable
  before truncate on azcade_sdk.azc_ledger
  for each statement execute function azcade_sdk.guard_azc_ledger_immutable();

alter table azcade_sdk.handoffs enable row level security;
alter table azcade_sdk.rounds enable row level security;
alter table azcade_sdk.azc_ledger enable row level security;
alter table azcade_sdk.azc_daily_totals enable row level security;

revoke all on all tables in schema azcade_sdk from public, anon, authenticated, service_role;

create function azcade_sdk.resolve_published_game(
  p_identifier text
) returns table (
  game_id uuid,
  slug text,
  metadata jsonb
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uuid uuid;
begin
  if p_identifier is null or length(trim(p_identifier)) = 0 then
    return;
  end if;

  begin
    v_uuid := p_identifier::uuid;
  exception when invalid_text_representation then
    v_uuid := null;
  end;

  return query
  select
    g.id as game_id,
    g.slug,
    r.metadata
  from azcade_builder.games g
  join azcade_builder.revisions r
    on r.game_id = g.id
   and r.id = g.published_revision_id
  where g.published_revision_id is not null
    and (
      g.slug = p_identifier
      or (v_uuid is not null and g.id = v_uuid)
    )
  limit 1;
end;
$$;

create function azcade_sdk.create_handoff(
  p_code text,
  p_purpose text,
  p_game_id uuid,
  p_wallet text,
  p_sgt_mint text,
  p_payload jsonb default '{}'::jsonb,
  p_ttl_seconds integer default 120
) returns azcade_sdk.handoffs
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_row azcade_sdk.handoffs;
begin
  if p_ttl_seconds is null or p_ttl_seconds < 1 or p_ttl_seconds > 600 then
    raise exception 'Invalid handoff TTL' using errcode = '22023';
  end if;

  if p_payload is null then
    p_payload := '{}'::jsonb;
  end if;

  insert into azcade_sdk.handoffs (
    code,
    purpose,
    game_id,
    wallet,
    sgt_mint,
    payload,
    created_at,
    expires_at
  ) values (
    p_code,
    p_purpose,
    p_game_id,
    p_wallet,
    p_sgt_mint,
    p_payload,
    v_now,
    v_now + make_interval(secs => p_ttl_seconds)
  )
  returning * into v_row;

  return v_row;
end;
$$;

create function azcade_sdk.exchange_handoff(
  p_code text,
  p_game_id uuid
) returns setof azcade_sdk.handoffs
language sql volatile security definer set search_path = '' as $$
  update azcade_sdk.handoffs
  set consumed_at = clock_timestamp()
  where code = p_code
    and game_id = p_game_id
    and consumed_at is null
    and expires_at > clock_timestamp()
  returning *;
$$;

create function azcade_sdk.start_round(
  p_game_id uuid,
  p_wallet text,
  p_sgt_mint text,
  p_nonce text,
  p_max_per_hour integer default 30
) returns table (
  round_id uuid,
  game_id uuid,
  started_at timestamptz,
  expires_at timestamptz,
  nonce text
)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_recent_count integer;
  v_row azcade_sdk.rounds;
begin
  if p_max_per_hour is null or p_max_per_hour < 1 then
    raise exception 'Invalid hourly rate limit' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_game_id::text || ':' || p_wallet, 0)
  );

  select count(*)::integer
    into v_recent_count
  from azcade_sdk.rounds r
  where r.game_id = p_game_id
    and r.wallet = p_wallet
    and r.started_at > v_now - interval '1 hour';

  if v_recent_count >= p_max_per_hour then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  insert into azcade_sdk.rounds (
    game_id,
    wallet,
    sgt_mint,
    nonce,
    started_at,
    expires_at
  ) values (
    p_game_id,
    p_wallet,
    p_sgt_mint,
    p_nonce,
    v_now,
    v_now + interval '1 hour'
  )
  returning * into v_row;

  return query
  select
    v_row.id,
    v_row.game_id,
    v_row.started_at,
    v_row.expires_at,
    v_row.nonce;
end;
$$;

create function azcade_sdk.submit_round(
  p_round_id uuid,
  p_game_id uuid,
  p_wallet text,
  p_nonce text,
  p_outcome text,
  p_score bigint,
  p_duration_ms integer,
  p_evidence jsonb,
  p_min_duration_ms integer,
  p_azc_reward integer,
  p_daily_cap integer
) returns table (
  status text,
  round_id uuid,
  azc_requested integer,
  azc_awarded integer,
  cap_reached boolean,
  balance bigint,
  earned_today integer,
  daily_cap integer,
  seeker_verified boolean
)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_round azcade_sdk.rounds;
  v_now timestamptz := clock_timestamp();
  v_utc_day date := (v_now at time zone 'UTC')::date;
  v_elapsed_ms double precision;
  v_seeker_verified boolean;
  v_earned_today integer := 0;
  v_balance bigint := 0;
  v_awarded integer := 0;
  v_status text;
  v_cap_reached boolean := false;
begin
  if p_outcome is null or p_outcome not in ('win', 'loss', 'complete') then
    raise exception 'Invalid round outcome' using errcode = '22023';
  end if;
  if p_score is null or p_score < 0 then
    raise exception 'Invalid round score' using errcode = '22023';
  end if;
  if p_duration_ms is null or p_duration_ms < 0 then
    raise exception 'Invalid round duration' using errcode = '22023';
  end if;
  if p_min_duration_ms is null or p_min_duration_ms < 0 then
    raise exception 'Invalid minimum duration' using errcode = '22023';
  end if;
  if p_azc_reward is null or p_azc_reward < 0 then
    raise exception 'Invalid AZC reward' using errcode = '22023';
  end if;
  if p_daily_cap is null or p_daily_cap < 0 then
    raise exception 'Invalid daily cap' using errcode = '22023';
  end if;
  if p_evidence is not null and octet_length(p_evidence::text) > 4096 then
    raise exception 'EVIDENCE_TOO_LARGE' using errcode = '22023';
  end if;

  select *
    into v_round
  from azcade_sdk.rounds r
  where r.id = p_round_id
    and r.game_id = p_game_id
    and r.wallet = p_wallet
    and r.nonce = p_nonce
  for update;

  if not found then
    raise exception 'ROUND_NOT_FOUND' using errcode = 'P0001';
  end if;

  v_seeker_verified := (v_round.sgt_mint is not null);

  -- Idempotent replay check: identical payload returns stored result without double-crediting.
  if v_round.submitted_at is not null then
    if v_round.outcome is distinct from p_outcome
       or v_round.score is distinct from p_score
       or v_round.duration_ms is distinct from p_duration_ms
       or v_round.evidence is distinct from p_evidence then
      raise exception 'CONFLICT' using errcode = 'P0001';
    end if;

    if v_seeker_verified then
      select coalesce(sum(l.amount), 0)::bigint
        into v_balance
      from azcade_sdk.azc_ledger l
      where l.sgt_mint = v_round.sgt_mint;

      select coalesce(dt.earned_today, 0)
        into v_earned_today
      from azcade_sdk.azc_daily_totals dt
      where dt.sgt_mint = v_round.sgt_mint
        and dt.utc_day = v_utc_day;
      if not found then
        v_earned_today := 0;
      end if;

      v_cap_reached := (v_round.status <> 'rejected')
        and (v_round.status = 'capReached' or v_earned_today >= p_daily_cap);
    end if;

    return query
    select
      v_round.status,
      v_round.id,
      v_round.azc_requested,
      v_round.azc_awarded,
      v_cap_reached,
      v_balance,
      v_earned_today,
      p_daily_cap,
      v_seeker_verified;
    return;
  end if;

  -- Expiry and server-side anti-cheat duration checks.
  v_elapsed_ms := extract(epoch from (v_now - v_round.started_at)) * 1000.0;
  if v_round.expires_at <= v_now
     or p_duration_ms < p_min_duration_ms
     or v_elapsed_ms < p_min_duration_ms then
    update azcade_sdk.rounds
    set submitted_at = v_now,
        status = 'rejected',
        outcome = p_outcome,
        score = p_score,
        duration_ms = p_duration_ms,
        evidence = p_evidence,
        azc_requested = case when v_seeker_verified then p_azc_reward else 0 end,
        azc_awarded = 0
    where id = v_round.id;

    if v_seeker_verified then
      select coalesce(sum(l.amount), 0)::bigint
        into v_balance
      from azcade_sdk.azc_ledger l
      where l.sgt_mint = v_round.sgt_mint;

      select coalesce(dt.earned_today, 0)
        into v_earned_today
      from azcade_sdk.azc_daily_totals dt
      where dt.sgt_mint = v_round.sgt_mint
        and dt.utc_day = v_utc_day;
      if not found then
        v_earned_today := 0;
      end if;
    end if;

    return query
    select
      'rejected'::text,
      v_round.id,
      case when v_seeker_verified then p_azc_reward else 0 end,
      0,
      false,
      v_balance,
      v_earned_today,
      p_daily_cap,
      v_seeker_verified;
    return;
  end if;

  -- Anti-Sybil: non-SGT wallets complete rounds with 0 $AZC and no ledger row.
  if not v_seeker_verified then
    update azcade_sdk.rounds
    set submitted_at = v_now,
        status = 'confirmed',
        outcome = p_outcome,
        score = p_score,
        duration_ms = p_duration_ms,
        evidence = p_evidence,
        azc_requested = 0,
        azc_awarded = 0
    where id = v_round.id;

    return query
    select
      'confirmed'::text,
      v_round.id,
      0,
      0,
      false,
      0::bigint,
      0,
      p_daily_cap,
      false;
    return;
  end if;

  -- Verified SGT wallet: lock daily total row, clamp award, and append to immutable ledger.
  insert into azcade_sdk.azc_daily_totals (sgt_mint, utc_day, earned_today)
  values (v_round.sgt_mint, v_utc_day, 0)
  on conflict (sgt_mint, utc_day) do nothing;

  select dt.earned_today
    into v_earned_today
  from azcade_sdk.azc_daily_totals dt
  where dt.sgt_mint = v_round.sgt_mint
    and dt.utc_day = v_utc_day
  for update;

  v_awarded := least(p_azc_reward, greatest(0, p_daily_cap - v_earned_today));
  v_status := case
    when v_awarded = 0 and p_azc_reward > 0 then 'capReached'
    else 'confirmed'
  end;

  update azcade_sdk.rounds
  set submitted_at = v_now,
      status = v_status,
      outcome = p_outcome,
      score = p_score,
      duration_ms = p_duration_ms,
      evidence = p_evidence,
      azc_requested = p_azc_reward,
      azc_awarded = v_awarded
  where id = v_round.id;

  if v_awarded > 0 then
    v_earned_today := v_earned_today + v_awarded;

    update azcade_sdk.azc_daily_totals
    set earned_today = v_earned_today
    where sgt_mint = v_round.sgt_mint
      and utc_day = v_utc_day;

    insert into azcade_sdk.azc_ledger (
      sgt_mint,
      wallet,
      game_id,
      round_id,
      utc_day,
      amount
    ) values (
      v_round.sgt_mint,
      v_round.wallet,
      v_round.game_id,
      v_round.id,
      v_utc_day,
      v_awarded
    );
  end if;

  select coalesce(sum(l.amount), 0)::bigint
    into v_balance
  from azcade_sdk.azc_ledger l
  where l.sgt_mint = v_round.sgt_mint;

  v_cap_reached := (v_status = 'capReached' or v_earned_today >= p_daily_cap);

  return query
  select
    v_status,
    v_round.id,
    p_azc_reward,
    v_awarded,
    v_cap_reached,
    v_balance,
    v_earned_today,
    p_daily_cap,
    true;
end;
$$;

create function azcade_sdk.get_player_azc_summary(
  p_sgt_mint text,
  p_daily_cap integer default 500
) returns table (
  balance bigint,
  earned_today integer,
  daily_cap integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_utc_day date := (clock_timestamp() at time zone 'UTC')::date;
  v_balance bigint := 0;
  v_earned_today integer := 0;
begin
  if p_daily_cap is null or p_daily_cap < 0 then
    raise exception 'Invalid daily cap' using errcode = '22023';
  end if;

  if p_sgt_mint is null then
    return query select 0::bigint, 0, p_daily_cap;
    return;
  end if;

  select coalesce(sum(l.amount), 0)::bigint
    into v_balance
  from azcade_sdk.azc_ledger l
  where l.sgt_mint = p_sgt_mint;

  select coalesce(dt.earned_today, 0)
    into v_earned_today
  from azcade_sdk.azc_daily_totals dt
  where dt.sgt_mint = p_sgt_mint
    and dt.utc_day = v_utc_day;
  if not found then
    v_earned_today := 0;
  end if;

  return query select v_balance, v_earned_today, p_daily_cap;
end;
$$;

revoke all on all functions in schema azcade_sdk from public, anon, authenticated, service_role;
grant execute on function
  azcade_sdk.resolve_published_game(text),
  azcade_sdk.create_handoff(text, text, uuid, text, text, jsonb, integer),
  azcade_sdk.exchange_handoff(text, uuid),
  azcade_sdk.start_round(uuid, text, text, text, integer),
  azcade_sdk.submit_round(uuid, uuid, text, text, text, bigint, integer, jsonb, integer, integer, integer),
  azcade_sdk.get_player_azc_summary(text, integer)
to service_role;

commit;
