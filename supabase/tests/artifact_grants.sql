begin;
do $$ begin
 if not (select relrowsecurity from pg_class where oid='azcade_builder.artifact_grant_commands'::regclass)
 then raise exception 'Missing RLS'; end if;
 if has_table_privilege('anon','azcade_builder.artifact_grant_commands','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','azcade_builder.artifact_grant_commands','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('service_role','azcade_builder.artifact_grant_commands','UPDATE,DELETE')
 then raise exception 'Unsafe grants'; end if;
 if has_column_privilege('service_role','azcade_builder.artifact_uploads','copy_charge','UPDATE')
 or has_column_privilege('service_role','azcade_builder.artifact_uploads','owner_id','UPDATE')
 then raise exception 'Unsafe upload mutation'; end if;
 if (select prosecdef from pg_proc where oid='azcade_builder.guard_grant_seal()'::regprocedure)
 then raise exception 'Unexpected definer'; end if;
end $$;
rollback;
