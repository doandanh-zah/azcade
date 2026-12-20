\set ON_ERROR_STOP on
-- Disposable SSD PostgreSQL only. All fixtures are synthetic, with no associated keypair.
begin;

-- Create two synthetic builder identities and games as table owner (superuser in disposable test).
do $$
declare
  v_owner1 uuid;
  v_owner2 uuid;
  v_game_usdc uuid;
  v_game_sol uuid;
  v_game_unpriced uuid;
begin
  insert into azcade_builder.identities (wallet)
  values (repeat('1', 32))
  returning id into v_owner1;

  insert into azcade_builder.identities (wallet)
  values (repeat('2', 32))
  returning id into v_owner2;

  insert into azcade_builder.games (owner_id, slug)
  values (v_owner1, 'checkout-usdc-game')
  returning id into v_game_usdc;

  insert into azcade_builder.games (owner_id, slug)
  values (v_owner1, 'checkout-sol-game')
  returning id into v_game_sol;

  insert into azcade_builder.games (owner_id, slug)
  values (v_owner2, 'checkout-unpriced-game')
  returning id into v_game_unpriced;

  -- Direct constraint test: mismatched publishing_tier and fee_bps must fail.
  begin
    update azcade_builder.games
    set publishing_tier = 'founding_0', fee_bps = 1500
    where id = v_game_usdc;
    raise exception 'mismatched tier and fee_bps allowed';
  exception when check_violation then null;
  end;

  -- Direct constraint test: price_currency without price_base_units must fail.
  begin
    update azcade_builder.games
    set price_currency = 'USDC', price_base_units = null
    where id = v_game_usdc;
    raise exception 'half-set price allowed';
  exception when check_violation then null;
  end;

  perform set_config('azcade.test_owner1', v_owner1::text, true);
  perform set_config('azcade.test_owner2', v_owner2::text, true);
  perform set_config('azcade.test_game_usdc', v_game_usdc::text, true);
  perform set_config('azcade.test_game_sol', v_game_sol::text, true);
  perform set_config('azcade.test_game_unpriced', v_game_unpriced::text, true);
end $$;

set local role service_role;

do $$
declare
  v_owner1 uuid := current_setting('azcade.test_owner1')::uuid;
  v_owner2 uuid := current_setting('azcade.test_owner2')::uuid;
  v_game_usdc uuid := current_setting('azcade.test_game_usdc')::uuid;
  v_game_sol uuid := current_setting('azcade.test_game_sol')::uuid;
  v_game_unpriced uuid := current_setting('azcade.test_game_unpriced')::uuid;
  v_buyer text := repeat('3', 32);
  v_other_buyer text := repeat('4', 32);
  v_dev_wallet text := repeat('5', 32);
  v_treasury text := repeat('6', 32);
  v_usdc_mint text := repeat('7', 32);
  v_sig1 text := repeat('A', 88);
  v_sig2 text := repeat('B', 88);
  v_sig3 text := repeat('C', 88);
  v_pricing record;
  v_q0 record;
  v_q15 record;
  v_q30 record;
  v_qsol record;
  v_loaded record;
  v_r1 azcade_checkout.receipts;
  v_r1_replay azcade_checkout.receipts;
  v_r2 azcade_checkout.receipts;
  v_rev jsonb;
