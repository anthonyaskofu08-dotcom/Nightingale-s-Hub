-- Additive SIS links for assessments and question banks. NULL preserves records
-- created before unit offerings were introduced.
alter table public.assessments
  add column if not exists unit_offering_id uuid references public.institution_unit_offerings(id) on delete restrict;
alter table public.assessment_questions
  add column if not exists unit_offering_id uuid references public.institution_unit_offerings(id) on delete restrict;
create index if not exists assessments_unit_offering_idx on public.assessments(unit_offering_id) where unit_offering_id is not null;
create index if not exists assessment_questions_offering_idx on public.assessment_questions(unit_offering_id, status) where unit_offering_id is not null;

create or replace function public.validate_assessment_unit_offering()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare o public.institution_unit_offerings%rowtype;
begin
  if new.unit_offering_id is null then return new; end if;
  select * into o from public.institution_unit_offerings where id=new.unit_offering_id;
  if not found or o.status <> 'active' or o.institution_id <> new.institution_id
     or o.programme_id <> new.programme_id or o.learning_level_id <> new.learning_level_id
     or (new.study_year ~ '^[0-9]{1,2}$' and new.study_year::integer <> o.year_of_study)
     or not exists(select 1 from public.academic_units u where u.id=o.academic_unit_id and lower(trim(u.name))=lower(trim(new.unit_name)) and u.active)
     or not exists (select 1 from public.lecturer_unit_allocations la
       where la.lecturer_id=new.created_by and la.unit_offering_id=o.id and la.status='active')
     or not (public.is_active_academic_member(new.created_by,o.institution_id,'tutor')
       or public.is_active_academic_member(new.created_by,o.institution_id,'lecturer')) then
    raise exception 'Assessment scope does not match the lecturer unit offering';
  end if;
  return new;
end;
$$;
drop trigger if exists validate_assessment_unit_offering on public.assessments;
create trigger validate_assessment_unit_offering before insert or update of unit_offering_id,institution_id,programme_id,learning_level_id,study_year,created_by on public.assessments
for each row execute function public.validate_assessment_unit_offering();
revoke all on function public.validate_assessment_unit_offering() from public, anon, authenticated;

create or replace function public.validate_assessment_question_offering()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare o public.institution_unit_offerings%rowtype;
begin
  if new.unit_offering_id is null then return new; end if;
  select * into o from public.institution_unit_offerings where id=new.unit_offering_id;
  if not found or o.status <> 'active' or o.institution_id <> new.institution_id
     or (new.programme_id is not null and o.programme_id <> new.programme_id)
     or (new.learning_level_id is not null and o.learning_level_id <> new.learning_level_id)
     or not exists(select 1 from public.academic_units u where u.id=o.academic_unit_id and lower(trim(u.name))=lower(trim(new.unit_name)) and u.active)
     or not exists (select 1 from public.lecturer_unit_allocations la
       where la.lecturer_id=new.author_id and la.unit_offering_id=o.id and la.status='active')
     or not (public.is_active_academic_member(new.author_id,o.institution_id,'tutor')
       or public.is_active_academic_member(new.author_id,o.institution_id,'lecturer')) then
    raise exception 'Question scope does not match the lecturer unit offering';
  end if;
  return new;
end;
$$;
drop trigger if exists validate_assessment_question_offering on public.assessment_questions;
create trigger validate_assessment_question_offering before insert or update of unit_offering_id,institution_id,programme_id,learning_level_id,author_id on public.assessment_questions
for each row execute function public.validate_assessment_question_offering();
revoke all on function public.validate_assessment_question_offering() from public, anon, authenticated;

drop policy if exists assessments_student_read on public.assessments;
create policy assessments_student_read on public.assessments for select to authenticated using (
  (status in ('published','scheduled') and (
    (unit_offering_id is not null and exists (select 1 from public.student_unit_enrolments se
      where se.student_id=auth.uid() and se.unit_offering_id=assessments.unit_offering_id and se.status='enrolled')
      and public.is_active_academic_member(auth.uid(),institution_id,'institutional_student'))
    or (unit_offering_id is null and exists (select 1 from public.student_enrolments e where e.user_id=auth.uid()
      and e.institution_id=assessments.institution_id and e.programme_id=assessments.programme_id
      and e.learning_level_id=assessments.learning_level_id and e.status='active'
      and (assessments.study_year is null or e.year_of_study=assessments.study_year)))
  )) or exists(select 1 from public.assessment_attempts x where x.assessment_id=assessments.id and x.student_id=auth.uid() and x.status='in_progress')
  or (results_published_at is not null and exists(select 1 from public.assessment_attempts x where x.assessment_id=assessments.id and x.student_id=auth.uid() and x.status in ('submitted','marked')))
);

