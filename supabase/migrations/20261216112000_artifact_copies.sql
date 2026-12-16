begin;
create table azcade_builder.artifact_copy_intents (
 artifact_id uuid primary key references azcade_builder.artifacts(id),
 lease_id uuid not null references azcade_builder.artifact_leases(id),
 created_at timestamptz not null default clock_timestamp()
);
create table azcade_builder.artifact_copy_observations (
 artifact_id uuid primary key references azcade_builder.artifact_copy_intents(artifact_id),
 lease_id uuid not null references azcade_builder.artifact_leases(id),
 byte_length bigint not null check(byte_length between 1 and 52428800),
 observed_at timestamptz not null default clock_timestamp()
);
create trigger guard_copy_intents before update or delete on azcade_builder.artifact_copy_intents
 for each row execute function azcade_builder.guard_game_record();
create trigger guard_copy_observations before update or delete on azcade_builder.artifact_copy_observations
 for each row execute function azcade_builder.guard_game_record();
create function azcade_builder.check_copy_binding() returns trigger language plpgsql
security invoker set search_path='' as $$
declare u azcade_builder.artifact_uploads;
begin
 select upload.* into u from azcade_builder.artifact_leases l
 join azcade_builder.artifacts a on a.id=l.artifact_id
 join azcade_builder.artifact_uploads upload on upload.id=a.upload_id
 where l.id=new.lease_id and a.id=new.artifact_id;
 if not found then raise exception using errcode='23514',message='Copy lease artifact mismatch'; end if;
 if tg_table_name='artifact_copy_intents' and u.copy_charge<u.cap_bytes then
  raise exception using errcode='23514',message='Full copy headroom required'; end if;
 if tg_table_name='artifact_copy_observations' then
  if new.byte_length>u.cap_bytes or new.byte_length<>u.declared_bytes then
   raise exception using errcode='23514',message='Copy size mismatch'; end if;
 end if;
 return new;
end $$;
create trigger check_copy_intent before insert on azcade_builder.artifact_copy_intents
 for each row execute function azcade_builder.check_copy_binding();
create trigger check_copy_observation before insert on azcade_builder.artifact_copy_observations
 for each row execute function azcade_builder.check_copy_binding();
revoke all on function azcade_builder.check_copy_binding() from public,anon,authenticated;
grant execute on function azcade_builder.check_copy_binding() to service_role;
alter table azcade_builder.artifact_copy_intents enable row level security;
alter table azcade_builder.artifact_copy_observations enable row level security;
revoke all on azcade_builder.artifact_copy_intents,azcade_builder.artifact_copy_observations from public,anon,authenticated,service_role;
grant select,insert on azcade_builder.artifact_copy_intents,azcade_builder.artifact_copy_observations to service_role;
commit;
