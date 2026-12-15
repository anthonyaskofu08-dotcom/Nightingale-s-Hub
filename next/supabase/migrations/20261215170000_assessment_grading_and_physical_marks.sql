-- Physical marks entry, HOD publication and institution grading snapshots.
alter table public.assessments
  add column if not exists delivery_mode text not null default 'online'
    check (delivery_mode in ('online','physical')),
  add column if not exists weighting_percentage numeric(5,2)
    check (weighting_percentage is null or weighting_percentage between 0 and 100);

alter table public.assessment_attempts
  add column if not exists result_status text not null default 'present'
    check (result_status in ('present','absent','exempt','incomplete')),
  add column if not exists grade_scheme_id uuid references public.institution_grading_schemes(id) on delete restrict,
  add column if not exists grade_percentage numeric(5,2),
  add column if not exists grade_label text,
  add column if not exists grade_classification text,
  add column if not exists grade_outcome text check (grade_outcome is null or grade_outcome in ('pass','fail'));

create index if not exists assessment_attempt_grade_scheme_idx
  on public.assessment_attempts(grade_scheme_id) where grade_scheme_id is not null;

-- Physical assessments are created from a tutor's allocated unit and the enrolled roster.
create or replace function public.create_physical_assessment(
  p_unit_offering_id uuid,
  p_title text,
  p_assessment_type text,
  p_maximum_marks numeric,
  p_weighting_percentage numeric default null
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  o public.institution_unit_offerings%rowtype;
  v_assessment_id uuid;
  v_actor uuid := auth.uid();
  v_students integer;
begin
  if v_actor is null then raise exception 'Sign in is required'; end if;
  select * into o from public.institution_unit_offerings where id=p_unit_offering_id and status='active';
  if not found or not exists (
    select 1 from public.lecturer_unit_allocations la
    where la.lecturer_id=v_actor and la.unit_offering_id=o.id
      and la.institution_id=o.institution_id and la.status='active'
  ) then raise exception 'You are not allocated to this unit and class'; end if;
  if not (
    public.is_active_academic_member(v_actor,o.institution_id,'tutor')
    or public.is_active_academic_member(v_actor,o.institution_id,'lecturer')
  ) then raise exception 'Active teaching access is required'; end if;
  if length(trim(coalesce(p_title,''))) not between 2 and 200 then raise exception 'Enter an assessment title'; end if;
  if p_assessment_type not in ('cat','examination') then raise exception 'Choose CAT or examination'; end if;
  if p_maximum_marks is null or p_maximum_marks<=0 or p_maximum_marks>10000 then raise exception 'Maximum marks must be greater than zero'; end if;
  if p_weighting_percentage is not null and (p_weighting_percentage<=0 or p_weighting_percentage>100) then raise exception 'Weighting must be between 0 and 100'; end if;

  select count(*) into v_students from public.student_unit_enrolments
  where unit_offering_id=o.id and institution_id=o.institution_id and status='enrolled';
  if v_students=0 then raise exception 'There are no enrolled students in this class'; end if;

  insert into public.assessments(
    institution_id,programme_id,learning_level_id,created_by,unit_offering_id,unit_name,
    study_year,semester,academic_year,title,assessment_type,duration_minutes,max_attempts,
    total_marks,delivery_mode,weighting_percentage,status
  ) values (
    o.institution_id,o.programme_id,o.learning_level_id,v_actor,o.id,
    (select name from public.academic_units where id=o.academic_unit_id),
    o.year_of_study::text,
    (select semester from public.institution_academic_terms where id=o.academic_term_id),
    (select academic_year from public.institution_academic_terms where id=o.academic_term_id),
    trim(p_title),p_assessment_type,60,1,p_maximum_marks,'physical',p_weighting_percentage,'closed'
  ) returning id into v_assessment_id;

  insert into public.assessment_attempts(
    assessment_id,student_id,attempt_number,started_at,deadline_at,status,auto_score
  )
  select v_assessment_id,se.student_id,1,now(),now(),'needs_marking',0
  from public.student_unit_enrolments se
  where se.unit_offering_id=o.id and se.institution_id=o.institution_id and se.status='enrolled';

  insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details)
  values(v_assessment_id,v_actor,'physical_assessment_created',jsonb_build_object('unit_offering_id',o.id,'students',v_students,'maximum_marks',p_maximum_marks));

  return v_assessment_id;
