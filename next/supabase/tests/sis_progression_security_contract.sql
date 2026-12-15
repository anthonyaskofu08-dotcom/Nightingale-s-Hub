-- Read-only SIS progression contract for an isolated database.
begin;
do $$
begin
  if has_table_privilege('authenticated','public.student_unit_enrolments','update')
     or has_table_privilege('authenticated','public.student_unit_enrolments','delete') then
    raise exception 'Student unit history must not be directly rewritten or deleted';
  end if;
  if not has_function_privilege('authenticated','public.transition_student_unit_enrolment(uuid,text)','execute')
     or has_function_privilege('anon','public.transition_student_unit_enrolment(uuid,text)','execute')
     or not (select prosecdef from pg_proc where oid='public.transition_student_unit_enrolment(uuid,text)'::regprocedure) then
    raise exception 'Academic progression must use its authenticated admin-checked RPC';
  end if;
end $$;
rollback;
