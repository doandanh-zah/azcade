\set ON_ERROR_STOP on
-- Synthetic HMAC keys only. This file targets a disposable test database.
begin;
set local role service_role;
do $$ declare decision record; i integer; n integer; begin
  for i in 1..10 loop
    select * into decision from azcade_builder.consume_auth_limit(repeat('a',64));
    if not decision.allowed or decision.retry_after <> 0 then
      raise exception 'request % was not admitted', i;
    end if;
  end loop;
  for i in 1..20 loop
    select * into decision from azcade_builder.consume_auth_limit(repeat('a',64));
    if decision.allowed or decision.retry_after not between 1 and 60 then
      raise exception 'over-limit request admitted or invalid retry';
    end if;
  end loop;
  select count(*) into n from azcade_builder.auth_limits where client_key=repeat('a',64);
  if n <> 1 or (select request_count from azcade_builder.auth_limits
    where client_key=repeat('a',64)) <> 11 then raise exception 'unbounded key'; end if;
  select * into decision from azcade_builder.consume_auth_limit(repeat('b',64));
  if not decision.allowed then raise exception 'different client blocked'; end if;
  update azcade_builder.auth_limits set window_start=date_trunc('minute',clock_timestamp())-interval '1 minute'
    where client_key=repeat('a',64);
  select * into decision from azcade_builder.consume_auth_limit(repeat('a',64));
  if not decision.allowed then raise exception 'expired window blocked'; end if;
  update azcade_builder.auth_limits set window_start=date_trunc('minute',clock_timestamp())+interval '2 minutes'
    where client_key=repeat('a',64);
  select * into decision from azcade_builder.consume_auth_limit(repeat('a',64));
  if decision.allowed or decision.retry_after < 60 then raise exception 'clock regression reopened'; end if;
end $$;
do $$ declare key text; begin
  foreach key in array array[null, '', repeat('A',64), repeat('a',63), repeat('g',64)] loop
    begin
      perform azcade_builder.consume_auth_limit(key);
      raise exception 'invalid key admitted';
    exception when invalid_parameter_value then null;
    end;
  end loop;
end $$;
reset role;
do $$ begin
  if not (select relrowsecurity from pg_class where oid='azcade_builder.auth_limits'::regclass) then
    raise exception 'RLS missing';
  end if;
  if (select prosecdef from pg_proc where oid='azcade_builder.consume_auth_limit(text)'::regprocedure) then
    raise exception 'definer function';
  end if;
  if has_function_privilege('anon','azcade_builder.consume_auth_limit(text)','execute')
    or has_function_privilege('authenticated','azcade_builder.consume_auth_limit(text)','execute') then
    raise exception 'browser execute granted';
  end if;
end $$;
set local role anon;
do $$ begin
  begin perform azcade_builder.consume_auth_limit(repeat('c',64)); raise exception 'anon admitted';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
do $$ begin
  begin perform * from azcade_builder.auth_limits; raise exception 'browser read admitted';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
