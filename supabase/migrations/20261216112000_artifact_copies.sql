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
alter table azcade_builder.artifact_copy_intents enable row level security;
alter table azcade_builder.artifact_copy_observations enable row level security;
revoke all on azcade_builder.artifact_copy_intents,azcade_builder.artifact_copy_observations from public,anon,authenticated,service_role;
grant select,insert on azcade_builder.artifact_copy_intents,azcade_builder.artifact_copy_observations to service_role;
commit;
