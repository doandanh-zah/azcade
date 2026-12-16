begin;
create or replace function azcade_builder.guard_storage_probe() returns trigger language plpgsql
security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Immutable probe'; end if;
 if (to_jsonb(new)-array['worker_id','credential_hash','claimed_at','charge','evidence','recorded_at'])
  is distinct from (to_jsonb(old)-array['worker_id','credential_hash','claimed_at','charge','evidence','recorded_at'])
 then raise exception 'Immutable probe identity'; end if;
 if old.claimed_at is not null and
  (new.worker_id,new.credential_hash,new.claimed_at,new.charge) is distinct from
  (old.worker_id,old.credential_hash,old.claimed_at,old.charge)
 then raise exception 'Immutable probe claim'; end if;
 if old.evidence is not null or (old.claimed_at is null and new.evidence is not null)
 then raise exception 'Immutable probe evidence'; end if;
 if new.evidence is not null and (
  jsonb_typeof(new.evidence)<>'object' or pg_column_size(new.evidence)>2048
  or not new.evidence ?& array['outcome','observedCap','statusB','bytesB','statusOver','bytesOver']
  or new.evidence-array['outcome','observedCap','statusB','bytesB','statusOver','bytesOver','effectiveStatusOver','errorCodeOver']<>'{}'::jsonb
  or ((new.evidence ? 'effectiveStatusOver') <> (new.evidence ? 'errorCodeOver'))
  or (new.evidence ? 'errorCodeOver' and new.evidence->'errorCodeOver'<>'null'::jsonb and new.evidence->>'errorCodeOver' not in ('EntityTooLarge','NoSuchKey'))
  or coalesce(new.evidence->>'outcome','') not in ('verified','failed','unknown'))
 then raise exception 'Invalid probe evidence'; end if;
 if new.evidence is not null then
  if exists(select 1 from jsonb_each(new.evidence) v where v.key not in ('outcome','errorCodeOver')
   and v.value<>'null'::jsonb and (jsonb_typeof(v.value)<>'number' or v.value::text !~ '^[0-9]+$'
    or (v.value::text)::numeric>536870912)) then raise exception 'Invalid probe measurement'; end if;
  if new.evidence->>'outcome'='verified' and (
   (new.evidence->>'observedCap')::bigint is distinct from new.cap_bytes
   or (new.evidence->>'statusB')::integer not between 200 and 299
   or (new.evidence->>'bytesB')::bigint is distinct from new.cap_bytes
   or case when new.evidence ? 'effectiveStatusOver' then
     (new.evidence->>'statusOver') is null or (new.evidence->>'statusOver')::integer not in (400,413)
     or (new.evidence->>'effectiveStatusOver')::integer is distinct from 413
     or new.evidence->>'errorCodeOver' is distinct from 'EntityTooLarge'
     else (new.evidence->>'statusOver')::integer is distinct from 413 end
   or (new.evidence->>'bytesOver')::bigint is distinct from 0
   or new.evidence->>'statusB' is null)
  then raise exception 'Unverified probe'; end if;
 end if;
 return new;
end; $$;
commit;