end;
$$;

revoke all on function public.create_physical_assessment(uuid,text,text,numeric,numeric) from public,anon;
grant execute on function public.create_physical_assessment(uuid,text,text,numeric,numeric) to authenticated;
-- Lecturer-owned RLS rows only; these columns let a tutor reopen their own physical mark sheet.
grant select (student_id,manual_score,result_status,feedback) on public.assessment_attempts to authenticated;

create or replace function public.save_physical_assessment_marks(
  p_assessment_id uuid,
  p_marks jsonb
) returns void
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  a public.assessments%rowtype;
  v_actor uuid := auth.uid();
  v_expected integer;
  v_received integer;
begin
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found or a.delivery_mode<>'physical' or a.created_by<>v_actor or a.results_published_at is not null then
    raise exception 'Physical assessment access denied';
  end if;
  if not exists (
    select 1 from public.lecturer_unit_allocations la
    where la.lecturer_id=v_actor and la.unit_offering_id=a.unit_offering_id
      and la.institution_id=a.institution_id and la.status='active'
  ) or not (
    public.is_active_academic_member(v_actor,a.institution_id,'tutor')
    or public.is_active_academic_member(v_actor,a.institution_id,'lecturer')
  ) then raise exception 'Your active teaching allocation is required'; end if;
  if p_marks is null or jsonb_typeof(p_marks)<>'array' then raise exception 'Marks must be supplied as a list'; end if;

  select count(*) into v_expected from public.assessment_attempts where assessment_id=a.id;
  select count(*) into v_received from jsonb_to_recordset(p_marks) as m(
    student_id uuid, marks numeric, result_status text, feedback text
  );
  if v_received<>v_expected then raise exception 'Include every student in the allocated class roster'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_marks) as m(
      student_id uuid, marks numeric, result_status text, feedback text
    )
    where student_id is null or result_status not in ('present','absent','exempt','incomplete')
      or (result_status='present' and (marks is null or marks<0 or marks>a.total_marks))
      or (result_status<>'present' and marks is not null and marks<0)
  ) then raise exception 'One or more marks or result statuses are invalid'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_marks) as m(
      student_id uuid, marks numeric, result_status text, feedback text
    )
    group by student_id having count(*)>1
  ) then raise exception 'The import contains duplicate students'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_marks) as m(
      student_id uuid, marks numeric, result_status text, feedback text
    )
    where not exists(select 1 from public.assessment_attempts x where x.assessment_id=a.id and x.student_id=m.student_id)
  ) then raise exception 'The marks list contains a student outside this class'; end if;

  update public.assessment_attempts x
  set manual_score=case when m.result_status='present' then m.marks when m.result_status='absent' then 0 else null end,
      result_status=m.result_status,
      feedback=left(coalesce(m.feedback,''),4000),
      submitted_at=case when m.result_status='incomplete' then null else coalesce(x.submitted_at,now()) end,
      status=case when m.result_status='incomplete' then 'needs_marking' else 'marked' end
  from jsonb_to_recordset(p_marks) as m(
    student_id uuid, marks numeric, result_status text, feedback text
  )
  where x.assessment_id=a.id and x.student_id=m.student_id;

  insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details)
  values(a.id,v_actor,'physical_marks_saved',jsonb_build_object('students',v_received,'incomplete',(
    select count(*) from public.assessment_attempts where assessment_id=a.id and status='needs_marking'
  )));
end;
$$;

revoke all on function public.save_physical_assessment_marks(uuid,jsonb) from public,anon;
grant execute on function public.save_physical_assessment_marks(uuid,jsonb) to authenticated;

