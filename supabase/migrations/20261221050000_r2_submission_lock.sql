begin;
-- Called after the verified actor and owned game/revision are locked by submit.
create function azcade_builder.lock_revision_r2_artifact(p_owner_id uuid,p_game_id uuid,p_revision_id uuid)
returns table(id uuid)
language sql volatile security definer set search_path='' as $$
 select a.id from azcade_builder.games g
 join azcade_builder.revisions r on r.game_id=g.id and r.id=g.draft_revision_id
 join azcade_builder.r2_artifacts a on a.id=r.r2_artifact_id
   and a.owner_id=g.owner_id and a.game_id=g.id and a.revision_id=r.id
 where g.id=p_game_id and g.owner_id=p_owner_id and r.id=p_revision_id
   and r.submitted_at is null and r.review_state='draft'
   and a.status='uploaded' and a.confirmed_at is not null
 for update of g,r,a;
$$;
revoke all on function azcade_builder.lock_revision_r2_artifact(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function azcade_builder.lock_revision_r2_artifact(uuid,uuid,uuid) to service_role;
commit;
