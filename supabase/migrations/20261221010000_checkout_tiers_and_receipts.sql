begin;

alter table azcade_builder.games
  add column publishing_tier text not null default 'standard_15'
    check (publishing_tier in ('founding_0', 'standard_15', 'full_service_30')),
  add column fee_bps integer not null default 1500,
  add column payout_wallet text
    check (payout_wallet is null or payout_wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  add column price_currency text
    check (price_currency is null or price_currency in ('USDC', 'SOL')),
  add column price_base_units bigint
    check (price_base_units is null or price_base_units > 0),
  add constraint games_publishing_tier_fee_bps_check check (
    (publishing_tier = 'founding_0' and fee_bps = 0)
    or (publishing_tier = 'standard_15' and fee_bps = 1500)
    or (publishing_tier = 'full_service_30' and fee_bps = 3000)
  ),
  add constraint games_price_pair_check check (
    (price_currency is null) = (price_base_units is null)
  );

create schema azcade_checkout;
revoke all on schema azcade_checkout from public, anon, authenticated, service_role;
grant usage on schema azcade_checkout to service_role;

create table azcade_checkout.quotes (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references azcade_builder.games(id),
  buyer_wallet text not null check (buyer_wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  currency text not null check (currency in ('USDC', 'SOL')),
  mint text check (
    (currency = 'SOL' and mint is null)
    or (currency = 'USDC' and mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$')
  ),
  decimals smallint not null check (
    decimals in (6, 9)
    and (
      (currency = 'USDC' and decimals = 6)
      or (currency = 'SOL' and decimals = 9)
    )
  ),
  total_base_units bigint not null check (total_base_units > 0),
  fee_bps integer not null check (fee_bps in (0, 1500, 3000)),
  platform_base_units bigint not null check (platform_base_units >= 0),
  dev_base_units bigint not null check (
    dev_base_units > 0
    and dev_base_units + platform_base_units = total_base_units
  ),
  dev_wallet text not null check (dev_wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  treasury_wallet text not null check (treasury_wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  status text not null default 'open' check (status in ('open', 'confirmed', 'expired')),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null check (expires_at > created_at)
);

create index quotes_game_buyer_idx
  on azcade_checkout.quotes(game_id, buyer_wallet, created_at desc);

create table azcade_checkout.receipts (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null unique references azcade_checkout.quotes(id),
  game_id uuid not null references azcade_builder.games(id),
  buyer_wallet text not null check (buyer_wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  tx_signature text not null unique check (tx_signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,96}$'),
  currency text not null check (currency in ('USDC', 'SOL')),
  total_base_units bigint not null check (total_base_units > 0),
  dev_base_units bigint not null check (dev_base_units > 0),
  platform_base_units bigint not null check (platform_base_units >= 0),
  fee_bps integer not null check (fee_bps in (0, 1500, 3000)),
  slot bigint not null check (slot >= 0),
  confirmed_at timestamptz not null default clock_timestamp(),
  check (dev_base_units + platform_base_units = total_base_units)
);

create index receipts_game_confirmed_idx
  on azcade_checkout.receipts(game_id, confirmed_at desc, id desc);

create function azcade_checkout.guard_receipt_immutable()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception using errcode = '23514', message = 'Receipt is immutable';
end;
$$;

create trigger guard_receipt_immutable
  before update or delete on azcade_checkout.receipts
  for each row execute function azcade_checkout.guard_receipt_immutable();

create function azcade_checkout.resolve_game_id(
  p_slug text
)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select g.id
  from azcade_builder.games g
  where p_slug is not null
    and g.slug = p_slug
  limit 1;
$$;

create function azcade_checkout.set_game_pricing(
  p_owner_id uuid,
  p_game_id uuid,
  p_tier text,
  p_payout_wallet text,
  p_currency text,
  p_price_base_units bigint
)
returns table (
  game_id uuid,
  publishing_tier text,
  fee_bps integer,
  payout_wallet text,
  price_currency text,
  price_base_units bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_fee_bps integer;
begin
  if p_owner_id is null or p_game_id is null then
    raise exception using errcode = '22004', message = 'Owner and game are required';
  end if;

  if p_tier = 'founding_0' then
    v_fee_bps := 0;
  elsif p_tier = 'standard_15' then
    v_fee_bps := 1500;
  elsif p_tier = 'full_service_30' then
    v_fee_bps := 3000;
  else
    raise exception using errcode = 'P0001', message = 'INVALID_PUBLISHING_TIER';
  end if;

  select g.owner_id
    into v_owner_id
  from azcade_builder.games g
  where g.id = p_game_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'GAME_NOT_FOUND';
  end if;

  if v_owner_id <> p_owner_id then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN';
  end if;

  return query
  update azcade_builder.games g
  set
    publishing_tier = p_tier,
    fee_bps = v_fee_bps,
    payout_wallet = p_payout_wallet,
    price_currency = p_currency,
    price_base_units = p_price_base_units,
    updated_at = clock_timestamp()
  where g.id = p_game_id
  returning
    g.id,
    g.publishing_tier,
    g.fee_bps,
    g.payout_wallet,
    g.price_currency,
    g.price_base_units;
end;
$$;

create function azcade_checkout.create_quote(
  p_game_id uuid,
  p_buyer_wallet text,
  p_treasury_wallet text,
  p_usdc_mint text,
  p_ttl_seconds integer default 300
)
returns table (
  id uuid,
  game_id uuid,
  buyer_wallet text,
  publishing_tier text,
  currency text,
  mint text,
  decimals smallint,
  total_base_units bigint,
  fee_bps integer,
  platform_base_units bigint,
  dev_base_units bigint,
  dev_wallet text,
  treasury_wallet text,
  status text,
  created_at timestamptz,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game record;
  v_platform bigint;
  v_dev bigint;
  v_mint text;
  v_decimals smallint;
  v_now timestamptz;
  v_expires timestamptz;
  v_quote azcade_checkout.quotes;
begin
  if p_game_id is null or p_buyer_wallet is null or p_treasury_wallet is null then
    raise exception using errcode = '22004', message = 'Game, buyer wallet, and treasury wallet are required';
  end if;

  if p_ttl_seconds is null or p_ttl_seconds < 30 or p_ttl_seconds > 3600 then
    raise exception using errcode = 'P0001', message = 'INVALID_TTL_SECONDS';
  end if;

  select
    g.id,
    g.publishing_tier,
    g.fee_bps,
    g.payout_wallet,
    g.price_currency,
    g.price_base_units
    into v_game
  from azcade_builder.games g
  where g.id = p_game_id;

  if not found then
    raise exception using errcode = 'P0001', message = 'GAME_NOT_FOUND';
  end if;

  if v_game.price_currency is null or v_game.price_base_units is null then
    raise exception using errcode = 'P0001', message = 'GAME_NOT_PRICED';
  end if;

  if v_game.payout_wallet is null then
    raise exception using errcode = 'P0001', message = 'MISSING_PAYOUT_WALLET';
  end if;

  if v_game.price_currency = 'USDC' then
    if p_usdc_mint is null or p_usdc_mint !~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' then
      raise exception using errcode = 'P0001', message = 'INVALID_USDC_MINT';
    end if;
    v_mint := p_usdc_mint;
    v_decimals := 6;
  else
    v_mint := null;
    v_decimals := 9;
  end if;

  v_platform := trunc((v_game.price_base_units::numeric * v_game.fee_bps::numeric) / 10000)::bigint;
  v_dev := v_game.price_base_units - v_platform;
  v_now := clock_timestamp();
  v_expires := v_now + make_interval(secs => p_ttl_seconds);

  insert into azcade_checkout.quotes (
    game_id,
    buyer_wallet,
    currency,
    mint,
    decimals,
    total_base_units,
    fee_bps,
    platform_base_units,
    dev_base_units,
    dev_wallet,
    treasury_wallet,
    status,
    created_at,
    expires_at
  )
  values (
    v_game.id,
    p_buyer_wallet,
    v_game.price_currency,
    v_mint,
    v_decimals,
    v_game.price_base_units,
    v_game.fee_bps,
    v_platform,
    v_dev,
    v_game.payout_wallet,
    p_treasury_wallet,
    'open',
    v_now,
    v_expires
  )
  returning * into v_quote;

  return query
  select
    v_quote.id,
    v_quote.game_id,
    v_quote.buyer_wallet,
    v_game.publishing_tier,
    v_quote.currency,
    v_quote.mint,
    v_quote.decimals,
    v_quote.total_base_units,
    v_quote.fee_bps,
    v_quote.platform_base_units,
    v_quote.dev_base_units,
    v_quote.dev_wallet,
    v_quote.treasury_wallet,
    v_quote.status,
    v_quote.created_at,
    v_quote.expires_at;
end;
$$;

create function azcade_checkout.get_quote(
  p_quote_id uuid,
  p_buyer_wallet text
)
returns table (
  id uuid,
  game_id uuid,
  buyer_wallet text,
  publishing_tier text,
  currency text,
  mint text,
  decimals smallint,
  total_base_units bigint,
  fee_bps integer,
  platform_base_units bigint,
  dev_base_units bigint,
  dev_wallet text,
  treasury_wallet text,
  status text,
  created_at timestamptz,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    q.id,
    q.game_id,
    q.buyer_wallet,
    g.publishing_tier,
    q.currency,
    q.mint,
    q.decimals,
    q.total_base_units,
    q.fee_bps,
    q.platform_base_units,
    q.dev_base_units,
    q.dev_wallet,
    q.treasury_wallet,
    case
      when q.status = 'open' and q.expires_at <= clock_timestamp() then 'expired'
      else q.status
    end as status,
    q.created_at,
    q.expires_at
  from azcade_checkout.quotes q
  join azcade_builder.games g on g.id = q.game_id
  where p_quote_id is not null
    and p_buyer_wallet is not null
    and q.id = p_quote_id
    and q.buyer_wallet = p_buyer_wallet
  limit 1;
$$;

create function azcade_checkout.record_receipt(
  p_quote_id uuid,
  p_buyer_wallet text,
  p_tx_signature text,
  p_slot bigint
)
returns azcade_checkout.receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote azcade_checkout.quotes;
  v_existing azcade_checkout.receipts;
  v_receipt azcade_checkout.receipts;
begin
  if p_quote_id is null or p_buyer_wallet is null or p_tx_signature is null or p_slot is null then
    raise exception using errcode = '22004', message = 'Quote, buyer wallet, transaction signature, and slot are required';
  end if;

  select *
    into v_quote
  from azcade_checkout.quotes q
  where q.id = p_quote_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'QUOTE_NOT_FOUND';
  end if;

  if v_quote.buyer_wallet <> p_buyer_wallet then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN';
  end if;

  select *
    into v_existing
  from azcade_checkout.receipts r
  where r.quote_id = p_quote_id;

  if found then
    if v_existing.tx_signature = p_tx_signature then
      return v_existing;
    end if;
    raise exception using errcode = 'P0001', message = 'QUOTE_ALREADY_CONFIRMED';
  end if;

  if exists (
    select 1
    from azcade_checkout.receipts r
    where r.tx_signature = p_tx_signature
  ) then
    raise exception using errcode = 'P0001', message = 'TX_SIGNATURE_ALREADY_USED';
  end if;

  if v_quote.status = 'expired' or (v_quote.status = 'open' and v_quote.expires_at <= clock_timestamp()) then
    raise exception using errcode = 'P0001', message = 'QUOTE_EXPIRED';
  end if;

  if v_quote.status <> 'open' then
    raise exception using errcode = 'P0001', message = 'QUOTE_NOT_OPEN';
  end if;

  insert into azcade_checkout.receipts (
    quote_id,
    game_id,
    buyer_wallet,
    tx_signature,
    currency,
    total_base_units,
    dev_base_units,
    platform_base_units,
    fee_bps,
    slot
  )
  values (
    v_quote.id,
    v_quote.game_id,
    v_quote.buyer_wallet,
    p_tx_signature,
    v_quote.currency,
    v_quote.total_base_units,
    v_quote.dev_base_units,
    v_quote.platform_base_units,
    v_quote.fee_bps,
    p_slot
  )
  returning * into v_receipt;

  update azcade_checkout.quotes
  set status = 'confirmed'
  where id = v_quote.id;

  return v_receipt;
end;
$$;

create function azcade_checkout.get_game_revenue(
  p_owner_id uuid,
  p_game_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_game record;
  v_sales_count bigint;
  v_by_currency jsonb;
  v_receipts jsonb;
begin
  if p_owner_id is null or p_game_id is null then
    raise exception using errcode = '22004', message = 'Owner and game are required';
  end if;

  select
    g.id,
    g.owner_id,
    g.publishing_tier,
    g.fee_bps,
    g.payout_wallet
    into v_game
  from azcade_builder.games g
  where g.id = p_game_id;

  if not found then
    raise exception using errcode = 'P0001', message = 'GAME_NOT_FOUND';
  end if;

  if v_game.owner_id <> p_owner_id then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN';
  end if;

  select count(*)
    into v_sales_count
  from azcade_checkout.receipts r
  where r.game_id = p_game_id;

  select coalesce(
    jsonb_object_agg(
      s.currency,
      jsonb_build_object(
        'salesCount', s.sales_count,
        'totalBaseUnits', s.total_base_units::text,
        'devBaseUnits', s.dev_base_units::text,
        'platformBaseUnits', s.platform_base_units::text
      )
    ),
    '{}'::jsonb
  )
    into v_by_currency
  from (
    select
      r.currency,
      count(*) as sales_count,
      coalesce(sum(r.total_base_units), 0) as total_base_units,
      coalesce(sum(r.dev_base_units), 0) as dev_base_units,
      coalesce(sum(r.platform_base_units), 0) as platform_base_units
    from azcade_checkout.receipts r
    where r.game_id = p_game_id
    group by r.currency
  ) s;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'receiptId', rec.id,
        'quoteId', rec.quote_id,
        'buyerWallet', rec.buyer_wallet,
        'txSignature', rec.tx_signature,
        'currency', rec.currency,
        'totalBaseUnits', rec.total_base_units::text,
        'devBaseUnits', rec.dev_base_units::text,
        'platformBaseUnits', rec.platform_base_units::text,
        'feeBps', rec.fee_bps,
        'slot', rec.slot,
        'confirmedAt', to_char(rec.confirmed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      )
      order by rec.confirmed_at desc, rec.id desc
    ),
    '[]'::jsonb
  )
    into v_receipts
  from (
    select
      r.id,
      r.quote_id,
      r.buyer_wallet,
      r.tx_signature,
      r.currency,
      r.total_base_units,
      r.dev_base_units,
      r.platform_base_units,
      r.fee_bps,
      r.slot,
      r.confirmed_at
    from azcade_checkout.receipts r
    where r.game_id = p_game_id
    order by r.confirmed_at desc, r.id desc
    limit 50
  ) rec;

  return jsonb_build_object(
    'gameId', v_game.id,
    'publishingTier', v_game.publishing_tier,
    'feeBps', v_game.fee_bps,
    'payoutWallet', v_game.payout_wallet,
    'totals', jsonb_build_object(
      'salesCount', v_sales_count,
      'byCurrency', v_by_currency
    ),
    'receipts', v_receipts
  );
end;
$$;

alter table azcade_checkout.quotes enable row level security;
alter table azcade_checkout.receipts enable row level security;

revoke all on azcade_checkout.quotes, azcade_checkout.receipts
  from public, anon, authenticated, service_role;

revoke all on function
  azcade_checkout.guard_receipt_immutable(),
  azcade_checkout.resolve_game_id(text),
  azcade_checkout.set_game_pricing(uuid, uuid, text, text, text, bigint),
  azcade_checkout.create_quote(uuid, text, text, text, integer),
  azcade_checkout.get_quote(uuid, text),
  azcade_checkout.record_receipt(uuid, text, text, bigint),
  azcade_checkout.get_game_revenue(uuid, uuid)
  from public, anon, authenticated, service_role;

grant execute on function
  azcade_checkout.resolve_game_id(text),
  azcade_checkout.set_game_pricing(uuid, uuid, text, text, text, bigint),
  azcade_checkout.create_quote(uuid, text, text, text, integer),
  azcade_checkout.get_quote(uuid, text),
  azcade_checkout.record_receipt(uuid, text, text, bigint),
  azcade_checkout.get_game_revenue(uuid, uuid)
  to service_role;

commit;
