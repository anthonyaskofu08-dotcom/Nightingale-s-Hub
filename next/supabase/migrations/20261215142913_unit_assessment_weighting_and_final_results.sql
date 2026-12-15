-- Institution-configurable assessment weighting and final unit result snapshots.
-- Individual CAT/exam marks remain independently approved and published by the HOD.

create table if not exists public.institution_unit_assessment_plans (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  unit_offering_id uuid not null references public.institution_unit_offerings(id) on delete restrict,
  version integer not null check (version > 0),
  status text not null default 'active' check (status in ('active','superseded')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (unit_offering_id, version),
  unique (id, institution_id, unit_offering_id)
);

create unique index if not exists institution_unit_assessment_plans_one_active
  on public.institution_unit_assessment_plans(unit_offering_id) where status='active';

create table if not exists public.institution_unit_assessment_components (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.institution_unit_assessment_plans(id) on delete restrict,
  component_name text not null check (length(trim(component_name)) between 2 and 100),
  component_type text not null check (component_type in ('cat','practical','examination','other')),
  weighting_percentage numeric(5,2) not null check (weighting_percentage > 0 and weighting_percentage <= 100),
  maximum_marks numeric(8,2) not null check (maximum_marks > 0),
  is_required boolean not null default true,
  sort_order integer not null check (sort_order >= 0),
  unique (plan_id, sort_order),
  unique (id, plan_id)
);

alter table public.assessments
  add column if not exists assessment_component_id uuid
    references public.institution_unit_assessment_components(id) on delete restrict;

create unique index if not exists assessments_component_idx
  on public.assessments(assessment_component_id) where assessment_component_id is not null;

create table if not exists public.student_unit_result_snapshots (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  unit_offering_id uuid not null references public.institution_unit_offerings(id) on delete restrict,
  student_id uuid not null references auth.users(id) on delete restrict,
  assessment_plan_id uuid not null references public.institution_unit_assessment_plans(id) on delete restrict,
  plan_version integer not null,
  weighted_percentage numeric(6,2) not null check (weighted_percentage between 0 and 100),
  grade_scheme_id uuid not null references public.institution_grading_schemes(id) on delete restrict,
  grading_scheme_version integer not null,
  grade_label text not null,
  classification text,
  outcome text not null check (outcome in ('pass','fail')),
  component_results jsonb not null,
  published_by uuid not null references auth.users(id) on delete restrict,
  published_at timestamptz not null default now(),
  unique (unit_offering_id, student_id, assessment_plan_id)
);

create index if not exists student_unit_results_owner_idx
  on public.student_unit_result_snapshots(student_id, published_at desc);

alter table public.institution_unit_assessment_plans enable row level security;
alter table public.institution_unit_assessment_components enable row level security;
alter table public.student_unit_result_snapshots enable row level security;

drop policy if exists institution_unit_assessment_plans_admin_read on public.institution_unit_assessment_plans;
create policy institution_unit_assessment_plans_admin_read
  on public.institution_unit_assessment_plans for select to authenticated
  using (public.is_active_institution_admin(institution_id) or public.is_global_admin());

drop policy if exists institution_unit_assessment_components_admin_read on public.institution_unit_assessment_components;
create policy institution_unit_assessment_components_admin_read
  on public.institution_unit_assessment_components for select to authenticated
  using (exists (
    select 1 from public.institution_unit_assessment_plans p
    where p.id=plan_id and (public.is_active_institution_admin(p.institution_id) or public.is_global_admin())
  ));

drop policy if exists institution_unit_assessment_plans_teaching_read on public.institution_unit_assessment_plans;
create policy institution_unit_assessment_plans_teaching_read
  on public.institution_unit_assessment_plans for select to authenticated
  using (exists (
    select 1 from public.lecturer_unit_allocations la
    where la.unit_offering_id=institution_unit_assessment_plans.unit_offering_id
      and la.institution_id=institution_unit_assessment_plans.institution_id
      and la.lecturer_id=auth.uid() and la.status='active'
      and (public.is_active_academic_member(auth.uid(),la.institution_id,'tutor')
        or public.is_active_academic_member(auth.uid(),la.institution_id,'lecturer'))
  ));

drop policy if exists institution_unit_assessment_components_teaching_read on public.institution_unit_assessment_components;
create policy institution_unit_assessment_components_teaching_read
  on public.institution_unit_assessment_components for select to authenticated
  using (exists (
    select 1 from public.institution_unit_assessment_plans p
    join public.lecturer_unit_allocations la on la.unit_offering_id=p.unit_offering_id
      and la.institution_id=p.institution_id and la.lecturer_id=auth.uid() and la.status='active'
    where p.id=institution_unit_assessment_components.plan_id
      and (public.is_active_academic_member(auth.uid(),p.institution_id,'tutor')
        or public.is_active_academic_member(auth.uid(),p.institution_id,'lecturer'))
  ));

drop policy if exists student_unit_results_owner_read on public.student_unit_result_snapshots;
create policy student_unit_results_owner_read
  on public.student_unit_result_snapshots for select to authenticated
  using (student_id=auth.uid());

revoke all on public.institution_unit_assessment_plans,
  public.institution_unit_assessment_components,
  public.student_unit_result_snapshots from anon, authenticated;
grant select on public.institution_unit_assessment_plans,
  public.institution_unit_assessment_components,
  public.student_unit_result_snapshots to authenticated;

create or replace function public.save_unit_assessment_plan(
  p_institution_id uuid,
  p_unit_offering_id uuid,
  p_components jsonb
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_actor uuid := auth.uid();
  v_plan_id uuid;
  v_version integer;
  v_total numeric(7,2);
  v_count integer;
begin
  if v_actor is null or not (
    public.is_active_institution_admin(p_institution_id) or public.is_global_admin()
  ) then raise exception 'Institution administrator access is required'; end if;
  if not exists (
    select 1 from public.institution_unit_offerings o
    where o.id=p_unit_offering_id and o.institution_id=p_institution_id and o.status='active'
  ) then raise exception 'Choose an active unit offering belonging to this institution'; end if;
  if p_components is null or jsonb_typeof(p_components)<>'array' or jsonb_array_length(p_components)=0 then
    raise exception 'Add at least one assessment component';
  end if;
  select count(*),sum(weighting_percentage)
    into v_count,v_total
  from jsonb_to_recordset(p_components) as c(
    component_name text, component_type text, weighting_percentage numeric,
    maximum_marks numeric, is_required boolean, sort_order integer
  );
  if v_count=0 or abs(v_total-100)>0.001 then
    raise exception 'Assessment component weightings must total exactly 100 percent';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_components) as c(
      component_name text, component_type text, weighting_percentage numeric,
      maximum_marks numeric, is_required boolean, sort_order integer
    )
    where length(trim(coalesce(component_name,''))) not between 2 and 100
      or component_type not in ('cat','practical','examination','other')
      or weighting_percentage is null or weighting_percentage<=0 or weighting_percentage>100
      or maximum_marks is null or maximum_marks<=0
      or sort_order is null or sort_order<0 or is_required is distinct from true
  ) then raise exception 'One or more assessment components contain invalid values'; end if;
  if exists (
    select lower(trim(component_name)) from jsonb_to_recordset(p_components) as c(
      component_name text, component_type text, weighting_percentage numeric,
      maximum_marks numeric, is_required boolean, sort_order integer
    ) group by lower(trim(component_name)) having count(*)>1
  ) then raise exception 'Assessment component names must be unique within a plan'; end if;

  if exists (
    select 1 from public.institution_unit_assessment_plans p
    join public.institution_unit_assessment_components c on c.plan_id=p.id
    join public.assessments a on a.assessment_component_id=c.id
    where p.unit_offering_id=p_unit_offering_id and p.status='active'
      and a.results_published_at is null
  ) then raise exception 'Complete or resolve all assessments under the current plan before replacing its weighting'; end if;
  if exists (
    select 1 from public.institution_unit_assessment_plans p
    join public.institution_unit_assessment_components c on c.plan_id=p.id
    join public.assessments a on a.assessment_component_id=c.id
    join public.student_unit_enrolments se on se.unit_offering_id=p_unit_offering_id
      and se.institution_id=p_institution_id and se.status='enrolled'
    where p.unit_offering_id=p_unit_offering_id and p.status='active'
      and a.results_published_at is not null
      and not exists (
        select 1 from public.student_unit_result_snapshots r
        where r.assessment_plan_id=p.id and r.student_id=se.student_id
      )
  ) then raise exception 'Calculate and publish the current final unit results before replacing this assessment plan'; end if;

  select coalesce(max(version),0)+1 into v_version
  from public.institution_unit_assessment_plans where unit_offering_id=p_unit_offering_id;
  update public.institution_unit_assessment_plans set status='superseded'
    where unit_offering_id=p_unit_offering_id and status='active';
  insert into public.institution_unit_assessment_plans(
    institution_id,unit_offering_id,version,status,created_by
  ) values(p_institution_id,p_unit_offering_id,v_version,'active',v_actor)
  returning id into v_plan_id;

  insert into public.institution_unit_assessment_components(
    plan_id,component_name,component_type,weighting_percentage,maximum_marks,is_required,sort_order
  )
  select v_plan_id,c.component_name,c.component_type,c.weighting_percentage,
    c.maximum_marks,c.is_required,c.sort_order
  from jsonb_to_recordset(p_components) as c(
    component_name text, component_type text, weighting_percentage numeric,
    maximum_marks numeric, is_required boolean, sort_order integer
  ) order by c.sort_order;
  return v_plan_id;
