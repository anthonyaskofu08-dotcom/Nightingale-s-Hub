-- Security contract test for the assessment migration. Run in an isolated local/staging database
-- after applying local migrations. It inserts no records and rolls back its transaction.
begin;

do $$
declare
  sensitive_table text;
  rls boolean;
begin
  foreach sensitive_table in array array[
    'assessments',
    'assessment_questions',
    'assessment_question_keys',
    'assessment_items',
    'assessment_attempts',
    'assessment_attempt_items',
    'assessment_attempt_keys',
    'assessment_attempt_responses',
    'assessment_audit_events'
  ] loop
    select c.relrowsecurity into rls
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname=sensitive_table;
    if coalesce(rls,false) is not true then
      raise exception 'RLS is not enabled on public.%', sensitive_table;
    end if;
  end loop;

  if has_table_privilege('authenticated','public.assessment_question_keys','select') then
    raise exception 'Authenticated users can read question answer keys';
  end if;
  if has_table_privilege('authenticated','public.assessment_attempt_keys','select') then
    raise exception 'Authenticated users can read attempt answer-key snapshots';
  end if;
  if has_column_privilege('authenticated','public.assessment_attempts','auto_score','select')
     or has_column_privilege('authenticated','public.assessment_attempts','manual_score','select')
     or has_column_privilege('authenticated','public.assessment_attempts','feedback','select') then
    raise exception 'Attempt grades or feedback are directly readable before publication';
  end if;
  if has_column_privilege('authenticated','public.assessment_attempt_responses','auto_marks','select')
     or has_column_privilege('authenticated','public.assessment_attempt_responses','manual_marks','select')
     or has_column_privilege('authenticated','public.assessment_attempt_responses','feedback','select') then
    raise exception 'Answer-level marks or feedback are directly readable';
  end if;
  if has_table_privilege('authenticated','public.assessment_attempts','insert')
     or has_table_privilege('authenticated','public.assessment_attempts','update')
     or has_table_privilege('authenticated','public.assessment_attempts','delete') then
    raise exception 'Authenticated users can directly mutate server-controlled attempts';
  end if;
  if not has_function_privilege('authenticated','public.start_student_assessment(uuid)','execute')
     or not has_function_privilege('authenticated','public.save_assessment_response(uuid,uuid,jsonb,boolean)','execute')
     or not has_function_privilege('authenticated','public.submit_student_assessment(uuid)','execute')
     or not has_function_privilege('authenticated','public.get_my_assessment_results(uuid)','execute') then
    raise exception 'Required assessment attempt RPC is unavailable';
  end if;
  if not has_function_privilege('authenticated','public.get_my_physical_assessment_marks(uuid)','execute') then
    raise exception 'Tutor physical mark-sheet RPC is unavailable';
  end if;
  if has_function_privilege('anon','public.get_my_physical_assessment_marks(uuid)','execute') then
    raise exception 'Anonymous users can read physical mark sheets';
  end if;
  if not (select prosecdef from pg_proc where oid='public.get_my_physical_assessment_marks(uuid)'::regprocedure) then
    raise exception 'Tutor mark-sheet access must enforce server-side authorization';
  end if;
  if not has_function_privilege('authenticated','public.return_assessment_results(uuid,text)','execute') then
    raise exception 'Authenticated HOD return workflow is unavailable';
  end if;
  if has_function_privilege('anon','public.return_assessment_results(uuid,text)','execute') then
    raise exception 'Anonymous users can return assessment results';
  end if;
  if not (select prosecdef from pg_proc where oid='public.return_assessment_results(uuid,text)'::regprocedure) then
    raise exception 'HOD return workflow must enforce server-side authorization';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='assessments'
      and column_name='results_review_status'
  ) then raise exception 'Assessment review status is missing'; end if;
  if not (select prosecdef from pg_proc where oid='public.start_student_assessment(uuid)'::regprocedure)
     or not (select prosecdef from pg_proc where oid='public.submit_student_assessment(uuid)'::regprocedure) then
    raise exception 'Attempt lifecycle RPC must execute with controlled server privileges';
  end if;
end $$;

rollback;