drop policy if exists assessments_lecturer_read on public.assessments;
create policy assessments_lecturer_read on public.assessments for select to authenticated using (
  created_by=auth.uid() or (unit_offering_id is not null and exists(select 1 from public.lecturer_unit_allocations la
    where la.lecturer_id=auth.uid() and la.unit_offering_id=assessments.unit_offering_id and la.status='active'))
  or (unit_offering_id is null and exists(select 1 from public.tutor_authorizations t where t.tutor_user_id=auth.uid()
    and t.institution_id=assessments.institution_id and t.status='active' and lower(trim(t.subject_name))=lower(trim(assessments.unit_name))))
);
drop policy if exists assessments_lecturer_insert on public.assessments;
create policy assessments_lecturer_insert on public.assessments for insert to authenticated with check (
  created_by=auth.uid() and status='draft' and (
    (unit_offering_id is not null and exists(select 1 from public.lecturer_unit_allocations la where la.lecturer_id=auth.uid()
      and la.unit_offering_id=assessments.unit_offering_id and la.institution_id=assessments.institution_id and la.status='active'))
    or (unit_offering_id is null and exists(select 1 from public.tutor_authorizations t where t.tutor_user_id=auth.uid()
      and t.institution_id=assessments.institution_id and t.status='active' and lower(trim(t.subject_name))=lower(trim(assessments.unit_name))
      and (t.programme_id is null or t.programme_id=assessments.programme_id)))
  ) and exists(select 1 from public.institution_programme_offerings o where o.institution_id=assessments.institution_id and o.programme_id=assessments.programme_id and o.status='active')
);
drop policy if exists assessments_creator_update on public.assessments;
create policy assessments_creator_update on public.assessments for update to authenticated using (created_by=auth.uid() and status='draft') with check (
  created_by=auth.uid() and status='draft' and (
    (unit_offering_id is not null and exists(select 1 from public.lecturer_unit_allocations la where la.lecturer_id=auth.uid() and la.unit_offering_id=assessments.unit_offering_id and la.status='active'))
    or (unit_offering_id is null and exists(select 1 from public.tutor_authorizations t where t.tutor_user_id=auth.uid() and t.institution_id=assessments.institution_id and t.status='active' and lower(trim(t.subject_name))=lower(trim(assessments.unit_name)) and (t.programme_id is null or t.programme_id=assessments.programme_id)))
  )
);

drop policy if exists assessment_questions_author_read on public.assessment_questions;
create policy assessment_questions_author_read on public.assessment_questions for select to authenticated using (
  author_id=auth.uid() or (unit_offering_id is not null and exists(select 1 from public.lecturer_unit_allocations la where la.lecturer_id=auth.uid() and la.unit_offering_id=assessment_questions.unit_offering_id and la.status='active'))
  or (unit_offering_id is null and exists(select 1 from public.tutor_authorizations t where t.tutor_user_id=auth.uid() and t.institution_id=assessment_questions.institution_id and t.status='active' and lower(trim(t.subject_name))=lower(trim(assessment_questions.unit_name)) and (t.programme_id is null or t.programme_id=assessment_questions.programme_id)))
);
drop policy if exists assessment_questions_author_insert on public.assessment_questions;
create policy assessment_questions_author_insert on public.assessment_questions for insert to authenticated with check (
  author_id=auth.uid() and ((unit_offering_id is not null and exists(select 1 from public.lecturer_unit_allocations la where la.lecturer_id=auth.uid() and la.unit_offering_id=assessment_questions.unit_offering_id and la.status='active'))
  or (unit_offering_id is null and exists(select 1 from public.tutor_authorizations t where t.tutor_user_id=auth.uid() and t.institution_id=assessment_questions.institution_id and t.status='active' and lower(trim(t.subject_name))=lower(trim(assessment_questions.unit_name)) and (t.programme_id is null or t.programme_id=assessment_questions.programme_id))))
);
drop policy if exists assessment_questions_author_update on public.assessment_questions;
create policy assessment_questions_author_update on public.assessment_questions for update to authenticated using (author_id=auth.uid() and not exists(select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id where i.question_id=assessment_questions.id and a.status in ('published','scheduled'))) with check (
  author_id=auth.uid() and ((unit_offering_id is not null and exists(select 1 from public.lecturer_unit_allocations la where la.lecturer_id=auth.uid() and la.unit_offering_id=assessment_questions.unit_offering_id and la.status='active'))
  or (unit_offering_id is null and exists(select 1 from public.tutor_authorizations t where t.tutor_user_id=auth.uid() and t.institution_id=assessment_questions.institution_id and t.status='active' and lower(trim(t.subject_name))=lower(trim(assessment_questions.unit_name)) and (t.programme_id is null or t.programme_id=assessment_questions.programme_id))))
);