end;
$$;
revoke all on function public.save_unit_assessment_plan(uuid,uuid,jsonb) from public,anon;
grant execute on function public.save_unit_assessment_plan(uuid,uuid,jsonb) to authenticated;

create or replace function public.create_physical_assessment_for_component(
  p_unit_offering_id uuid,
  p_title text,
  p_assessment_type text,
  p_maximum_marks numeric,
  p_component_id uuid
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$declare
  o public.institution_unit_offerings%rowtype;
  c public.institution_unit_assessment_components%rowtype;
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
  select * into c from public.institution_unit_assessment_components
  where id=p_component_id and exists (
    select 1 from public.institution_unit_assessment_plans p
    where p.id=plan_id and p.unit_offering_id=o.id and p.institution_id=o.institution_id and p.status='active'
  );
  if not found then raise exception 'Choose a component from the active institution plan'; end if;
  if length(trim(coalesce(p_title,''))) not between 2 and 200 then raise exception 'Enter an assessment title'; end if;
  if p_assessment_type not in ('cat','examination') or p_assessment_type<>c.component_type then
    raise exception 'Assessment type must match the selected plan component';
  end if;
  if p_maximum_marks is null or p_maximum_marks<=0 or p_maximum_marks>10000 or p_maximum_marks<>c.maximum_marks then
    raise exception 'Maximum marks must match the selected plan component';
  end if;

  select count(*) into v_students from public.student_unit_enrolments
  where unit_offering_id=o.id and institution_id=o.institution_id and status='enrolled';
  if v_students=0 then raise exception 'There are no enrolled students in this class'; end if;

  insert into public.assessments(
    institution_id,programme_id,learning_level_id,created_by,unit_offering_id,unit_name,
    study_year,semester,academic_year,title,assessment_type,duration_minutes,max_attempts,
    total_marks,delivery_mode,weighting_percentage,assessment_component_id,status
  ) values (
    o.institution_id,o.programme_id,o.learning_level_id,v_actor,o.id,
    (select name from public.academic_units where id=o.academic_unit_id),
    o.year_of_study::text,
    (select semester from public.institution_academic_terms where id=o.academic_term_id),
    (select academic_year from public.institution_academic_terms where id=o.academic_term_id),
    trim(p_title),p_assessment_type,60,1,p_maximum_marks,'physical',null,p_component_id,'closed'
  ) returning id into v_assessment_id;

  insert into public.assessment_attempts(
    assessment_id,student_id,attempt_number,started_at,deadline_at,status,auto_score
  )
  select v_assessment_id,se.student_id,1,now(),now(),'needs_marking',0
  from public.student_unit_enrolments se
  where se.unit_offering_id=o.id and se.institution_id=o.institution_id and se.status='enrolled';

  insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details)
  values(v_assessment_id,v_actor,'physical_assessment_created',jsonb_build_object(
    'unit_offering_id',o.id,'students',v_students,'maximum_marks',p_maximum_marks,'component_id',p_component_id
  ));
  return v_assessment_id;
