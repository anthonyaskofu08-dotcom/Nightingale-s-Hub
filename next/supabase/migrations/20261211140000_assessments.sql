-- Additive assessment engine foundation. Apply only through a reviewed non-production migration.
create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  programme_id uuid not null references public.programmes(id),
  learning_level_id uuid not null references public.learning_levels(id),
  created_by uuid not null references auth.users(id),
  unit_name text not null check (length(trim(unit_name)) between 1 and 160),
  study_year text,
  semester text,
  academic_year text,
  title text not null check (length(trim(title)) between 1 and 200),
  assessment_type text not null check (assessment_type in ('quiz','cat','examination')),
  instructions text not null default '' check (length(instructions) <= 12000),
  opens_at timestamptz,
  closes_at timestamptz,
  duration_minutes integer not null check (duration_minutes between 1 and 600),
  max_attempts integer not null default 1 check (max_attempts between 1 and 10),
  total_marks numeric(8,2) not null default 0 check (total_marks >= 0),
  pass_marks numeric(8,2) check (pass_marks is null or (pass_marks >= 0 and pass_marks <= total_marks)),
  shuffle_questions boolean not null default false,
  shuffle_options boolean not null default false,
  reveal_answers boolean not null default false,
  status text not null default 'draft' check (status in ('draft','scheduled','published','suspended','closed')),
  results_published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);
create index if not exists assessments_scope_idx on public.assessments(institution_id, programme_id, learning_level_id, status, opens_at);
create index if not exists assessments_creator_idx on public.assessments(created_by, created_at desc);

