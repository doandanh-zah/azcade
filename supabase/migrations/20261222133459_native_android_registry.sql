begin;
create table azcade_sdk.android_registration_epochs (
 game_id uuid primary key references azcade_builder.games(id),
 generation bigint not null check(generation between 1 and 9007199254740991)
);
create table azcade_sdk.android_registrations (
 game_id uuid primary key references azcade_builder.games(id),
 generation bigint not null,
 status text not null check(status in ('active','revoked')),
 revision_id uuid not null references azcade_builder.revisions(id),
 apk_sha256 text not null check(apk_sha256 ~ '^[0-9a-f]{64}$'),
 package_name text not null check(package_name ~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$'),
 certificate_sha256 text not null check(certificate_sha256 ~ '^[0-9a-f]{64}$'),
 display_name text not null check(length(display_name) between 1 and 200),
 evidence_ref text not null check(length(evidence_ref) between 1 and 500),
 verified_at timestamptz not null default clock_timestamp()
);
create table azcade_sdk.android_registration_audit (
 id bigint generated always as identity primary key,
 game_id uuid not null, generation bigint not null,
 operation text not null, evidence_ref text not null,
 occurred_at timestamptz not null default clock_timestamp()
);
alter table azcade_sdk.android_registration_epochs enable row level security;
alter table azcade_sdk.android_registrations enable row level security;
alter table azcade_sdk.android_registration_audit enable row level security;
revoke all on azcade_sdk.android_registration_epochs,azcade_sdk.android_registrations,azcade_sdk.android_registration_audit from public,anon,authenticated,service_role;
alter table azcade_sdk.handoffs add column registration_version bigint;
alter table azcade_sdk.rounds add column registration_version bigint;

create function azcade_sdk.invalidate_android_registration(p_game_id uuid,p_reason text)
returns bigint language plpgsql security definer set search_path='' as $$
declare v_generation bigint;
begin
 perform 1 from azcade_builder.games where id=p_game_id for update;
 if not found then raise exception 'GAME_NOT_FOUND'; end if;
 insert into azcade_sdk.android_registration_epochs values(p_game_id,1)
 on conflict(game_id) do update set generation=azcade_sdk.android_registration_epochs.generation+1
 returning generation into v_generation;
 update azcade_sdk.android_registrations set status='revoked' where game_id=p_game_id;
 insert into azcade_sdk.android_registration_audit(game_id,generation,operation,evidence_ref)
 values(p_game_id,v_generation,'invalidate',p_reason);
 return v_generation;
end $$;
create function azcade_sdk.android_publication_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.published_revision_id is distinct from new.published_revision_id then
  perform azcade_sdk.invalidate_android_registration(new.id,'publication changed');
 end if;
 return new;
end $$;
create trigger android_publication_changed after update of published_revision_id on azcade_builder.games
for each row execute function azcade_sdk.android_publication_changed();

create function azcade_sdk.read_android_registration(p_game_id uuid,p_expected_version bigint default null)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare g azcade_builder.games; r azcade_builder.revisions; a azcade_builder.r2_artifacts;
 reg azcade_sdk.android_registrations; epoch bigint;
begin
 select * into g from azcade_builder.games where id=p_game_id for update;
 if found and g.published_revision_id is not null then
  select * into r from azcade_builder.revisions where id=g.published_revision_id for share;
  select * into a from azcade_builder.r2_artifacts where id=r.r2_artifact_id for share;
  select generation into epoch from azcade_sdk.android_registration_epochs where game_id=g.id;
  select * into reg from azcade_sdk.android_registrations where game_id=g.id for share;
  if reg.status='active' and reg.generation=epoch and reg.revision_id=r.id
   and reg.apk_sha256=a.sha256 and a.status='uploaded'
   and (p_expected_version is null or reg.generation=p_expected_version) then
   return jsonb_build_object('gameId',g.id,'registrationVersion',reg.generation,'status','active',
    'displayName',reg.display_name,'androidPackageName',reg.package_name,
    'androidSigningCertificateSha256',reg.certificate_sha256,
    'callerActivityClass','com.azcade.sdk.LoginBridgeActivity','callbackTransport','activity-result-v1',
    'callbackDataUri','azcade-game://'||g.slug||'/login-result','publishedRevisionId',r.id,
    'evidenceRevisionId',r.id,'evidenceApkSha256',reg.apk_sha256,'verifiedAt',reg.verified_at);
  end if;
 end if;
 if p_expected_version is not null then raise exception 'LOGIN_REGISTRATION_CHANGED'; end if;
 return null;
end $$;

create function azcade_sdk.provision_android_registration(p_game_id uuid,p_revision_id uuid,p_apk_sha256 text,
 p_package_name text,p_certificate_sha256 text,p_display_name text,p_evidence_ref text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g azcade_builder.games; r azcade_builder.revisions; a azcade_builder.r2_artifacts; n bigint;
begin
 select * into strict g from azcade_builder.games where id=p_game_id for update;
 select * into strict r from azcade_builder.revisions where id=g.published_revision_id for share;
 select * into strict a from azcade_builder.r2_artifacts where id=r.r2_artifact_id for share;
 if p_revision_id is null or p_apk_sha256 is null or r.id<>p_revision_id or a.sha256<>p_apk_sha256 or a.status<>'uploaded' then
  raise exception 'LOGIN_REGISTRATION_CHANGED';
 end if;
 n:=azcade_sdk.invalidate_android_registration(p_game_id,p_evidence_ref);
 insert into azcade_sdk.android_registrations values(p_game_id,n,'active',r.id,a.sha256,
  p_package_name,p_certificate_sha256,p_display_name,p_evidence_ref,clock_timestamp())
 on conflict(game_id) do update set generation=excluded.generation,status='active',
 revision_id=excluded.revision_id,apk_sha256=excluded.apk_sha256,package_name=excluded.package_name,
 certificate_sha256=excluded.certificate_sha256,display_name=excluded.display_name,
 evidence_ref=excluded.evidence_ref,verified_at=excluded.verified_at;
 insert into azcade_sdk.android_registration_audit(game_id,generation,operation,evidence_ref)
 values(p_game_id,n,'provision',p_evidence_ref);
 return azcade_sdk.read_android_registration(p_game_id,n);
end $$;

create function azcade_sdk.create_native_handoff(p_code text,p_game_id uuid,p_wallet text,p_sgt_mint text,
 p_payload jsonb,p_registration_version bigint,p_ttl_seconds integer default 120)
returns jsonb language plpgsql security definer set search_path='' as $$
declare h azcade_sdk.handoffs;
begin
 if p_registration_version is null then raise exception 'LOGIN_REGISTRATION_CHANGED'; end if;
 perform azcade_sdk.read_android_registration(p_game_id,p_registration_version);
 h:=azcade_sdk.create_handoff(p_code,'auth',p_game_id,p_wallet,p_sgt_mint,p_payload,p_ttl_seconds);
 update azcade_sdk.handoffs set registration_version=p_registration_version where code=h.code returning * into h;
 return to_jsonb(h);
end $$;
alter function azcade_sdk.exchange_handoff(text,uuid) rename to exchange_handoff_legacy_impl;
revoke all on function azcade_sdk.exchange_handoff_legacy_impl(text,uuid) from public,anon,authenticated,service_role;
create function azcade_sdk.exchange_handoff(p_code text,p_game_id uuid) returns setof azcade_sdk.handoffs
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from azcade_sdk.handoffs where code=p_code and registration_version is not null) then
  raise exception 'LOGIN_REGISTRATION_CHANGED';
 end if;
 return query select * from azcade_sdk.exchange_handoff_legacy_impl(p_code,p_game_id);
end $$;
revoke all on function azcade_sdk.exchange_handoff(text,uuid) from public,anon,authenticated;
grant execute on function azcade_sdk.exchange_handoff(text,uuid) to service_role;
create function azcade_sdk.resolve_sdk_exchange_game(p_identifier text)
returns table(game_id uuid,slug text,metadata jsonb)
language sql stable security definer set search_path='' as $$
 select g.id,g.slug,'{}'::jsonb from azcade_builder.games g
 where g.id::text=p_identifier or g.slug=p_identifier limit 1;
$$;
revoke all on function azcade_sdk.resolve_sdk_exchange_game(text) from public,anon,authenticated;
grant execute on function azcade_sdk.resolve_sdk_exchange_game(text) to service_role;
create function azcade_sdk.exchange_handoff_for_sdk(p_code text,p_game_id uuid,p_native_enabled boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare h azcade_sdk.handoffs;
begin
 -- Read immutable binding before taking locks; consumption always rechecks expiry under lock.
 select * into h from azcade_sdk.handoffs where code=p_code and game_id=p_game_id;
 if not found then return null; end if;
 if h.registration_version is not null then
  if p_native_enabled is distinct from true then raise exception 'SDK_NOT_CONFIGURED'; end if;
  perform azcade_sdk.read_android_registration(p_game_id,h.registration_version);
 elsif not exists(select 1 from azcade_builder.games where id=p_game_id and published_revision_id is not null) then
  raise exception 'FORBIDDEN';
 end if;
 select * into h from azcade_sdk.exchange_handoff_legacy_impl(p_code,p_game_id);
 if not found then return null; end if;
 return to_jsonb(h);
end $$;
create function azcade_sdk.start_native_round(p_game_id uuid,p_wallet text,p_sgt_mint text,p_nonce text,
 p_registration_version bigint,p_max_per_hour integer default 30)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v jsonb;
begin
 if p_registration_version is null then raise exception 'LOGIN_REGISTRATION_CHANGED'; end if;
 perform azcade_sdk.read_android_registration(p_game_id,p_registration_version);
 select to_jsonb(x) into v from azcade_sdk.start_round(p_game_id,p_wallet,p_sgt_mint,p_nonce,p_max_per_hour) x;
 update azcade_sdk.rounds set registration_version=p_registration_version where id=(v->>'round_id')::uuid;
 return v;
end $$;
alter function azcade_sdk.submit_round(uuid,uuid,text,text,text,bigint,integer,jsonb,integer,integer,integer) rename to submit_round_legacy_impl;
revoke all on function azcade_sdk.submit_round_legacy_impl(uuid,uuid,text,text,text,bigint,integer,jsonb,integer,integer,integer) from public,anon,authenticated,service_role;
create function azcade_sdk.submit_round(p_round_id uuid,p_game_id uuid,p_wallet text,p_nonce text,
 p_outcome text,p_score bigint,p_duration_ms integer,p_evidence jsonb,p_min_duration_ms integer,
 p_azc_reward integer,p_daily_cap integer)
returns table(status text,round_id uuid,azc_requested integer,azc_awarded integer,cap_reached boolean,
 balance bigint,earned_today integer,daily_cap integer,seeker_verified boolean)
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from azcade_sdk.rounds r where r.id=p_round_id and r.registration_version is not null) then
  raise exception 'LOGIN_REGISTRATION_CHANGED';
 end if;
 return query select * from azcade_sdk.submit_round_legacy_impl(p_round_id,p_game_id,p_wallet,p_nonce,
 p_outcome,p_score,p_duration_ms,p_evidence,p_min_duration_ms,p_azc_reward,p_daily_cap);
end $$;
revoke all on function azcade_sdk.submit_round(uuid,uuid,text,text,text,bigint,integer,jsonb,integer,integer,integer) from public,anon,authenticated;
grant execute on function azcade_sdk.submit_round(uuid,uuid,text,text,text,bigint,integer,jsonb,integer,integer,integer) to service_role;
create function azcade_sdk.submit_native_round(p_round_id uuid,p_game_id uuid,p_wallet text,p_nonce text,
 p_outcome text,p_score bigint,p_duration_ms integer,p_evidence jsonb,p_min_duration_ms integer,
 p_azc_reward integer,p_daily_cap integer,p_registration_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v jsonb;
begin
 if p_registration_version is null then raise exception 'LOGIN_REGISTRATION_CHANGED'; end if;
 perform azcade_sdk.read_android_registration(p_game_id,p_registration_version);
 if not exists(select 1 from azcade_sdk.rounds where id=p_round_id and registration_version=p_registration_version) then raise exception 'LOGIN_REGISTRATION_CHANGED'; end if;
 select to_jsonb(x) into v from azcade_sdk.submit_round_legacy_impl(p_round_id,p_game_id,p_wallet,p_nonce,
  p_outcome,p_score,p_duration_ms,p_evidence,p_min_duration_ms,p_azc_reward,p_daily_cap) x;
 return v;
end $$;
-- Function owner is the operator. No browser/table access; provision/revoke stay operator-only.
revoke all on function azcade_sdk.invalidate_android_registration(uuid,text),azcade_sdk.android_publication_changed(),
 azcade_sdk.provision_android_registration(uuid,uuid,text,text,text,text,text),
 azcade_sdk.read_android_registration(uuid,bigint),azcade_sdk.create_native_handoff(text,uuid,text,text,jsonb,bigint,integer),
 azcade_sdk.exchange_handoff_for_sdk(text,uuid,boolean),azcade_sdk.start_native_round(uuid,text,text,text,bigint,integer),
 azcade_sdk.submit_native_round(uuid,uuid,text,text,text,bigint,integer,jsonb,integer,integer,integer,bigint)
 from public,anon,authenticated,service_role;
grant execute on function azcade_sdk.read_android_registration(uuid,bigint),
 azcade_sdk.create_native_handoff(text,uuid,text,text,jsonb,bigint,integer),
 azcade_sdk.exchange_handoff_for_sdk(text,uuid,boolean),azcade_sdk.start_native_round(uuid,text,text,text,bigint,integer),
 azcade_sdk.submit_native_round(uuid,uuid,text,text,text,bigint,integer,jsonb,integer,integer,integer,bigint)
 to service_role;
commit;
