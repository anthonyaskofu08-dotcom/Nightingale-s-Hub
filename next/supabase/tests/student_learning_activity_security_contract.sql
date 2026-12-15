-- Read-only privacy contract for student activity. Run after local migrations
-- in an isolated database; this transaction always rolls back.
begin;
do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.student_learning_activity'::regclass) then
    raise exception 'Student learning activity requires RLS';
  end if;
  if has_table_privilege('authenticated','public.student_learning_activity','insert')
     or has_table_privilege('authenticated','public.student_learning_activity','update')
     or has_table_privilege('authenticated','public.student_learning_activity','delete') then
    raise exception 'Students must not forge or alter activity events directly';
  end if;
  if not has_function_privilege('authenticated','public.record_student_resource_open(uuid)','execute')
     or has_function_privilege('anon','public.record_student_resource_open(uuid)','execute')
     or not (select prosecdef from pg_proc where oid='public.record_student_resource_open(uuid)'::regprocedure) then
    raise exception 'Resource activity must be recorded through an authenticated resource-checking RPC';
  end if;
  if not exists(select 1 from pg_policies where schemaname='public' and tablename='student_learning_activity'
    and policyname='student_learning_activity_owner_read' and qual like '%auth.uid()%') then
    raise exception 'Activity reads must be owner-scoped';
  end if;
end $$;
rollback;