end;
$$;
revoke all on function public.create_physical_assessment_for_component(uuid,text,text,numeric,uuid) from public,anon;
grant execute on function public.create_physical_assessment_for_component(uuid,text,text,numeric,uuid) to authenticated;

create or replace function public.assign_assessment_component(
  p_assessment_id uuid,
  p_component_id uuid
) returns void
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  a public.assessments%rowtype;
  c public.institution_unit_assessment_components%rowtype;
begin
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found or a.created_by<>auth.uid() or a.results_published_at is not null then
    raise exception 'You cannot change this assessment component';
  end if;
  select * into c from public.institution_unit_assessment_components
  where id=p_component_id;
  if not found or not exists (
    select 1 from public.institution_unit_assessment_plans p
    where p.id=c.plan_id and p.unit_offering_id=a.unit_offering_id and p.institution_id=a.institution_id
      and p.status='active'
  ) then raise exception 'Choose a component from the active plan for this unit and class'; end if;
  if not exists (
    select 1 from public.lecturer_unit_allocations la
    where la.lecturer_id=auth.uid() and la.unit_offering_id=a.unit_offering_id
      and la.institution_id=a.institution_id and la.status='active'
  ) then raise exception 'Your active teaching allocation is required'; end if;
  if a.assessment_type<>c.component_type then
    raise exception 'Assessment type must match the institution-approved component';
  end if;
  if a.status<>'draft' and a.total_marks<>c.maximum_marks then
    raise exception 'Maximum marks must match the institution-approved component';
  end if;
  update public.assessments set assessment_component_id=p_component_id where id=a.id;
