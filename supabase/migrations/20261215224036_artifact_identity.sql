begin;
-- Verified identity comes from the immutable stored APK, never upload claims.
alter table azcade_builder.artifacts
  add column package_name text check (package_name is null or package_name ~ '[^[:space:]]'),
  add column version_name text check (version_name is null or version_name ~ '[^[:space:]]'),
  add column version_code bigint check (version_code between 1 and 9007199254740991),
  add column signing_certificate_sha256 text
    check (signing_certificate_sha256 ~ '^[0-9a-f]{64}$'),
  add column failure_message text,
  add constraint artifact_complete_passed_identity check (status <> 'passed' or (
    verified_bytes is not null and verified_sha256 is not null
    and package_name is not null and version_name is not null
    and version_code is not null and signing_certificate_sha256 is not null)),
  -- Fixed messages intentionally cannot contain validator output or credentials.
  add constraint artifact_sanitized_failure check (
    (status in ('pending','passed') and failure_code is null and failure_message is null)
    or (status in ('failed','quarantined') and failure_code is not null
      and failure_message is not null and failure_message = case failure_code
        when 'size' then 'APK size validation failed.'
        when 'digest' then 'APK digest validation failed.'
        when 'apk' then 'APK format validation failed.'
        when 'signature' then 'APK signature validation failed.'
        when 'toolchain' then 'APK verification unavailable.' end));

create function azcade_builder.check_artifact_upload_cap() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare reserved_cap bigint;
begin
  select cap_bytes into reserved_cap from azcade_builder.artifact_uploads
    where id = new.upload_id and game_id = new.game_id and revision_id = new.revision_id;
  if not found then
    raise exception using errcode = '23503', message = 'Artifact upload reference mismatch';
  end if;
  if new.verified_bytes > reserved_cap then
    raise exception using errcode = '23514', message = 'Verified bytes exceed reserved upload cap';
  end if;
  return new;
end;
$$;
create constraint trigger artifact_upload_cap after insert or update
  on azcade_builder.artifacts not deferrable initially immediate
  for each row execute function azcade_builder.check_artifact_upload_cap();
-- Triggers do not validate historical rows. Fail closed on incompatible data.
do $$ begin
  if exists (select 1 from azcade_builder.artifacts a
    join azcade_builder.artifact_uploads u
      on (u.id,u.game_id,u.revision_id) = (a.upload_id,a.game_id,a.revision_id)
    where a.verified_bytes > u.cap_bytes) then
    raise exception 'Existing artifact exceeds reserved upload cap';
  end if;
end; $$;
revoke all on function azcade_builder.check_artifact_upload_cap()
  from public,anon,authenticated;
grant execute on function azcade_builder.check_artifact_upload_cap() to service_role;
-- Preserve append-only guards and all table privileges. Completion, revision
-- version advancement and terminal projections need a separately reviewed path.
commit;
