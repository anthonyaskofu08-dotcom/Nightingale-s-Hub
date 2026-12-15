-- Read-only contract for assessment/SIS linkage. Run against an isolated database
-- after the assessment and SIS migrations. The transaction always rolls back.
begin;

do $$
declare
  assessment_nullable boolean;
  question_nullable boolean;
  start_source text;
  start_definer boolean;
begin
  select not attnotnull into assessment_nullable
  from pg_attribute where attrelid='public.assessments'::regclass and attname='unit_offering_id' and not attisdropped;
  select not attnotnull into question_nullable
  from pg_attribute where attrelid='public.assessment_questions'::regclass and attname='unit_offering_id' and not attisdropped;
  if assessment_nullable is distinct from true or question_nullable is distinct from true then
    raise exception 'Legacy assessments and bank questions must remain nullable-linked';
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.assessments'::regclass and contype='f' and conname like '%unit_offering_id%')
    or not exists(select 1 from pg_constraint where conrelid='public.assessment_questions'::regclass and contype='f' and conname like '%unit_offering_id%') then
    raise exception 'Assessment and question links must reference SIS offerings';
  end if;
  select p.prosrc,p.prosecdef into start_source,start_definer
  from pg_proc p where p.oid='public.start_student_assessment(uuid)'::regprocedure;
  if not start_definer or position('student_unit_enrolments' in start_source)=0
    or position('is_active_academic_member' in start_source)=0 then
    raise exception 'Assessment start must enforce active SIS enrolment inside a security-definer RPC';
  end if;
  if not has_function_privilege('authenticated','public.start_student_assessment(uuid)','execute')
    or has_function_privilege('anon','public.start_student_assessment(uuid)','execute') then
    raise exception 'Assessment start RPC grants are too broad or unavailable';
  end if;
  if position('unit_offering_id' in pg_get_function_result('public.get_my_assessment_results(uuid)'::regprocedure))=0 then
    raise exception 'Student result RPC must return SIS unit offering identity';
  end if;
end $$;

rollback;