begin
  -- 1. Resolve slug -> game_id.
  if azcade_checkout.resolve_game_id('checkout-usdc-game') <> v_game_usdc then
    raise exception 'resolve_game_id failed';
  end if;
  if azcade_checkout.resolve_game_id('does-not-exist') is not null then
    raise exception 'resolve_game_id returned non-null for unknown slug';
  end if;

  -- 2. Unpriced game rejected by create_quote.
  begin
    perform * from azcade_checkout.create_quote(
      v_game_unpriced, v_buyer, v_treasury, v_usdc_mint, 300
    );
    raise exception 'unpriced game quote allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'GAME_NOT_PRICED' then raise; end if;
  end;

  -- 3. Missing payout_wallet rejected by create_quote.
  perform * from azcade_checkout.set_game_pricing(
    v_owner2, v_game_unpriced, 'standard_15', null, 'USDC', 5000000
  );
  begin
    perform * from azcade_checkout.create_quote(
      v_game_unpriced, v_buyer, v_treasury, v_usdc_mint, 300
    );
    raise exception 'missing payout_wallet quote allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'MISSING_PAYOUT_WALLET' then raise; end if;
  end;

  -- 4. Non-owner cannot set pricing; invalid tier rejected.
  begin
    perform * from azcade_checkout.set_game_pricing(
      v_owner2, v_game_usdc, 'founding_0', v_dev_wallet, 'USDC', 10000000
    );
    raise exception 'non-owner set_game_pricing allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  begin
    perform * from azcade_checkout.set_game_pricing(
      v_owner1, v_game_usdc, 'vip_5', v_dev_wallet, 'USDC', 10000000
    );
    raise exception 'invalid tier allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'INVALID_PUBLISHING_TIER' then raise; end if;
  end;

  -- 5. Tier 1: founding_0 (0 bps -> 100% dev, 0 platform).
  select * into v_pricing from azcade_checkout.set_game_pricing(
    v_owner1, v_game_usdc, 'founding_0', v_dev_wallet, 'USDC', 9999999
  );
  if v_pricing.fee_bps <> 0 or v_pricing.publishing_tier <> 'founding_0' then
    raise exception 'founding_0 pricing failed';
  end if;

  select * into v_q0 from azcade_checkout.create_quote(
    v_game_usdc, v_buyer, v_treasury, v_usdc_mint, 300
  );
  if v_q0.fee_bps <> 0
     or v_q0.platform_base_units <> 0
     or v_q0.dev_base_units <> 9999999
     or v_q0.decimals <> 6
     or v_q0.mint <> v_usdc_mint then
    raise exception 'founding_0 quote split mismatch';
  end if;

  -- 6. Tier 2: standard_15 (1500 bps -> floor(9999999 * 1500 / 10000) = 1499999, dev = 8500000).
  select * into v_pricing from azcade_checkout.set_game_pricing(
    v_owner1, v_game_usdc, 'standard_15', v_dev_wallet, 'USDC', 9999999
  );
  if v_pricing.fee_bps <> 1500 then
    raise exception 'standard_15 pricing failed';
  end if;

  select * into v_q15 from azcade_checkout.create_quote(
    v_game_usdc, v_buyer, v_treasury, v_usdc_mint, 300
  );
  if v_q15.fee_bps <> 1500
     or v_q15.platform_base_units <> 1499999
     or v_q15.dev_base_units <> 8500000
     or v_q15.dev_base_units + v_q15.platform_base_units <> v_q15.total_base_units then
    raise exception 'standard_15 exact integer split mismatch';
  end if;

  -- 7. Tier 3: full_service_30 (3000 bps -> floor(10000001 * 3000 / 10000) = 3000000, dev = 7000001).
  select * into v_pricing from azcade_checkout.set_game_pricing(
    v_owner1, v_game_usdc, 'full_service_30', v_dev_wallet, 'USDC', 10000001
  );
  if v_pricing.fee_bps <> 3000 then
    raise exception 'full_service_30 pricing failed';
  end if;

  select * into v_q30 from azcade_checkout.create_quote(
    v_game_usdc, v_buyer, v_treasury, v_usdc_mint, 300
  );
  if v_q30.fee_bps <> 3000
     or v_q30.platform_base_units <> 3000000
     or v_q30.dev_base_units <> 7000001 then
    raise exception 'full_service_30 exact integer split mismatch';
  end if;

  -- 8. SOL pricing quote: decimals = 9, mint is null.
  perform * from azcade_checkout.set_game_pricing(
    v_owner1, v_game_sol, 'standard_15', v_dev_wallet, 'SOL', 1000000000
  );
  select * into v_qsol from azcade_checkout.create_quote(
    v_game_sol, v_buyer, v_treasury, null, 300
  );
  if v_qsol.currency <> 'SOL'
     or v_qsol.mint is not null
     or v_qsol.decimals <> 9
     or v_qsol.platform_base_units <> 150000000
     or v_qsol.dev_base_units <> 850000000 then
    raise exception 'SOL quote mismatch';
  end if;

  -- 9. get_quote enforces buyer_wallet ownership.
  select * into v_loaded from azcade_checkout.get_quote(v_q15.id, v_buyer);
  if not found or v_loaded.id <> v_q15.id or v_loaded.status <> 'open' then
    raise exception 'get_quote failed for buyer';
  end if;
  if exists (select 1 from azcade_checkout.get_quote(v_q15.id, v_other_buyer)) then
    raise exception 'get_quote leaked quote to another buyer';
  end if;

  -- 10. record_receipt: atomic insert + status confirmed + idempotent replay.
  v_r1 := azcade_checkout.record_receipt(v_q15.id, v_buyer, v_sig1, 123456789);
  if v_r1.quote_id <> v_q15.id or v_r1.tx_signature <> v_sig1 or v_r1.slot <> 123456789 then
    raise exception 'record_receipt returned unexpected row';
  end if;

  select * into v_loaded from azcade_checkout.get_quote(v_q15.id, v_buyer);
  if v_loaded.status <> 'confirmed' then
    raise exception 'quote status was not updated to confirmed';
  end if;

  -- Idempotent replay on same quote + same tx_signature returns exact same receipt.
  v_r1_replay := azcade_checkout.record_receipt(v_q15.id, v_buyer, v_sig1, 123456789);
  if v_r1_replay.id <> v_r1.id then
    raise exception 'idempotent receipt replay failed';
  end if;

  -- Different signature on already-confirmed quote is rejected.
  begin
    perform azcade_checkout.record_receipt(v_q15.id, v_buyer, v_sig2, 123456790);
    raise exception 'second signature on confirmed quote allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'QUOTE_ALREADY_CONFIRMED' then raise; end if;
  end;

  -- Duplicate tx_signature across different quotes is rejected.
  begin
    perform azcade_checkout.record_receipt(v_q30.id, v_buyer, v_sig1, 123456791);
    raise exception 'duplicate tx_signature across quotes allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'TX_SIGNATURE_ALREADY_USED' then raise; end if;
  end;

  -- Record a second receipt on v_q30 for revenue aggregation test.
  v_r2 := azcade_checkout.record_receipt(v_q30.id, v_buyer, v_sig3, 123456799);
  if v_r2.quote_id <> v_q30.id then
    raise exception 'second receipt insert failed';
  end if;

  -- 11. Revenue summary for owner; non-owner rejected.
  v_rev := azcade_checkout.get_game_revenue(v_owner1, v_game_usdc);
  if (v_rev->'totals'->>'salesCount')::int <> 2
     or (v_rev->'totals'->'byCurrency'->'USDC'->>'totalBaseUnits') <> '20000000'
     or (v_rev->'totals'->'byCurrency'->'USDC'->>'devBaseUnits') <> '15500001'
     or (v_rev->'totals'->'byCurrency'->'USDC'->>'platformBaseUnits') <> '4499999'
     or jsonb_array_length(v_rev->'receipts') <> 2 then
    raise exception 'revenue summary mismatch: %', v_rev;
  end if;

  begin
    perform azcade_checkout.get_game_revenue(v_owner2, v_game_usdc);
    raise exception 'non-owner get_game_revenue allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- 12. Direct table access from service_role is denied.
  begin
    perform * from azcade_checkout.quotes;
    raise exception 'service_role direct quotes read allowed';
  exception when insufficient_privilege then null;
  end;

  begin
    perform * from azcade_checkout.receipts;
    raise exception 'service_role direct receipts read allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