-- HOD queue is scoped to the programme assigned in the existing school staff delegation record.
create or replace function public.list_hod_pending_assessments(p_institution_id uuid)
returns table(
  assessment_id uuid,
  title text,
  unit_name text,
  assessment_type text,
  delivery_mode text,
  programme_id uuid,
  programme_name text,
  academic_year text,
  semester text,
  total_marks numeric,
  student_count bigint,
  submitted_at timestamptz
)
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.institution_staff_access h
    join public.institution_memberships m on m.user_id=h.user_id and m.institution_id=h.institution_id and m.status='active'
    where h.user_id=auth.uid() and h.institution_id=p_institution_id
      and h.access_profile='head_of_department' and h.status='active'
      and (h.programme_id is null or h.programme_id in (
        select a.programme_id from public.assessments a where a.institution_id=p_institution_id
      ))
  ) then raise exception 'Head of department access is required'; end if;

  return query
  select a.id,a.title,a.unit_name,a.assessment_type,a.delivery_mode,a.programme_id,p.name,
    a.academic_year,a.semester,a.total_marks,count(x.id),max(x.created_at)
  from public.assessments a
  join public.programmes p on p.id=a.programme_id
  join public.assessment_attempts x on x.assessment_id=a.id
  where a.institution_id=p_institution_id
    and a.results_published_at is null
    and a.status in ('published','scheduled','suspended','closed')
    and (a.delivery_mode<>'physical' or not exists(
      select 1 from public.assessment_attempts incomplete
      where incomplete.assessment_id=a.id and incomplete.status in ('in_progress','needs_marking')
    ))
    and exists (
      select 1 from public.institution_staff_access h
      where h.user_id=auth.uid() and h.institution_id=a.institution_id
        and h.access_profile='head_of_department' and h.status='active'
        and (h.programme_id is null or h.programme_id=a.programme_id)
    )
  group by a.id,p.name
  order by max(x.created_at) desc;
end;
$$;

revoke all on function public.list_hod_pending_assessments(uuid) from public,anon;
grant execute on function public.list_hod_pending_assessments(uuid) to authenticated;


create or replace function public.get_hod_assessment_marks(p_assessment_id uuid)
returns table(admission_number text,student_name text,marks numeric,maximum_marks numeric,result_status text,feedback text)
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $
declare a public.assessments%rowtype;
begin
  select * into a from public.assessments where id=p_assessment_id;
  if not found or not exists (
    select 1 from public.institution_staff_access h
    join public.institution_memberships m on m.user_id=h.user_id and m.institution_id=h.institution_id and m.status='active'
    where h.user_id=auth.uid() and h.institution_id=a.institution_id
      and h.access_profile='head_of_department' and h.status='active'
      and (h.programme_id is null or h.programme_id=a.programme_id)
  ) then raise exception 'Head of department access is required'; end if;
  return query
  select ir.identifier,
    coalesce(nullif(trim(ir.current_data->>'full_name'),''),nullif(trim(concat_ws(' ',ir.current_data->>'first_name',ir.current_data->>'middle_name',ir.current_data->>'last_name')),''),ir.identifier),
    case when x.result_status in ('exempt','incomplete') then null else coalesce(x.auto_score,0)+coalesce(x.manual_score,0) end,
    a.total_marks,x.result_status,x.feedback
  from public.assessment_attempts x
  left join public.institutional_records ir on ir.account_user_id=x.student_id and ir.institution_id=a.institution_id and ir.account_type='student'
  where x.assessment_id=a.id
  order by ir.identifier;
end;
$;
revoke all on function public.get_hod_assessment_marks(uuid) from public,anon;
grant execute on function public.get_hod_assessment_marks(uuid) to authenticated;

-- Only the assigned HOD (not the tutor who entered marks) can publish results.
create or replace function public.publish_assessment_results(p_assessment_id uuid)
returns void
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  a public.assessments%rowtype;
  s public.institution_grading_schemes%rowtype;
  x record;
  v_raw_percentage numeric(8,4);
  v_percentage numeric(8,2);
  v_score numeric(8,2);
  v_band public.institution_grading_bands%rowtype;