end;
$$;
revoke all on function public.assign_assessment_component(uuid,uuid) from public,anon;
grant execute on function public.assign_assessment_component(uuid,uuid) to authenticated;

create or replace function public.validate_assessment_component_before_publish()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$declare c public.institution_unit_assessment_components%rowtype;
begin
  if new.status='published' and old.status is distinct from new.status and new.assessment_component_id is not null then
    select * into c from public.institution_unit_assessment_components where id=new.assessment_component_id;
    if not found or c.component_type<>new.assessment_type or c.maximum_marks<>new.total_marks then
      raise exception 'Published assessment type and maximum marks must match its approved unit assessment component';
    end if;
    if not exists (
      select 1 from public.institution_unit_assessment_plans p
      where p.id=c.plan_id and p.unit_offering_id=new.unit_offering_id
        and p.institution_id=new.institution_id and p.status='active'
    ) then raise exception 'Assessment component must belong to the active plan for this unit'; end if;
  end if;
  return new;
end;
$$;

drop trigger if exists validate_assessment_component_before_publish on public.assessments;
create trigger validate_assessment_component_before_publish
before update of status on public.assessments
for each row execute function public.validate_assessment_component_before_publish();

create or replace function public.calculate_unit_results(p_unit_offering_id uuid)
returns integer
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_actor uuid := auth.uid();
  v_plan public.institution_unit_assessment_plans%rowtype;
  v_offering public.institution_unit_offerings%rowtype;
  v_scheme public.institution_grading_schemes%rowtype;
  v_student record;
  v_component record;
  v_band public.institution_grading_bands%rowtype;
  v_weighted numeric(10,4);
  v_rounded numeric(6,2);
  v_component_score numeric(10,4);
  v_result_status text;
  v_details jsonb;
  v_count integer := 0;
