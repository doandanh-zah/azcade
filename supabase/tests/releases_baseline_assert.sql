\set ON_ERROR_STOP on
do $$
declare live jsonb:=azcade_releases.get_game_release('release513-1'); removed jsonb:=azcade_releases.get_game_release('release513-2'); versions jsonb;
begin
 if live->>'state'<>'live' or live->'release'->'publishedAt'<>'null'::jsonb
  or live->'release'->'byteLength'<>'null'::jsonb or live->'release'->'signingCertificateSha256'<>'null'::jsonb then raise exception 'baseline invented date/observed bytes/certificate'; end if;
 if removed->>'state'<>'withdrawn' or removed->'release'<>'null'::jsonb then raise exception 'known public withdrawal lost'; end if;
 if azcade_releases.get_game_release('release513-3') is not null or azcade_releases.get_game_release('release513-4') is not null
  or azcade_releases.get_game_release('release513-5') is not null then raise exception 'private revision exposed as release/tombstone'; end if;
 versions:=azcade_releases.get_release_versions('release513-2');
 if jsonb_array_length(versions->'items')<>1 or versions->'items'->0->'publishedAt'='null'::jsonb then raise exception 'exact atomic publish audit not retained'; end if;
 versions:=azcade_releases.get_release_versions('release513-1');
 if jsonb_array_length(versions->'items')<>2 or versions->'items'->0->>'isCurrent'<>'false' or versions->'items'->1->>'isCurrent'<>'true' or versions->'items'->1->'publishedAt'<>'null'::jsonb then raise exception 'NULLS LAST/current semantics failed'; end if;
 if (select count(*) from azcade_releases.journal)<>4 then raise exception 'unexpected historical exposure'; end if;
end $$;
