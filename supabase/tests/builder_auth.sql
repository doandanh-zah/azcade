\set ON_ERROR_STOP on
-- Disposable database only. All fixtures are synthetic, with no associated keypair.
begin;
set local role service_role;
insert into azcade_builder.identities(id,wallet) values
 ('00000000-0000-4000-8000-000000000001', repeat('1',32));
do $$ begin
 if exists(select 1 from azcade_builder.capabilities) then raise exception 'default capability'; end if;
 begin
  insert into azcade_builder.identities(wallet) values(repeat('1',32));
  raise exception 'duplicate identity allowed';
 exception when unique_violation then null; end;
 begin
  insert into azcade_builder.sessions values(gen_random_uuid(),'00000000-0000-4000-8000-000000000001',repeat('a',64),'https://builder.example.invalid','azcade-builder',now(),now()+interval '2 hours',null);
  raise exception 'invalid lifetime allowed';
 exception when check_violation then null; end;
end $$;
insert into azcade_builder.challenges values
 ('syntheticNonce0001',repeat('1',32),'builder.example.invalid','https://builder.example.invalid','synthetic issued message',now(),now()+interval '5 minutes'),
 ('syntheticNonce0002',repeat('1',32),'builder.example.invalid','https://builder.example.invalid','expired',now()-interval '10 minutes',now()-interval '5 minutes');
do $$ declare c azcade_builder.challenges; n int; begin
 select * into c from azcade_builder.challenges where nonce='syntheticNonce0001';
 select count(*) into n from azcade_builder.consume_challenge(c.nonce,c.wallet,c.domain,c.uri,'wrong',c.issued_at,c.expires_at);
 if n<>0 or not exists(select 1 from azcade_builder.challenges where nonce=c.nonce) then raise exception 'wrong context consumed'; end if;
 select count(*) into n from azcade_builder.consume_challenge(c.nonce,repeat('2',32),c.domain,c.uri,c.message,c.issued_at,c.expires_at);
 if n<>0 then raise exception 'wrong wallet consumed'; end if;
 select count(*) into n from azcade_builder.consume_challenge(c.nonce,c.wallet,c.domain,c.uri,c.message,c.issued_at,c.expires_at);
 if n<>1 then raise exception 'valid consume failed'; end if;
 select count(*) into n from azcade_builder.consume_challenge(c.nonce,c.wallet,c.domain,c.uri,c.message,c.issued_at,c.expires_at);
 if n<>0 then raise exception 'replay consumed'; end if;
 select * into c from azcade_builder.challenges where nonce='syntheticNonce0002';
 select count(*) into n from azcade_builder.consume_challenge(c.nonce,c.wallet,c.domain,c.uri,c.message,c.issued_at,c.expires_at);
 if n<>0 then raise exception 'expired consumed'; end if;
end $$;
insert into azcade_builder.sessions values
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',repeat('a',64),'https://builder.example.invalid','azcade-builder',now(),now()+interval '1 hour',null),
 ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',repeat('b',64),'https://builder.example.invalid','azcade-builder',now()-interval '2 hours',now()-interval '1 hour',null);
do $$ begin
 if (select count(*) from azcade_builder.active_session(repeat('a',64),'https://builder.example.invalid','azcade-builder'))<>1 then raise exception 'active denied'; end if;
 if exists(select from azcade_builder.active_session(repeat('a',64),'https://other.example.invalid','azcade-builder')) then raise exception 'wrong issuer accepted'; end if;
 if exists(select from azcade_builder.active_session(repeat('a',64),'https://builder.example.invalid','azcade-admin')) then raise exception 'wrong audience accepted'; end if;
 if exists(select from azcade_builder.active_session(repeat('b',64),'https://builder.example.invalid','azcade-builder')) then raise exception 'expired accepted'; end if;
end $$;
update azcade_builder.sessions set revoked_at=now() where token_hash=repeat('a',64);
do $$ begin
 if exists(select from azcade_builder.active_session(repeat('a',64),'https://builder.example.invalid','azcade-builder')) then raise exception 'revoked accepted'; end if;
end $$;
reset role;
do $$ declare r text; t text; begin
 foreach r in array array['anon','authenticated'] loop
  if has_schema_privilege(r,'azcade_builder','USAGE') then raise exception 'browser schema exposed'; end if;
  foreach t in array array['identities','capabilities','challenges','sessions'] loop
   if has_table_privilege(r,'azcade_builder.'||t,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'browser table exposed'; end if;
  end loop;
  if has_function_privilege(r,'azcade_builder.active_session(text,text,text)','EXECUTE') then raise exception 'browser function exposed'; end if;
 end loop;
 if exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='azcade_builder' and c.relkind='r' and not c.relrowsecurity) then raise exception 'missing RLS'; end if;
 if exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='azcade_builder' and p.prosecdef and p.oid <> all(array_remove(array[
  to_regprocedure('azcade_builder.lease_artifact(uuid,text)')::oid,
  to_regprocedure('azcade_builder.report_artifact(uuid,text,uuid,bigint,jsonb)')::oid,
  to_regprocedure('azcade_builder.resolve_privy_identity(text)')::oid],null))) then raise exception 'unexpected definer'; end if;
end $$;
set local role anon;
do $$ begin
 begin perform * from azcade_builder.identities; raise exception 'anon read succeeded'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
do $$ begin
 begin insert into azcade_builder.capabilities values('00000000-0000-4000-8000-000000000001','publish'); raise exception 'self grant succeeded'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
\echo 'builder auth assertions passed'
