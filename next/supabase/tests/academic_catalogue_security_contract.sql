-- Run after local migrations in an isolated database; this contract reads metadata only.
begin;
do $$
declare
  table_name text;
  rls_enabled boolean;
begin
  foreach table_name in array array[
    'academic_units',
    'institution_academic_terms',
    'institution_unit_offerings',
    'student_unit_enrolments',
    'lecturer_unit_allocations',
    'clinical_case_studies',
    'academic_publications',
    'student_case_study_work',
    'student_saved_publications'
  ] loop
    select c.relrowsecurity into rls_enabled
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = table_name;
    if coalesce(rls_enabled, false) is not true then
      raise exception 'RLS is not enabled on public.%', table_name;
    end if;
  end loop;

  if not has_function_privilege('authenticated', 'public.is_active_academic_member(uuid,uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.is_active_academic_member(uuid,uuid,text)', 'execute') then
    raise exception 'Academic membership helper grants are incorrect';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.is_active_academic_member(uuid,uuid,text)'::regprocedure) then
    raise exception 'Academic membership helper must use controlled definer rights';
  end if;
  if not has_function_privilege('authenticated', 'public.list_my_allocated_students(uuid)', 'execute')
     or has_function_privilege('anon', 'public.list_my_allocated_students(uuid)', 'execute')
     or not (select prosecdef from pg_proc where oid = 'public.list_my_allocated_students(uuid)'::regprocedure) then
    raise exception 'Lecturer roster must be authenticated and server-scoped';
  end if;
  if not exists (
    select 1 from pg_policy p join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'student_unit_enrolments'
      and p.polname = 'student_unit_enrolments_manage_admin' and p.polcmd = '*'
  ) then
    raise exception 'Student unit enrolments lack a scoped institutional management policy';
  end if;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'student_unit_enrolments'
      and t.tgname = 'audit_student_unit_enrolments' and not t.tgisinternal
  ) or not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'academic_publications'
      and t.tgname = 'audit_academic_publications' and not t.tgisinternal
  ) then
    raise exception 'Academic change audit triggers are missing';
  end if;
end $$;
rollback;
