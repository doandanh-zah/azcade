begin;
-- Immutable command doubles as issuance claim. Missing capability means unknown,
-- never permission to mint another capability. No background lease retries.
create table azcade_builder.artifact_grant_commands (
 owner_id uuid not null references azcade_builder.identities(id),
 route text not null,
 idempotency_key text not null check(idempotency_key ~ '^[A-Za-z0-9._~-]{1,128}$'),
 body_hash text not null check(body_hash ~ '^[0-9a-f]{64}$'),
 upload_id uuid not null unique references azcade_builder.artifact_uploads(id),
 resource_etag text not null,
 primary key(owner_id,route,idempotency_key)
);
create trigger guard_grant_commands before update or delete on azcade_builder.artifact_grant_commands
 for each row execute function azcade_builder.guard_game_record();
alter table azcade_builder.artifact_grant_commands enable row level security;
revoke all on azcade_builder.artifact_grant_commands from public,anon,authenticated,service_role;
grant select,insert on azcade_builder.artifact_grant_commands to service_role;
-- Replace append-only upload guard with one narrowly permitted issuance seal.
-- No mutable quota/identity/copy field is exposed by this transition.
create function azcade_builder.guard_grant_seal() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if tg_op <> 'UPDATE' then raise exception 'Immutable upload'; end if;
 if old.capability_ciphertext is not null or new.capability_ciphertext is null
   or octet_length(new.capability_ciphertext) not between 16 and 16384
   or octet_length(new.capability_nonce) <> 12 or new.capability_key_version <> 1
   or new.expires_at <= clock_timestamp()
   or new.expires_at > clock_timestamp()+interval '2 hours 1 minute'
   or (to_jsonb(new)-array['capability_ciphertext','capability_nonce','capability_key_version','expires_at'])
     is distinct from (to_jsonb(old)-array['capability_ciphertext','capability_nonce','capability_key_version','expires_at'])
 then raise exception 'Immutable upload'; end if;
 return new;
end $$;
drop trigger guard_artifact_uploads on azcade_builder.artifact_uploads;
create trigger guard_artifact_uploads before update or delete on azcade_builder.artifact_uploads
 for each row execute function azcade_builder.guard_grant_seal();
grant update(capability_ciphertext,capability_nonce,capability_key_version,expires_at)
 on azcade_builder.artifact_uploads to service_role;
revoke all on function azcade_builder.guard_grant_seal() from public,anon,authenticated;
grant execute on function azcade_builder.guard_grant_seal() to service_role;
commit;