begin
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found or a.results_published_at is not null then raise exception 'Assessment is unavailable or already published'; end if;
  if not exists (
    select 1 from public.institution_staff_access h
    join public.institution_memberships m on m.user_id=h.user_id and m.institution_id=h.institution_id and m.status='active'
    where h.user_id=auth.uid() and h.institution_id=a.institution_id
      and h.access_profile='head_of_department' and h.status='active'
      and (h.programme_id is null or h.programme_id=a.programme_id)
  ) then raise exception 'Only the assigned head of department can publish these results'; end if;
  if a.status not in ('published','scheduled','suspended','closed') then raise exception 'Assessment must be closed before results can be published'; end if;
  if exists(select 1 from public.assessment_attempts where assessment_id=a.id and status in ('in_progress','needs_marking')) then
    raise exception 'All students must have complete marks before publication';
  end if;
  select * into s from public.institution_grading_schemes g
  where g.institution_id=a.institution_id
    and (g.programme_id is null or g.programme_id=a.programme_id)
    and (g.learning_level_id is null or g.learning_level_id=a.learning_level_id)
    and g.effective_from<=current_date
  order by (g.learning_level_id is not null) desc,(g.programme_id is not null) desc,g.effective_from desc,g.version desc
  limit 1;
  if not found then raise exception 'This school has no effective grading scheme for this programme and learning level'; end if;

  for x in
    select id,student_id,coalesce(auto_score,0)+coalesce(manual_score,0) as total_score,result_status
    from public.assessment_attempts where assessment_id=a.id
  loop
    if x.result_status in ('present','absent') then
      v_score:=coalesce(x.total_score,0);
      if a.total_marks<=0 then raise exception 'Assessment maximum marks must be greater than zero'; end if;
      v_raw_percentage:=least(100,greatest(0,v_score/a.total_marks*100));
      v_percentage:=case s.rounding_mode
        when 'whole_number' then round(v_raw_percentage,0)
        when 'one_decimal' then round(v_raw_percentage,1)
        else round(v_raw_percentage,2) end;
      select * into v_band from public.institution_grading_bands b
      where b.scheme_id=s.id and v_percentage between b.minimum_percentage and b.maximum_percentage
      order by b.sort_order limit 1;
      if not found then raise exception 'No grade band matches student % under the current grading scheme',x.student_id; end if;
      update public.assessment_attempts set grade_scheme_id=s.id,grade_percentage=v_percentage,
        grade_label=case when x.result_status='absent' then 'Absent' else v_band.grade_label end,
        grade_classification=case when x.result_status='absent' then 'Absent' else v_band.classification end,
        grade_outcome=case when x.result_status='absent' then 'fail' else v_band.outcome end
      where id=x.id;
    else
      update public.assessment_attempts set grade_scheme_id=s.id,grade_percentage=null,
        grade_label=case when x.result_status='exempt' then 'Exempt' else 'Incomplete' end,
        grade_classification=null,grade_outcome=null where id=x.id;
    end if;
  end loop;

  update public.assessments set results_published_at=now() where id=a.id;
  update public.assessment_attempts set result_published_at=now() where assessment_id=a.id and status in ('submitted','marked');
  insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details)
  values(a.id,auth.uid(),'results_published',jsonb_build_object('grading_scheme_id',s.id,'grading_scheme_version',s.version));
end;
$$;

revoke all on function public.publish_assessment_results(uuid) from public,anon;
grant execute on function public.publish_assessment_results(uuid) to authenticated;