create or replace function public.save_assessment_question_key(p_question_id uuid, p_correct_answer jsonb, p_explanation text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.assessment_questions%rowtype;
begin
  select * into q from public.assessment_questions where id=p_question_id for update;
  if found and ((q.question_type='multiple_select' and (jsonb_typeof(p_correct_answer)<>'array' or exists(select 1 from jsonb_array_elements_text(p_correct_answer) as v(value) where not exists(select 1 from jsonb_array_elements(q.options) as o(value) where o.value->>'id'=v.value))))
    or (q.question_type='multiple_choice' and (jsonb_typeof(p_correct_answer)<>'string' or not exists(select 1 from jsonb_array_elements(q.options) as o(value) where o.value->>'id'=p_correct_answer#>>'{}')))
    or (q.question_type='true_false' and jsonb_typeof(p_correct_answer)<>'boolean')
    or q.question_type not in ('multiple_select','multiple_choice','true_false')) then raise exception 'Answer key format does not match question type'; end if;
  if found and exists(select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id where i.question_id=q.id and a.status in ('published','scheduled')) then raise exception 'Question belongs to a published assessment'; end if;
  if not found or q.author_id<>auth.uid() or not (
    (q.unit_offering_id is not null and exists(select 1 from public.lecturer_unit_allocations la where la.lecturer_id=auth.uid() and la.unit_offering_id=q.unit_offering_id and la.status='active')
      and (public.is_active_academic_member(auth.uid(),q.institution_id,'tutor') or public.is_active_academic_member(auth.uid(),q.institution_id,'lecturer')))
    or (q.unit_offering_id is null and exists(select 1 from public.tutor_authorizations t where t.tutor_user_id=auth.uid() and t.institution_id=q.institution_id and t.status='active' and lower(trim(t.subject_name))=lower(trim(q.unit_name))))
  ) then raise exception 'Question access denied'; end if;
  insert into public.assessment_question_keys(question_id,correct_answer,explanation,updated_by)
  values(p_question_id,p_correct_answer,left(p_explanation,12000),auth.uid())
  on conflict(question_id) do update set correct_answer=excluded.correct_answer,explanation=excluded.explanation,updated_by=excluded.updated_by,updated_at=now();
end;
$$;
revoke all on function public.save_assessment_question_key(uuid,jsonb,text) from public, anon;
grant execute on function public.save_assessment_question_key(uuid,jsonb,text) to authenticated;

create or replace function public.start_student_assessment(p_assessment_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assessments%rowtype; aid uuid; started timestamptz; deadline timestamptz; attempt_no integer; items jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found then raise exception 'Assessment is unavailable'; end if;
  if a.unit_offering_id is not null then
    if not exists(select 1 from public.student_unit_enrolments se where se.student_id=auth.uid() and se.unit_offering_id=a.unit_offering_id and se.status='enrolled')
      or not public.is_active_academic_member(auth.uid(),a.institution_id,'institutional_student') then raise exception 'Assessment access denied'; end if;
  elsif not exists(select 1 from public.student_enrolments e where e.user_id=auth.uid() and e.institution_id=a.institution_id and e.programme_id=a.programme_id and e.learning_level_id=a.learning_level_id and e.status='active' and (a.study_year is null or e.year_of_study=a.study_year)) then raise exception 'Assessment access denied'; end if;
  select id,started_at,deadline_at into aid,started,deadline from public.assessment_attempts where assessment_id=a.id and student_id=auth.uid() and status='in_progress' order by started_at desc limit 1;
  if aid is null then
    if a.status not in ('published','scheduled') or (a.opens_at is not null and now()<a.opens_at) or (a.closes_at is not null and now()>=a.closes_at) then raise exception 'Assessment is not open'; end if;
    select coalesce(max(attempt_number),0)+1 into attempt_no from public.assessment_attempts where assessment_id=a.id and student_id=auth.uid();
    if attempt_no>a.max_attempts then raise exception 'Attempt limit reached'; end if;
    if not exists(select 1 from public.assessment_items i where i.assessment_id=a.id) then raise exception 'Assessment has no questions'; end if;
    started:=now(); deadline:=least(started+make_interval(mins=>a.duration_minutes),coalesce(a.closes_at,'infinity'::timestamptz));
    insert into public.assessment_attempts(assessment_id,student_id,attempt_number,started_at,deadline_at) values(a.id,auth.uid(),attempt_no,started,deadline) returning id into aid;
    insert into public.assessment_attempt_items(attempt_id,question_id,position,question_type,prompt,options,marks)
      select aid,q.id,row_number() over(order by case when a.shuffle_questions then random() else i.position::double precision end),q.question_type,q.prompt,case when a.shuffle_options and jsonb_typeof(q.options)='array' then (select coalesce(jsonb_agg(o.value order by random()),'[]'::jsonb) from jsonb_array_elements(q.options) as o(value)) else q.options end,i.marks
      from public.assessment_items i join public.assessment_questions q on q.id=i.question_id where i.assessment_id=a.id;
    insert into public.assessment_attempt_keys(attempt_id,question_id,correct_answer,explanation) select aid,k.question_id,k.correct_answer,k.explanation from public.assessment_items i join public.assessment_question_keys k on k.question_id=i.question_id where i.assessment_id=a.id;
    insert into public.assessment_audit_events(assessment_id,attempt_id,actor_id,event_type) values(a.id,aid,auth.uid(),'attempt_started');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('question_id',i.question_id,'position',i.position,'question_type',i.question_type,'prompt',i.prompt,'options',i.options,'marks',i.marks,'response',r.response,'is_reviewed',r.is_reviewed) order by i.position),'[]'::jsonb) into items
    from public.assessment_attempt_items i left join public.assessment_attempt_responses r on r.attempt_id=i.attempt_id and r.question_id=i.question_id where i.attempt_id=aid;
  return jsonb_build_object('attempt_id',aid,'started_at',started,'deadline_at',deadline,'questions',items);
end;
$$;
revoke all on function public.start_student_assessment(uuid) from public, anon;
grant execute on function public.start_student_assessment(uuid) to authenticated;
grant update (unit_offering_id) on public.assessments to authenticated;

-- Return the SIS offering identity with a student's already-authorized results.
drop function if exists public.get_my_assessment_results(uuid);
create function public.get_my_assessment_results(p_assessment_id uuid default null)
returns table(attempt_id uuid, assessment_id uuid, unit_offering_id uuid, title text, unit_name text, assessment_type text, started_at timestamptz, submitted_at timestamptz, status text, score numeric, total_marks numeric, passed boolean, feedback text, published_at timestamptz)
language sql security definer set search_path = public, pg_temp as $$
  select x.id,x.assessment_id,a.unit_offering_id,a.title,a.unit_name,a.assessment_type,x.started_at,x.submitted_at,x.status,
    case when a.results_published_at is not null then coalesce(x.auto_score,0)+coalesce(x.manual_score,0) else null end,
    a.total_marks,
    case when a.results_published_at is not null and a.pass_marks is not null then coalesce(x.auto_score,0)+coalesce(x.manual_score,0)>=a.pass_marks else null end,
    case when a.results_published_at is not null then x.feedback else null end,a.results_published_at
  from public.assessment_attempts x join public.assessments a on a.id=x.assessment_id
  where x.student_id=auth.uid() and (p_assessment_id is null or x.assessment_id=p_assessment_id)
  order by x.started_at desc;
$$;
revoke all on function public.get_my_assessment_results(uuid) from public, anon;
grant execute on function public.get_my_assessment_results(uuid) to authenticated;

drop trigger if exists assessment_item_scope_check on public.assessment_items;
create or replace function public.validate_assessment_item_scope()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assessments%rowtype; q public.assessment_questions%rowtype;
begin
  select * into a from public.assessments where id=new.assessment_id;
  select * into q from public.assessment_questions where id=new.question_id;
  if a.id is null or q.id is null or a.institution_id<>q.institution_id or lower(trim(a.unit_name))<>lower(trim(q.unit_name))
    or (a.unit_offering_id is not null and q.unit_offering_id is distinct from a.unit_offering_id)
    or (a.unit_offering_id is null and q.unit_offering_id is not null) then raise exception 'Assessment question must match its institution, unit and offering'; end if;
  return new;
end;
$$;
create trigger assessment_item_scope_check before insert or update on public.assessment_items for each row execute function public.validate_assessment_item_scope();
