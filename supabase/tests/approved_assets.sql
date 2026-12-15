-- Synthetic fixtures, no actual artwork approvals. Run on a disposable DB only.
begin;
create function pg_temp.expect_error(statement text, expected_state text)
returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate = expected_state then return; end if;
    raise exception 'expected %, got %: %', expected_state, sqlstate, sqlerrm;
  end;
  raise exception 'statement unexpectedly succeeded: %', statement;
end;
$$;
do $$ begin
  if exists (select from azcade_builder.approved_assets) then
    raise exception 'registry must start empty';
  end if;
  if not (select relrowsecurity from pg_class
    where oid = 'azcade_builder.approved_assets'::regclass) then
    raise exception 'RLS disabled';
  end if;
  if exists (select from pg_policy where polrelid = 'azcade_builder.approved_assets'::regclass) then
    raise exception 'unexpected policy';
  end if;
  if exists (select from unnest(array['anon','authenticated']) r
    cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
    where has_table_privilege(r,'azcade_builder.approved_assets',p)) then
    raise exception 'browser privileges leaked';
  end if;
end $$;
set local role service_role;
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-4000-8000-000000000001',repeat('1',32)),
 ('00000000-0000-4000-8000-000000000002',repeat('2',32));
insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at) values
 (null,'icon','https://art.example.invalid/global.png','synthetic:global',now()),
 ('00000000-0000-4000-8000-000000000001','keyArt','https://art.example.invalid/one.png','synthetic:one',now()),
 ('00000000-0000-4000-8000-000000000002','screenshot','https://art.example.invalid/two.png','synthetic:two',now()),
 (null,'icon','https://art.example.invalid/revoked.png','synthetic:revoked',now()),
 (null,'icon','https://art.example.invalid/future.png','synthetic:future',now()+interval '1 day');
update azcade_builder.approved_assets set revoked_at = now() where approval_reference='synthetic:revoked';
-- This is an explicit query obligation, NOT owner isolation by database role.
do $$ begin
  if (select count(*) from azcade_builder.approved_assets) <> 5 then
    raise exception 'service role must see all owners (RLS bypass)';
  end if;
  if (select count(*) from azcade_builder.approved_assets
      where (owner_id is null or owner_id='00000000-0000-4000-8000-000000000001')
        and approved_at <= clock_timestamp() and revoked_at is null) <> 2 then
    raise exception 'owner/global active predicate failed';
  end if;
end $$;
reset role;
-- Invalid URLs are rejected without fetching any resource.
do $$ declare bad_url text; begin
  foreach bad_url in array array[
    'http://art.example.invalid/a.png','https://user:pass@art.example.invalid/a.png',
    'https://art.example.invalid/a.png?token=synthetic','https://art.example.invalid/a.png#fragment',
    'https://art.example.invalid/%3Ftoken','https://art.example.invalid/../a.png',
    'https://art.example.invalid:443/a.png','https://art.example.invalid/a b.png',
    E'https://art.example.invalid/a\n.png','https://art.example.invalid/\a.png',
    'https://-bad.example.invalid/a.png','https://art.example.invalid/'||repeat('a',2048)
  ] loop
    perform pg_temp.expect_error(format(
      'insert into azcade_builder.approved_assets(kind,url,approval_reference,approved_at) values (''icon'',%L,''synthetic:test'',now())',bad_url),'23514');
  end loop;
end $$;
select pg_temp.expect_error($q$insert into azcade_builder.approved_assets(kind,url,approval_reference,approved_at)
 values ('banner','https://art.example.invalid/a.png','synthetic:test',now())$q$,'23514');
select pg_temp.expect_error($q$insert into azcade_builder.approved_assets(kind,url,approval_reference,approved_at)
 values ('icon','https://art.example.invalid/a.png','',now())$q$,'23514');
select pg_temp.expect_error($q$insert into azcade_builder.approved_assets(kind,url,approval_reference,approved_at)
 values ('icon','https://art.example.invalid/a.png','synthetic:test','infinity')$q$,'23514');
select pg_temp.expect_error($q$update azcade_builder.approved_assets set revoked_at=approved_at-interval '1 second'$q$,'23514');
select pg_temp.expect_error($q$insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at)
 values ('00000000-0000-4000-8000-000000000099','icon','https://art.example.invalid/a.png','synthetic:test',now())$q$,'23503');
select pg_temp.expect_error($q$insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at)
 select owner_id,kind,url,approval_reference,approved_at from azcade_builder.approved_assets where approval_reference='synthetic:global'$q$,'23505');
select pg_temp.expect_error($q$insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at)
 select owner_id,kind,url,approval_reference,approved_at from azcade_builder.approved_assets where approval_reference='synthetic:one'$q$,'23505');
-- Same URL can be separately approved for another owner or role.
insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at)
 select '00000000-0000-4000-8000-000000000002',kind,url,'synthetic:other-owner',approved_at
 from azcade_builder.approved_assets where approval_reference='synthetic:one';
insert into azcade_builder.approved_assets(kind,url,approval_reference,approved_at)
 values ('screenshot','https://art.example.invalid/global.png','synthetic:other-role',now());
set local role anon;
select pg_temp.expect_error('select * from azcade_builder.approved_assets','42501');
select pg_temp.expect_error('delete from azcade_builder.approved_assets','42501');
reset role;
set local role authenticated;
select pg_temp.expect_error('select * from azcade_builder.approved_assets','42501');
select pg_temp.expect_error('update azcade_builder.approved_assets set revoked_at=now()','42501');
reset role;
-- Temporarily grant access to prove RLS itself fails closed too. Rolled back.
grant usage on schema azcade_builder to anon, authenticated;
grant select, insert, update, delete on azcade_builder.approved_assets to anon, authenticated;
set local role anon;
do $$ begin
  if exists(select from azcade_builder.approved_assets) then raise exception 'anon RLS leak'; end if;
end $$;
select pg_temp.expect_error($q$insert into azcade_builder.approved_assets(id,kind,url,approval_reference,approved_at)
 values ('00000000-0000-4000-8000-000000000009','icon','https://art.example.invalid/a.png','synthetic:test',now())$q$,'42501');
reset role;
set local role authenticated;
do $$ begin
  if exists(select from azcade_builder.approved_assets) then raise exception 'authenticated RLS leak'; end if;
end $$;
select pg_temp.expect_error($q$insert into azcade_builder.approved_assets(id,kind,url,approval_reference,approved_at)
 values ('00000000-0000-4000-8000-000000000009','icon','https://art.example.invalid/a.png','synthetic:test',now())$q$,'42501');
reset role;
rollback;