create table if not exists public.assessment_questions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  author_id uuid not null references auth.users(id),
  unit_name text not null check (length(trim(unit_name)) between 1 and 160),
  programme_id uuid references public.programmes(id),
  learning_level_id uuid references public.learning_levels(id),
  semester text,
  topic text,
  learning_outcomes text[] not null default '{}',
  difficulty text not null default 'moderate' check (difficulty in ('introductory','moderate','advanced')),
  question_type text not null check (question_type in ('multiple_choice','multiple_select','true_false','short_answer','structured','essay','clinical_scenario')),
  prompt text not null check (length(trim(prompt)) between 1 and 20000),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  marks numeric(8,2) not null check (marks > 0),
  status text not null default 'draft' check (status in ('draft','review','published','retired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (question_type not in ('multiple_choice','multiple_select') or jsonb_array_length(options) >= 2)
);
create index if not exists assessment_questions_author_unit_idx on public.assessment_questions(author_id, institution_id, unit_name, status);
create index if not exists assessment_questions_taxonomy_idx on public.assessment_questions(institution_id, unit_name, topic, question_type, difficulty);

-- Answer keys are isolated from all direct authenticated table reads.
create table if not exists public.assessment_question_keys (
  question_id uuid primary key references public.assessment_questions(id) on delete cascade,
  correct_answer jsonb not null,
  explanation text,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.assessment_items (
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  question_id uuid not null references public.assessment_questions(id),
  position integer not null check (position >= 0),
  marks numeric(8,2) not null check (marks > 0),
  primary key (assessment_id, question_id),
  unique (assessment_id, position)
);

create table if not exists public.assessment_attempts (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id),
  student_id uuid not null references auth.users(id) on delete cascade,
  attempt_number integer not null check (attempt_number > 0),
  started_at timestamptz not null default now(),
  deadline_at timestamptz not null,
  submitted_at timestamptz,
  status text not null default 'in_progress' check (status in ('in_progress','needs_marking','submitted','marked')),
  auto_score numeric(8,2),
  manual_score numeric(8,2),
  feedback text,
  result_published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (assessment_id, student_id, attempt_number)
);
create index if not exists assessment_attempts_student_idx on public.assessment_attempts(student_id, started_at desc);
create index if not exists assessment_attempts_assessment_idx on public.assessment_attempts(assessment_id, status, submitted_at);

-- Immutable question text/options/marks are snapshotted when an attempt starts.
create table if not exists public.assessment_attempt_items (
  attempt_id uuid not null references public.assessment_attempts(id) on delete cascade,
  question_id uuid not null references public.assessment_questions(id),
  position integer not null,
  question_type text not null,
  prompt text not null,
  options jsonb not null default '[]'::jsonb,
  marks numeric(8,2) not null,
  primary key (attempt_id, question_id),
  unique (attempt_id, position)
);
create table if not exists public.assessment_attempt_keys (
  attempt_id uuid not null references public.assessment_attempts(id) on delete cascade,
  question_id uuid not null references public.assessment_questions(id),
  correct_answer jsonb not null,
  explanation text,
  primary key (attempt_id, question_id)
);
create table if not exists public.assessment_attempt_responses (
  attempt_id uuid not null,
  question_id uuid not null,
  response jsonb not null default 'null'::jsonb,
  is_reviewed boolean not null default false,
  auto_marks numeric(8,2),
  manual_marks numeric(8,2),
  feedback text,
  saved_at timestamptz not null default now(),
  primary key (attempt_id, question_id),
  foreign key (attempt_id, question_id) references public.assessment_attempt_items(attempt_id, question_id) on delete cascade
);

create table if not exists public.assessment_audit_events (
  id bigint generated always as identity primary key,
  assessment_id uuid references public.assessments(id) on delete set null,
  attempt_id uuid references public.assessment_attempts(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists assessment_audit_events_created_idx on public.assessment_audit_events(created_at desc);

alter table public.assessments enable row level security;
alter table public.assessment_questions enable row level security;
alter table public.assessment_question_keys enable row level security;
alter table public.assessment_items enable row level security;
alter table public.assessment_attempts enable row level security;
alter table public.assessment_attempt_items enable row level security;
alter table public.assessment_attempt_keys enable row level security;
alter table public.assessment_attempt_responses enable row level security;
alter table public.assessment_audit_events enable row level security;

create policy assessments_student_read on public.assessments for select to authenticated using (
  (status in ('published','scheduled') and exists (
    select 1 from public.student_enrolments e where e.user_id=auth.uid() and e.institution_id=assessments.institution_id
      and e.programme_id=assessments.programme_id and e.learning_level_id=assessments.learning_level_id and e.status='active'
      and (assessments.study_year is null or assessments.study_year=e.year_of_study)
  )) or exists(select 1 from public.assessment_attempts x where x.assessment_id=assessments.id and x.student_id=auth.uid() and x.status='in_progress')
  or (results_published_at is not null and exists(select 1 from public.assessment_attempts x where x.assessment_id=assessments.id and x.student_id=auth.uid() and x.status in ('submitted','marked')))
);
create policy assessments_lecturer_read on public.assessments for select to authenticated using (
  created_by = auth.uid() or exists (select 1 from public.tutor_authorizations t where t.tutor_user_id = auth.uid()
    and t.institution_id = assessments.institution_id and t.status = 'active'
    and lower(trim(t.subject_name)) = lower(trim(assessments.unit_name)))
);
create policy assessments_lecturer_insert on public.assessments for insert to authenticated with check (
  created_by = auth.uid() and status = 'draft' and exists (
    select 1 from public.tutor_authorizations t where t.tutor_user_id=auth.uid() and t.institution_id=assessments.institution_id and t.status='active'
      and lower(trim(t.subject_name))=lower(trim(assessments.unit_name)) and (t.programme_id is null or t.programme_id=assessments.programme_id)
  ) and exists(select 1 from public.institution_programme_offerings o where o.institution_id=assessments.institution_id and o.programme_id=assessments.programme_id and o.status='active')
  and exists(select 1 from public.learning_levels l where l.id=assessments.learning_level_id and l.active)
);
create policy assessments_creator_update on public.assessments for update to authenticated using (created_by = auth.uid() and status='draft') with check (created_by = auth.uid() and status='draft' and exists (select 1 from public.tutor_authorizations t where t.tutor_user_id = auth.uid() and t.institution_id = assessments.institution_id and t.status = 'active' and lower(trim(t.subject_name)) = lower(trim(assessments.unit_name)) and (t.programme_id is null or t.programme_id=assessments.programme_id)) and exists(select 1 from public.institution_programme_offerings o where o.institution_id=assessments.institution_id and o.programme_id=assessments.programme_id and o.status='active') and exists(select 1 from public.learning_levels l where l.id=assessments.learning_level_id and l.active));

create policy assessment_questions_author_read on public.assessment_questions for select to authenticated using (
  author_id = auth.uid() or exists (select 1 from public.tutor_authorizations t where t.tutor_user_id = auth.uid()
    and t.institution_id = assessment_questions.institution_id and t.status = 'active'
    and lower(trim(t.subject_name)) = lower(trim(assessment_questions.unit_name)) and (t.programme_id is null or t.programme_id=assessment_questions.programme_id))
);
create policy assessment_questions_author_insert on public.assessment_questions for insert to authenticated with check (
  author_id = auth.uid() and exists (select 1 from public.tutor_authorizations t where t.tutor_user_id = auth.uid()
    and t.institution_id = assessment_questions.institution_id and t.status = 'active'
    and lower(trim(t.subject_name)) = lower(trim(assessment_questions.unit_name)) and (t.programme_id is null or t.programme_id=assessment_questions.programme_id))
);
create policy assessment_questions_author_update on public.assessment_questions for update to authenticated using (author_id = auth.uid() and not exists(select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id where i.question_id=assessment_questions.id and a.status in ('published','scheduled'))) with check (author_id = auth.uid() and not exists(select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id where i.question_id=assessment_questions.id and a.status in ('published','scheduled')) and exists (select 1 from public.tutor_authorizations t where t.tutor_user_id = auth.uid() and t.institution_id = assessment_questions.institution_id and t.status = 'active' and lower(trim(t.subject_name)) = lower(trim(assessment_questions.unit_name)) and (t.programme_id is null or t.programme_id=assessment_questions.programme_id)));
create policy assessment_questions_author_delete on public.assessment_questions for delete to authenticated using (author_id = auth.uid() and not exists(select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id where i.question_id=assessment_questions.id and a.status in ('published','scheduled')));
create policy assessment_items_author_read on public.assessment_items for select to authenticated using (exists (select 1 from public.assessments a where a.id = assessment_id and a.created_by = auth.uid()));
create policy assessment_items_author_insert on public.assessment_items for insert to authenticated with check (exists (select 1 from public.assessments a where a.id = assessment_id and a.created_by = auth.uid() and a.status='draft'));
create policy assessment_items_author_delete on public.assessment_items for delete to authenticated using (exists (select 1 from public.assessments a where a.id = assessment_id and a.created_by = auth.uid() and a.status='draft'));

create policy assessment_attempts_student_read on public.assessment_attempts for select to authenticated using (student_id = auth.uid());
create policy assessment_attempts_lecturer_read on public.assessment_attempts for select to authenticated using (exists (select 1 from public.assessments a where a.id = assessment_id and a.created_by = auth.uid()));
create policy assessment_attempt_items_owner_read on public.assessment_attempt_items for select to authenticated using (exists (select 1 from public.assessment_attempts a where a.id = attempt_id and a.student_id = auth.uid()));
create policy assessment_attempt_items_lecturer_read on public.assessment_attempt_items for select to authenticated using (exists (select 1 from public.assessment_attempts x join public.assessments a on a.id=x.assessment_id where x.id=attempt_id and a.created_by=auth.uid()));
create policy assessment_responses_owner_read on public.assessment_attempt_responses for select to authenticated using (exists (select 1 from public.assessment_attempts a where a.id = attempt_id and a.student_id = auth.uid()));
create policy assessment_responses_lecturer_read on public.assessment_attempt_responses for select to authenticated using (exists (select 1 from public.assessment_attempts x join public.assessments a on a.id = x.assessment_id where x.id = attempt_id and a.created_by = auth.uid()));
create policy assessment_audit_creator_read on public.assessment_audit_events for select to authenticated using (exists (select 1 from public.assessments a where a.id = assessment_id and a.created_by = auth.uid()));

revoke all on public.assessment_question_keys, public.assessment_attempt_keys from anon, authenticated;
revoke all on public.assessment_attempts, public.assessment_attempt_items, public.assessment_attempt_responses, public.assessment_audit_events from anon, authenticated;
grant select, insert, delete on public.assessments to authenticated;
grant update (institution_id, programme_id, learning_level_id, unit_name, study_year, semester, academic_year, title, assessment_type, instructions, opens_at, closes_at, duration_minutes, max_attempts, pass_marks, shuffle_questions, shuffle_options, reveal_answers) on public.assessments to authenticated;
grant select, insert, update, delete on public.assessment_questions, public.assessment_items to authenticated;
grant select (id, assessment_id, student_id, attempt_number, started_at, deadline_at, submitted_at, status, created_at) on public.assessment_attempts to authenticated;
grant select (attempt_id, question_id, position, question_type, prompt, options, marks) on public.assessment_attempt_items to authenticated;
grant select (attempt_id, question_id, response, is_reviewed, saved_at) on public.assessment_attempt_responses to authenticated;

create or replace function public.save_assessment_question_key(p_question_id uuid, p_correct_answer jsonb, p_explanation text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.assessment_questions%rowtype;
begin
  select * into q from public.assessment_questions where id = p_question_id for update;
  if found and ((q.question_type='multiple_select' and (jsonb_typeof(p_correct_answer)<>'array' or exists(select 1 from jsonb_array_elements_text(p_correct_answer) as v(value) where not exists(select 1 from jsonb_array_elements(q.options) as o(value) where o.value->>'id'=v.value)))) or (q.question_type='multiple_choice' and (jsonb_typeof(p_correct_answer)<>'string' or not exists(select 1 from jsonb_array_elements(q.options) as o(value) where o.value->>'id'=p_correct_answer#>>'{}'))) or (q.question_type='true_false' and jsonb_typeof(p_correct_answer)<>'boolean') or q.question_type not in ('multiple_select','multiple_choice','true_false')) then raise exception 'Answer key format does not match question type'; end if;
  if found and exists(select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id where i.question_id=q.id and a.status in ('published','scheduled')) then raise exception 'Question belongs to a published assessment'; end if;
  if not found or q.author_id <> auth.uid() or not exists (select 1 from public.tutor_authorizations t where t.tutor_user_id = auth.uid() and t.institution_id = q.institution_id and t.status = 'active' and lower(trim(t.subject_name)) = lower(trim(q.unit_name))) then
    raise exception 'Question access denied';
  end if;
  insert into public.assessment_question_keys(question_id,correct_answer,explanation,updated_by)
  values(p_question_id,p_correct_answer,left(p_explanation,12000),auth.uid())
  on conflict(question_id) do update set correct_answer = excluded.correct_answer, explanation = excluded.explanation, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

create or replace function public.start_student_assessment(p_assessment_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assessments%rowtype; aid uuid; started timestamptz; deadline timestamptz; attempt_no integer; items jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into a from public.assessments where id = p_assessment_id for update;
  if not found then raise exception 'Assessment is unavailable'; end if;
  if not exists (select 1 from public.student_enrolments e where e.user_id = auth.uid() and e.institution_id = a.institution_id and e.programme_id = a.programme_id and e.learning_level_id = a.learning_level_id and e.status = 'active' and (a.study_year is null or e.year_of_study = a.study_year)) then raise exception 'Assessment access denied'; end if;
  select id, started_at, deadline_at into aid, started, deadline from public.assessment_attempts where assessment_id = a.id and student_id = auth.uid() and status = 'in_progress' order by started_at desc limit 1;
  if aid is null then
    if a.status not in ('published','scheduled') or (a.opens_at is not null and now() < a.opens_at) or (a.closes_at is not null and now() >= a.closes_at) then raise exception 'Assessment is not open'; end if;
    select coalesce(max(attempt_number),0) + 1 into attempt_no from public.assessment_attempts where assessment_id = a.id and student_id = auth.uid();
    if attempt_no > a.max_attempts then raise exception 'Attempt limit reached'; end if;
    if not exists (select 1 from public.assessment_items i where i.assessment_id = a.id) then raise exception 'Assessment has no questions'; end if;
    started := now(); deadline := least(started + make_interval(mins => a.duration_minutes), coalesce(a.closes_at, 'infinity'::timestamptz));
    insert into public.assessment_attempts(assessment_id,student_id,attempt_number,started_at,deadline_at) values(a.id,auth.uid(),attempt_no,started,deadline) returning id into aid;
    insert into public.assessment_attempt_items(attempt_id,question_id,position,question_type,prompt,options,marks)
      select aid, q.id, row_number() over(order by case when a.shuffle_questions then random() else i.position::double precision end), q.question_type, q.prompt, case when a.shuffle_options and jsonb_typeof(q.options) = 'array' then (select coalesce(jsonb_agg(o.value order by random()), '[]'::jsonb) from jsonb_array_elements(q.options) as o(value)) else q.options end, i.marks
      from public.assessment_items i join public.assessment_questions q on q.id=i.question_id where i.assessment_id=a.id;
    insert into public.assessment_attempt_keys(attempt_id,question_id,correct_answer,explanation)
      select aid, k.question_id, k.correct_answer, k.explanation from public.assessment_items i join public.assessment_question_keys k on k.question_id=i.question_id where i.assessment_id=a.id;
    insert into public.assessment_audit_events(assessment_id,attempt_id,actor_id,event_type) values(a.id,aid,auth.uid(),'attempt_started');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('question_id',i.question_id,'position',i.position,'question_type',i.question_type,'prompt',i.prompt,'options',i.options,'marks',i.marks,'response',r.response,'is_reviewed',r.is_reviewed) order by i.position),'[]'::jsonb)
    into items from public.assessment_attempt_items i left join public.assessment_attempt_responses r on r.attempt_id=i.attempt_id and r.question_id=i.question_id where i.attempt_id=aid;
  return jsonb_build_object('attempt_id',aid,'started_at',started,'deadline_at',deadline,'questions',items);
end;
$$;

create or replace function public.save_assessment_response(p_attempt_id uuid, p_question_id uuid, p_response jsonb, p_is_reviewed boolean default false)
returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare due timestamptz;
begin
  select deadline_at into due from public.assessment_attempts where id=p_attempt_id and student_id=auth.uid() and status='in_progress' for update;
  if due is null then raise exception 'Attempt is unavailable'; end if;
  if now() >= due then raise exception 'Assessment deadline has passed'; end if;
  if not exists(select 1 from public.assessment_attempt_items where attempt_id=p_attempt_id and question_id=p_question_id) then raise exception 'Question is not part of this attempt'; end if;
  if p_response is not null and octet_length(p_response::text) > 20000 then raise exception 'Response is too large'; end if;
  if exists(select 1 from public.assessment_attempt_items i where i.attempt_id=p_attempt_id and i.question_id=p_question_id and i.question_type='multiple_select' and p_response is not null and (jsonb_typeof(p_response)<>'array' or exists(select 1 from jsonb_array_elements_text(p_response) as v(value) where not exists(select 1 from jsonb_array_elements(i.options) as o(value) where o.value->>'id'=v.value)))) then raise exception 'Select one or more valid options'; end if;
  if exists(select 1 from public.assessment_attempt_items i where i.attempt_id=p_attempt_id and i.question_id=p_question_id and i.question_type='true_false' and p_response is not null and jsonb_typeof(p_response)<>'boolean') then raise exception 'Answer format is invalid'; end if;
  if exists(select 1 from public.assessment_attempt_items i where i.attempt_id=p_attempt_id and i.question_id=p_question_id and i.question_type='multiple_choice' and p_response is not null and (jsonb_typeof(p_response)<>'string' or not exists(select 1 from jsonb_array_elements(i.options) as o(value) where o.value->>'id'=p_response#>>'{}'))) then raise exception 'Answer format is invalid'; end if;
  insert into public.assessment_attempt_responses(attempt_id,question_id,response,is_reviewed,saved_at) values(p_attempt_id,p_question_id,coalesce(p_response,'null'::jsonb),p_is_reviewed,now())
  on conflict(attempt_id,question_id) do update set response=excluded.response,is_reviewed=excluded.is_reviewed,saved_at=excluded.saved_at;
  return now();
end;
$$;

create or replace function public.submit_student_assessment(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assessment_attempts%rowtype; aut numeric(8,2); manual_needed boolean;
begin
  select * into a from public.assessment_attempts where id=p_attempt_id and student_id=auth.uid() for update;
  if not found then raise exception 'Attempt access denied'; end if;
  if a.status <> 'in_progress' then return jsonb_build_object('status',a.status,'submitted_at',a.submitted_at); end if;
  update public.assessment_attempt_responses r set auto_marks = case
    when i.question_type in ('multiple_choice','true_false') and r.response = k.correct_answer then i.marks
    when i.question_type = 'multiple_select' and (
      select coalesce(array_agg(v.value order by v.value),array[]::text[]) from jsonb_array_elements_text(r.response) as v(value)
    ) = (
      select coalesce(array_agg(v.value order by v.value),array[]::text[]) from jsonb_array_elements_text(k.correct_answer) as v(value)
    ) then i.marks
    when i.question_type in ('multiple_choice','multiple_select','true_false') then 0
    else null end
    from public.assessment_attempt_items i join public.assessment_attempt_keys k on k.attempt_id=i.attempt_id and k.question_id=i.question_id
    where r.attempt_id=p_attempt_id and r.question_id=i.question_id;
  select coalesce(sum(r.auto_marks),0), exists(select 1 from public.assessment_attempt_items i where i.attempt_id=p_attempt_id and i.question_type not in ('multiple_choice','multiple_select','true_false'))
    into aut,manual_needed from public.assessment_attempt_items i left join public.assessment_attempt_responses r on r.attempt_id=i.attempt_id and r.question_id=i.question_id where i.attempt_id=p_attempt_id;
  update public.assessment_attempts set auto_score=aut,submitted_at=least(now(),deadline_at),status=case when manual_needed then 'needs_marking' else 'submitted' end where id=p_attempt_id;
  insert into public.assessment_audit_events(assessment_id,attempt_id,actor_id,event_type) values(a.assessment_id,p_attempt_id,auth.uid(),'attempt_submitted');
  return jsonb_build_object('status',case when manual_needed then 'needs_marking' else 'submitted' end,'submitted_at',least(now(),a.deadline_at));
end;
$$;

create or replace function public.get_my_assessment_results(p_assessment_id uuid default null)
returns table(attempt_id uuid, assessment_id uuid, title text, unit_name text, assessment_type text, started_at timestamptz, submitted_at timestamptz, status text, score numeric, total_marks numeric, published_at timestamptz)
language sql security definer set search_path = public, pg_temp as $$
  select x.id,x.assessment_id,a.title,a.unit_name,a.assessment_type,x.started_at,x.submitted_at,x.status,
    case when a.results_published_at is not null then coalesce(x.auto_score,0) + coalesce(x.manual_score,0) else null end,
    a.total_marks,a.results_published_at
  from public.assessment_attempts x join public.assessments a on a.id=x.assessment_id
  where x.student_id=auth.uid() and (p_assessment_id is null or x.assessment_id=p_assessment_id)
  order by x.started_at desc;
$$;

revoke all on function public.save_assessment_question_key(uuid,jsonb,text), public.start_student_assessment(uuid), public.save_assessment_response(uuid,uuid,jsonb,boolean), public.submit_student_assessment(uuid), public.get_my_assessment_results(uuid) from public, anon;
grant execute on function public.save_assessment_question_key(uuid,jsonb,text), public.start_student_assessment(uuid), public.save_assessment_response(uuid,uuid,jsonb,boolean), public.submit_student_assessment(uuid), public.get_my_assessment_results(uuid) to authenticated;

-- Assessment items must use questions from the same institution and unit.
create or replace function public.validate_assessment_item_scope()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assessments%rowtype; q public.assessment_questions%rowtype;
begin
  select * into a from public.assessments where id = new.assessment_id;
  select * into q from public.assessment_questions where id = new.question_id;
  if a.id is null or q.id is null or a.institution_id <> q.institution_id or lower(trim(a.unit_name)) <> lower(trim(q.unit_name)) then
    raise exception 'Assessment question must match the assessment institution and unit';
  end if;
  return new;
end;
$$;
create trigger assessment_item_scope_check before insert or update on public.assessment_items
  for each row execute function public.validate_assessment_item_scope();
revoke all on function public.validate_assessment_item_scope() from public, anon, authenticated;

create or replace function public.publish_assessment(p_assessment_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assessments%rowtype;
begin
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found or a.created_by <> auth.uid() or a.status <> 'draft' then raise exception 'Assessment access denied'; end if;
  if a.closes_at is not null and a.closes_at <= now() then raise exception 'Closing time must be in the future'; end if;
  if not exists(select 1 from public.assessment_items where assessment_id=a.id) then raise exception 'Add questions before publishing'; end if;
  if exists(select 1 from public.assessment_items i join public.assessment_questions q on q.id=i.question_id left join public.assessment_question_keys k on k.question_id=q.id where i.assessment_id=a.id and q.question_type in ('multiple_choice','multiple_select','true_false') and k.question_id is null) then raise exception 'Objective questions require answer keys'; end if;
  update public.assessments set total_marks=(select coalesce(sum(marks),0) from public.assessment_items where assessment_id=a.id), status=case when opens_at is not null and opens_at>now() then 'scheduled' else 'published' end where id=a.id;
  insert into public.assessment_audit_events(assessment_id,actor_id,event_type) values(a.id,auth.uid(),'assessment_published');
end;
$$;

create or replace function public.grade_assessment_response(p_attempt_id uuid, p_question_id uuid, p_marks numeric, p_feedback text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assessments%rowtype; q public.assessment_attempt_items%rowtype; x public.assessment_attempts%rowtype;
begin
  select * into x from public.assessment_attempts where id=p_attempt_id for update;
  select * into a from public.assessments where id=x.assessment_id;
  if x.id is null or a.created_by <> auth.uid() or a.results_published_at is not null or x.status not in ('needs_marking','submitted','marked') then raise exception 'Assessment marking access denied'; end if;
  select * into q from public.assessment_attempt_items where attempt_id=p_attempt_id and question_id=p_question_id;
  if q.question_type not in ('short_answer','structured','essay','clinical_scenario') then raise exception 'This question is automatically marked'; end if;
  if p_marks < 0 or p_marks > q.marks then raise exception 'Mark is outside the question range'; end if;
  insert into public.assessment_attempt_responses(attempt_id,question_id,response,manual_marks,feedback)
  values(p_attempt_id,p_question_id,'null'::jsonb,p_marks,left(coalesce(p_feedback,''),12000))
  on conflict(attempt_id,question_id) do update set manual_marks=excluded.manual_marks,feedback=excluded.feedback;
  if not exists(select 1 from public.assessment_attempt_items i left join public.assessment_attempt_responses r on r.attempt_id=i.attempt_id and r.question_id=i.question_id where i.attempt_id=p_attempt_id and i.question_type in ('short_answer','structured','essay','clinical_scenario') and r.manual_marks is null) then
    update public.assessment_attempts set manual_score=(select coalesce(sum(manual_marks),0) from public.assessment_attempt_responses where attempt_id=p_attempt_id),feedback=(select string_agg(feedback, ' | ' order by saved_at) from public.assessment_attempt_responses where attempt_id=p_attempt_id and feedback is not null and feedback<>''),status='marked' where id=p_attempt_id;
  end if;
  insert into public.assessment_audit_events(assessment_id,attempt_id,actor_id,event_type,details) values(a.id,p_attempt_id,auth.uid(),'response_marked',jsonb_build_object('question_id',p_question_id));
end;
$$;

create or replace function public.publish_assessment_results(p_assessment_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assessments%rowtype;
begin
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found or a.created_by <> auth.uid() then raise exception 'Assessment access denied'; end if;
  if a.status not in ('published','scheduled','suspended','closed') then raise exception 'Assessment must be published before releasing results'; end if;
  if a.results_published_at is not null then raise exception 'Assessment results have already been released'; end if;
  if exists(select 1 from public.assessment_attempts where assessment_id=a.id and status in ('in_progress','needs_marking')) then raise exception 'All attempts must be submitted and marked first'; end if;
  update public.assessments set results_published_at=now() where id=a.id;
  update public.assessment_attempts set result_published_at=now() where assessment_id=a.id and status in ('submitted','marked');
  insert into public.assessment_audit_events(assessment_id,actor_id,event_type) values(a.id,auth.uid(),'results_published');
end;
$$;

revoke all on function public.publish_assessment(uuid), public.grade_assessment_response(uuid,uuid,numeric,text), public.publish_assessment_results(uuid) from public, anon;
grant execute on function public.publish_assessment(uuid), public.grade_assessment_response(uuid,uuid,numeric,text), public.publish_assessment_results(uuid) to authenticated;

-- Assessment publication and release fields are changed only by audited RPCs.
revoke update on public.assessments from authenticated;
grant update (institution_id, programme_id, learning_level_id, unit_name, study_year, semester, academic_year, title, assessment_type, instructions, opens_at, closes_at, duration_minutes, max_attempts, pass_marks, shuffle_questions, shuffle_options, reveal_answers) on public.assessments to authenticated;

-- Preserve role checks when a lecturer changes assessment scope.
drop policy if exists assessments_creator_update on public.assessments;
create policy assessments_creator_update on public.assessments for update to authenticated
using (created_by = auth.uid() and status='draft')
with check (created_by = auth.uid() and status='draft' and exists (
  select 1 from public.tutor_authorizations t where t.tutor_user_id = auth.uid()
    and t.institution_id = assessments.institution_id and t.status = 'active'
    and lower(trim(t.subject_name)) = lower(trim(assessments.unit_name))
    and (t.programme_id is null or t.programme_id=assessments.programme_id)
) and exists(select 1 from public.institution_programme_offerings o where o.institution_id=assessments.institution_id and o.programme_id=assessments.programme_id and o.status='active')
  and exists(select 1 from public.learning_levels l where l.id=assessments.learning_level_id and l.active));

-- Maintain assessment totals from their question set while drafts are editable.
create or replace function public.refresh_assessment_total_marks()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target uuid;
begin
  target := coalesce(new.assessment_id,old.assessment_id);
  update public.assessments set total_marks=(select coalesce(sum(marks),0) from public.assessment_items where assessment_id=target) where id=target;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;
create trigger assessment_items_refresh_total_marks after insert or update or delete on public.assessment_items
  for each row execute function public.refresh_assessment_total_marks();
revoke all on function public.refresh_assessment_total_marks() from public, anon, authenticated;

-- Allow lecturer-controlled suspend/close and audited reopening without granting direct status writes.
create or replace function public.set_assessment_status(p_assessment_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assessments%rowtype;
begin
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found or a.created_by <> auth.uid() then raise exception 'Assessment access denied'; end if;
  if p_status not in ('suspended','closed','published','scheduled') then raise exception 'Invalid status transition'; end if;
  if p_status='suspended' and a.status not in ('published','scheduled') then raise exception 'Only an open assessment can be suspended'; end if;
  if p_status='closed' and a.status not in ('draft','published','scheduled','suspended') then raise exception 'Assessment cannot be closed from its current status'; end if;
  if p_status in ('published','scheduled') and a.status <> 'suspended' then raise exception 'Only a suspended assessment can be resumed'; end if;
  if p_status in ('published','scheduled') and a.closes_at is not null and a.closes_at<=now() then raise exception 'Assessment closing time has passed'; end if;
  update public.assessments set status=case when p_status in ('published','scheduled') then case when opens_at is not null and opens_at>now() then 'scheduled' else 'published' end else p_status end where id=a.id;
  insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details) values(a.id,auth.uid(),'assessment_status_changed',jsonb_build_object('status',p_status));
end;
$$;
revoke all on function public.set_assessment_status(uuid,text) from public, anon;
grant execute on function public.set_assessment_status(uuid,text) to authenticated;

drop function if exists public.get_my_assessment_results(uuid);
create function public.get_my_assessment_results(p_assessment_id uuid default null)
returns table(attempt_id uuid, assessment_id uuid, title text, unit_name text, assessment_type text, started_at timestamptz, submitted_at timestamptz, status text, score numeric, total_marks numeric, passed boolean, feedback text, published_at timestamptz)
language sql security definer set search_path = public, pg_temp as $$
  select x.id,x.assessment_id,a.title,a.unit_name,a.assessment_type,x.started_at,x.submitted_at,x.status,
    case when a.results_published_at is not null then coalesce(x.auto_score,0)+coalesce(x.manual_score,0) else null end,
    a.total_marks,
    case when a.results_published_at is not null and a.pass_marks is not null then coalesce(x.auto_score,0)+coalesce(x.manual_score,0)>=a.pass_marks else null end,
    case when a.results_published_at is not null then x.feedback else null end,
    a.results_published_at
  from public.assessment_attempts x join public.assessments a on a.id=x.assessment_id
  where x.student_id=auth.uid() and (p_assessment_id is null or x.assessment_id=p_assessment_id)
  order by x.started_at desc;
$$;
revoke all on function public.get_my_assessment_results(uuid) from public, anon;
grant execute on function public.get_my_assessment_results(uuid) to authenticated;

-- Answer review is returned only after result publication and only when configured.
create or replace function public.get_published_assessment_review(p_attempt_id uuid)
returns table(question_id uuid, prompt text, response jsonb, correct_answer jsonb, explanation text, auto_marks numeric, manual_marks numeric)
language plpgsql security definer set search_path = public, pg_temp as $$
declare allowed boolean;
begin
  select a.results_published_at is not null and a.reveal_answers and x.student_id=auth.uid()
    into allowed from public.assessment_attempts x join public.assessments a on a.id=x.assessment_id where x.id=p_attempt_id;
  if coalesce(allowed,false) is not true then raise exception 'Assessment review is not available'; end if;
  return query select i.question_id,i.prompt,r.response,k.correct_answer,k.explanation,r.auto_marks,r.manual_marks
    from public.assessment_attempt_items i
    join public.assessment_attempt_keys k on k.attempt_id=i.attempt_id and k.question_id=i.question_id
    left join public.assessment_attempt_responses r on r.attempt_id=i.attempt_id and r.question_id=i.question_id
    where i.attempt_id=p_attempt_id order by i.position;
end;
$$;
revoke all on function public.get_published_assessment_review(uuid) from public, anon;
grant execute on function public.get_published_assessment_review(uuid) to authenticated;