-- 13. Receipt immutability trigger (even as table owner, UPDATE and DELETE fail).
do $$
begin
  begin
    update azcade_checkout.receipts set slot = slot + 1;
    raise exception 'receipt update allowed';
  exception when check_violation then null;
  end;

  begin
    delete from azcade_checkout.receipts;
    raise exception 'receipt delete allowed';
  exception when check_violation then null;
  end;
end $$;

-- 14. RLS and role isolation checks.
do $$
declare
  r text;
begin
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'azcade_checkout' and c.relname = 'quotes' and c.relrowsecurity
  ) then
    raise exception 'RLS not enabled on azcade_checkout.quotes';
  end if;

  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'azcade_checkout' and c.relname = 'receipts' and c.relrowsecurity
  ) then
    raise exception 'RLS not enabled on azcade_checkout.receipts';
  end if;

  foreach r in array array['anon', 'authenticated'] loop
    if has_schema_privilege(r, 'azcade_checkout', 'USAGE') then
      raise exception 'azcade_checkout schema exposed to %', r;
    end if;
    if has_function_privilege(r, 'azcade_checkout.create_quote(uuid,text,text,text,integer)', 'EXECUTE') then
      raise exception 'create_quote exposed to %', r;
    end if;
    if has_function_privilege(r, 'azcade_checkout.record_receipt(uuid,text,text,bigint)', 'EXECUTE') then
      raise exception 'record_receipt exposed to %', r;
    end if;
    if has_function_privilege(r, 'azcade_checkout.get_game_revenue(uuid,uuid)', 'EXECUTE') then
      raise exception 'get_game_revenue exposed to %', r;
    end if;
  end loop;
end $$;

rollback;