begin
  select * into v_offering from public.institution_unit_offerings where id=p_unit_offering_id;
  if not found or not exists (
    select 1 from public.institution_staff_access h
    join public.institution_memberships m on m.user_id=h.user_id and m.institution_id=h.institution_id and m.status='active'
    where h.user_id=v_actor and h.institution_id=v_offering.institution_id
      and h.access_profile='head_of_department' and h.status='active'
      and (h.programme_id is null or h.programme_id=v_offering.programme_id)
  ) then raise exception 'Assigned head of department access is required'; end if;

  select * into v_plan from public.institution_unit_assessment_plans
  where unit_offering_id=p_unit_offering_id and status='active';
  if not found then raise exception 'No active assessment weighting plan exists for this unit'; end if;

  if exists (
    select 1 from public.institution_unit_assessment_components c
    left join public.assessments a on a.assessment_component_id=c.id
    where c.plan_id=v_plan.id 
      and (a.id is null or a.results_published_at is null or a.total_marks<>c.maximum_marks)
  ) then raise exception 'Publish every required assessment component before calculating the final unit result'; end if;

  if exists (
    select 1 from public.institution_unit_assessment_components c
    join public.assessments a on a.assessment_component_id=c.id
    join public.assessment_attempts x on x.assessment_id=a.id
    where c.plan_id=v_plan.id 
      and x.result_status in ('incomplete','exempt')
  ) then raise exception 'Resolve incomplete or exempt component results before calculating final unit results'; end if;

  select * into v_scheme from public.institution_grading_schemes g
  where g.institution_id=v_offering.institution_id
    and (g.programme_id is null or g.programme_id=v_offering.programme_id)
    and (g.learning_level_id is null or g.learning_level_id=v_offering.learning_level_id)
    and g.effective_from<=current_date
  order by (g.learning_level_id is not null) desc,(g.programme_id is not null) desc,g.effective_from desc,g.version desc
  limit 1;
  if not found then raise exception 'No effective grading scheme is configured for this programme and learning level'; end if;

  for v_student in
    select se.student_id from public.student_unit_enrolments se
    where se.unit_offering_id=p_unit_offering_id and se.institution_id=v_offering.institution_id
      and se.status='enrolled'
  loop
    v_weighted:=0;
    v_details:='[]'::jsonb;
    for v_component in
      select c.id,c.component_name,c.weighting_percentage,c.maximum_marks,a.id assessment_id,a.total_marks
      from public.institution_unit_assessment_components c
      join public.assessments a on a.assessment_component_id=c.id and a.results_published_at is not null
      where c.plan_id=v_plan.id 
      order by c.sort_order
    loop
      select coalesce(x.auto_score,0)+coalesce(x.manual_score,0),x.result_status
        into v_component_score, v_result_status
      from public.assessment_attempts x
      where x.assessment_id=v_component.assessment_id and x.student_id=v_student.student_id
        and x.result_published_at is not null;
      if not found then raise exception 'A student is missing a published mark for a required component'; end if;
      if v_result_status='incomplete' or v_result_status='exempt' then
        raise exception 'Resolve incomplete or exempt component results before final calculation';
      end if;
      v_weighted:=v_weighted+(case when v_result_status='absent' then 0 else
        least(100,greatest(0,v_component_score/v_component.total_marks*100)) end)
        *v_component.weighting_percentage/100;
      v_details:=v_details||jsonb_build_array(jsonb_build_object(
        'component_id',v_component.id,'component_name',v_component.component_name,
        'weighting_percentage',v_component.weighting_percentage,
        'assessment_id',v_component.assessment_id,'component_percentage',
        case when v_result_status='absent' then 0 else round(v_component_score/v_component.total_marks*100,4) end,
        'result_status',v_result_status
      ));
    end loop;
    v_rounded:=case v_scheme.rounding_mode
      when 'whole_number' then round(v_weighted,0)
      when 'one_decimal' then round(v_weighted,1)
      else round(v_weighted,2) end;
    select * into v_band from public.institution_grading_bands b
      where b.scheme_id=v_scheme.id and v_rounded between b.minimum_percentage and b.maximum_percentage
      order by b.sort_order limit 1;
    if not found then raise exception 'No grade band matches the calculated unit mark'; end if;
    insert into public.student_unit_result_snapshots(
      institution_id,unit_offering_id,student_id,assessment_plan_id,plan_version,
      weighted_percentage,grade_scheme_id,grading_scheme_version,grade_label,
      classification,outcome,component_results,published_by
    ) values(
      v_offering.institution_id,p_unit_offering_id,v_student.student_id,v_plan.id,v_plan.version,
      v_rounded,v_scheme.id,v_scheme.version,v_band.grade_label,v_band.classification,
      v_band.outcome,v_details,v_actor
    ) on conflict(unit_offering_id,student_id,assessment_plan_id) do nothing;
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.calculate_unit_results(uuid) from public,anon;
grant execute on function public.calculate_unit_results(uuid) to authenticated;

