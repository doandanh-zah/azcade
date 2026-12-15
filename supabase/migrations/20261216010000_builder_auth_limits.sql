begin;
-- Keys are server HMACs of trusted client identity, never plaintext IPs.
create table azcade_builder.auth_limits (
  client_key text primary key check (client_key ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  request_count smallint not null check (request_count between 0 and 11),
  check (date_trunc('minute', window_start) = window_start)
);
alter table azcade_builder.auth_limits enable row level security;
revoke all on azcade_builder.auth_limits from public, anon, authenticated;
grant select, insert, update, delete on azcade_builder.auth_limits to service_role;

create function azcade_builder.consume_auth_limit(expected_key text)
returns table(allowed boolean, retry_after integer)
language plpgsql volatile security invoker set search_path = '' as $$
declare
  current_row azcade_builder.auth_limits;
  observed_at timestamptz;
  current_window timestamptz;
begin
  if expected_key is null or expected_key !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'Invalid client key';
  end if;
  -- The upsert locks this one key until the caller transaction completes.
  insert into azcade_builder.auth_limits as limits
    values(expected_key, date_trunc('minute', clock_timestamp()), 0)
  on conflict (client_key) do update set request_count = limits.request_count
  returning * into current_row;
  -- Read time AFTER waiting for the row lock, including a minute rollover.
  observed_at := clock_timestamp();
  current_window := date_trunc('minute', observed_at);
  if current_row.window_start < current_window then
    current_row.window_start := current_window;
    current_row.request_count := 1;
  else
    current_row.request_count := least(current_row.request_count + 1, 11);
  end if;
  update azcade_builder.auth_limits
    set window_start = current_row.window_start,
        request_count = current_row.request_count
    where client_key = expected_key;
  -- A backwards clock never reopens an already consumed window.
  allowed := current_row.window_start <= current_window
    and current_row.request_count <= 10;
  retry_after := case when allowed then 0 else greatest(1,
    ceil(extract(epoch from
      current_row.window_start + interval '1 minute' - observed_at))::integer) end;
  return next;
end;
$$;
revoke all on function azcade_builder.consume_auth_limit(text)
  from public, anon, authenticated;
grant execute on function azcade_builder.consume_auth_limit(text) to service_role;
commit;