-- Student-only result RPC includes the immutable grade snapshot.
drop function if exists public.get_my_assessment_results(uuid);
create function public.get_my_assessment_results(p_assessment_id uuid default null)
returns table(
  attempt_id uuid, assessment_id uuid, unit_offering_id uuid, title text, unit_name text,
  assessment_type text, started_at timestamptz, submitted_at timestamptz, status text,
  score numeric, total_marks numeric, passed boolean, feedback text, published_at timestamptz,
  result_status text, grade_percentage numeric, grade_label text, grade_classification text,
  grade_outcome text, grading_scheme_id uuid, grading_scheme_version integer
)
language sql security definer set search_path = pg_catalog, public, auth as $$
  select x.id,x.assessment_id,a.unit_offering_id,a.title,a.unit_name,a.assessment_type,
    x.started_at,x.submitted_at,x.status,
    case when a.results_published_at is not null and x.result_status not in ('exempt','incomplete') then coalesce(x.auto_score,0)+coalesce(x.manual_score,0) else null end,
    a.total_marks,
    case when a.results_published_at is not null then x.grade_outcome='pass' else null end,
    case when a.results_published_at is not null then x.feedback else null end,
    a.results_published_at,
    case when a.results_published_at is not null then x.result_status else null end,
    case when a.results_published_at is not null then x.grade_percentage else null end,
    case when a.results_published_at is not null then x.grade_label else null end,
    case when a.results_published_at is not null then x.grade_classification else null end,
    case when a.results_published_at is not null then x.grade_outcome else null end,
    case when a.results_published_at is not null then x.grade_scheme_id else null end,
    case when a.results_published_at is not null then g.version else null end
  from public.assessment_attempts x
  join public.assessments a on a.id=x.assessment_id
  left join public.institution_grading_schemes g on g.id=x.grade_scheme_id
  where x.student_id=auth.uid() and (p_assessment_id is null or x.assessment_id=p_assessment_id)
  order by x.started_at desc;
$$;
revoke all on function public.get_my_assessment_results(uuid) from public,anon;
grant execute on function public.get_my_assessment_results(uuid) to authenticated;

-- Let the institution administrator scope an HOD delegation to one programme.
create or replace function public.set_institution_hod_programme_scope(
  p_institution_id uuid,
  p_user_id uuid,
  p_programme_id uuid
) returns void
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the institution administrator can assign HOD programme scope';
  end if;
  if not exists (
    select 1 from public.institution_staff_access h
    where h.institution_id=p_institution_id and h.user_id=p_user_id
      and h.access_profile='head_of_department' and h.status='active'
  ) then raise exception 'Assign the head of department responsibility before setting its programme'; end if;
  if not exists (
    select 1 from public.institution_programme_offerings o
    where o.institution_id=p_institution_id and o.programme_id=p_programme_id and o.status='active'
  ) then raise exception 'Choose an active programme offered by this institution'; end if;
  update public.institution_staff_access
  set programme_id=p_programme_id,updated_at=now()
  where institution_id=p_institution_id and user_id=p_user_id
    and access_profile='head_of_department' and status='active';
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(v_actor,p_institution_id,'institution.hod_programme_scope_assigned',
    'institution_staff_access',p_user_id::text,jsonb_build_object('programme_id',p_programme_id));
end;
$$;
revoke all on function public.set_institution_hod_programme_scope(uuid,uuid,uuid) from public,anon;
grant execute on function public.set_institution_hod_programme_scope(uuid,uuid,uuid) to authenticated;

-- Grant HOD access and programme scope atomically so a failed scope update
-- can never leave a newly granted school-wide HOD role behind.
create or replace function public.grant_institution_hod_programme(
  p_institution_id uuid,
  p_user_id uuid,
  p_programme_id uuid,
  p_role_title text default 'Head of Department'
) returns void
language plpgsql security definer
set search_path = pg_catalog, public, auth, private
as $$
begin
  if auth.uid() is null or not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the institution administrator can appoint a head of department';
  end if;
  if not exists (
    select 1 from public.institution_programme_offerings o
    where o.institution_id=p_institution_id and o.programme_id=p_programme_id and o.status='active'
  ) then raise exception 'Choose an active programme offered by this institution'; end if;
  perform private.manage_institution_staff_access(
    'grant',p_institution_id,p_user_id,'head_of_department',
    coalesce(nullif(trim(p_role_title),''),'Head of Department'),null
  );
  update public.institution_staff_access
  set programme_id=p_programme_id,updated_at=now()
  where institution_id=p_institution_id and user_id=p_user_id
    and access_profile='head_of_department' and status='active';
  if not found then raise exception 'The HOD responsibility could not be scoped to the selected programme'; end if;
end;
$$;
revoke all on function public.grant_institution_hod_programme(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.grant_institution_hod_programme(uuid,uuid,uuid,text) to authenticated;