create or replace function public.list_hod_unit_assessment_offerings(p_institution_id uuid)
returns table(unit_offering_id uuid,unit_name text,programme_name text,year_of_study integer,semester text,class_name text)
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$begin
  if auth.uid() is null or not exists (
    select 1 from public.institution_staff_access h
    join public.institution_memberships m on m.user_id=h.user_id and m.institution_id=h.institution_id and m.status='active'
    where h.user_id=auth.uid() and h.institution_id=p_institution_id
      and h.access_profile='head_of_department' and h.status='active'
  ) then raise exception 'Head of department access is required'; end if;
  return query
  select o.id,au.name,p.name,o.year_of_study,t.semester,o.class_name
  from public.institution_unit_offerings o
  join public.institution_unit_assessment_plans ap on ap.unit_offering_id=o.id and ap.status='active'
  join public.academic_units au on au.id=o.academic_unit_id
  join public.programmes p on p.id=o.programme_id
  left join public.institution_academic_terms t on t.id=o.academic_term_id
  where o.institution_id=p_institution_id and o.status='active'
    and exists(select 1 from public.institution_staff_access h
      where h.user_id=auth.uid() and h.institution_id=o.institution_id
        and h.access_profile='head_of_department' and h.status='active'
        and (h.programme_id is null or h.programme_id=o.programme_id))
  order by p.name,au.name,o.year_of_study;
end;
$$;
revoke all on function public.list_hod_unit_assessment_offerings(uuid) from public,anon;
grant execute on function public.list_hod_unit_assessment_offerings(uuid) to authenticated;

create or replace function public.get_my_unit_results()
returns table(
  result_id uuid, unit_offering_id uuid, unit_name text, programme_name text,
  academic_year text, semester text, weighted_percentage numeric,
  grade_label text, classification text, outcome text, published_at timestamptz,
  component_results jsonb
)
language sql security definer
set search_path = pg_catalog, public, auth
as $$
  select r.id,r.unit_offering_id,au.name,p.name,t.academic_year,t.semester,
    r.weighted_percentage,r.grade_label,r.classification,r.outcome,r.published_at,r.component_results
  from public.student_unit_result_snapshots r
  join public.institution_unit_offerings o on o.id=r.unit_offering_id
  join public.academic_units au on au.id=o.academic_unit_id
  join public.programmes p on p.id=o.programme_id
  left join public.institution_academic_terms t on t.id=o.academic_term_id
  where r.student_id=auth.uid()
  order by r.published_at desc;
$$;
revoke all on function public.get_my_unit_results() from public,anon;
grant execute on function public.get_my_unit_results() to authenticated;

-- Production migration version aligned with Supabase migration history.
