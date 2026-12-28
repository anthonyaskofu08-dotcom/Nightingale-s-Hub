-- Enforce one institution-wide grading scale while preserving historical scoped schemes and published snapshots.
create unique index if not exists institution_grading_schemes_institution_version_uidx
  on public.institution_grading_schemes(institution_id, version)
  where programme_id is null and learning_level_id is null;

create or replace function public.save_institution_grading_scheme(
  p_institution_id uuid,
  p_scheme_name text,
  p_programme_id uuid,
  p_learning_level_id uuid,
  p_rounding_mode text,
  p_effective_from date,
  p_rules jsonb
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_scheme_id uuid;
  v_previous_id uuid;
  v_version integer;
  v_rule_count integer;
  v_first_min numeric(5,2);
  v_last_max numeric(5,2);
  v_gap_count integer;
  v_created_by uuid := auth.uid();
begin
  if v_created_by is null or not (
    public.is_active_institution_admin(p_institution_id) or public.is_global_admin()
  ) then
    raise exception 'Only an authorised administrator of this institution can manage its grading system';
  end if;

  if p_programme_id is not null or p_learning_level_id is not null then
    raise exception 'The grading scale applies to the entire institution, not individual programmes or levels';
  end if;
  if length(trim(coalesce(p_scheme_name,''))) not between 2 and 100 then
    raise exception 'Enter a grading scale name between 2 and 100 characters';
  end if;
  if p_rounding_mode is null or p_rounding_mode not in ('whole_number','one_decimal','two_decimals') then
    raise exception 'Choose a supported rounding rule';
  end if;
  if p_effective_from is null then
    raise exception 'Choose the date this grading scale becomes effective';
  end if;
  if p_rules is null or jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) = 0 then
    raise exception 'Add at least one grade band';
  end if;

  select count(*), min(minimum_percentage), max(maximum_percentage)
    into v_rule_count, v_first_min, v_last_max
  from jsonb_to_recordset(p_rules) as r(
    minimum_percentage numeric, maximum_percentage numeric, grade_label text,
    classification text, outcome text, sort_order integer
  );
  if v_rule_count = 0 or v_first_min <> 0 or v_last_max <> 100 then
    raise exception 'Grade bands must cover the full range from 0 to 100';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_rules) as r(
      minimum_percentage numeric, maximum_percentage numeric, grade_label text,
      classification text, outcome text, sort_order integer
    )
    where minimum_percentage < 0 or maximum_percentage > 100
      or minimum_percentage is null or maximum_percentage is null
      or maximum_percentage < minimum_percentage
      or round(minimum_percentage,2) <> minimum_percentage
      or round(maximum_percentage,2) <> maximum_percentage
      or length(trim(coalesce(grade_label,''))) not between 1 and 20
      or length(coalesce(classification,'')) > 60
      or outcome is null or outcome not in ('pass','fail')
      or sort_order is null or sort_order < 0
  ) then
    raise exception 'One or more grade bands contain invalid values';
  end if;

  with ordered as (
    select minimum_percentage, maximum_percentage,
      lag(maximum_percentage) over (order by minimum_percentage, maximum_percentage, sort_order) as prior_max
    from jsonb_to_recordset(p_rules) as r(
      minimum_percentage numeric, maximum_percentage numeric, grade_label text,
      classification text, outcome text, sort_order integer
    )
  )
  select count(*) into v_gap_count
  from ordered
  where (prior_max is null and minimum_percentage <> 0)
     or (prior_max is not null and minimum_percentage <> prior_max + 0.01);
  if v_gap_count > 0 then
    raise exception 'Grade bands must be ordered, non-overlapping and cover every percentage without gaps (use two decimal places)';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_institution_id::text || '|institution-wide-grading', 0));

  select id, version into v_previous_id, v_version
  from public.institution_grading_schemes
  where institution_id = p_institution_id
    and programme_id is null and learning_level_id is null
  order by version desc
  limit 1;
  v_version := coalesce(v_version, 0) + 1;

  if v_previous_id is not null and exists (
    select 1 from public.institution_grading_schemes
    where id = v_previous_id and effective_from > p_effective_from
  ) then
    raise exception 'A new version cannot take effect before the most recent version';
  end if;

  insert into public.institution_grading_schemes(
    institution_id, scheme_name, programme_id, learning_level_id, version,
    rounding_mode, effective_from, supersedes_id, created_by
  ) values (
    p_institution_id, trim(p_scheme_name), null, null, v_version,
    p_rounding_mode, p_effective_from, v_previous_id, v_created_by
  ) returning id into v_scheme_id;

  insert into public.institution_grading_bands(
    scheme_id, minimum_percentage, maximum_percentage, grade_label, classification, outcome, sort_order
  )
  select v_scheme_id, minimum_percentage, maximum_percentage, trim(grade_label),
    coalesce(trim(classification),''), outcome, sort_order
  from jsonb_to_recordset(p_rules) as r(
    minimum_percentage numeric, maximum_percentage numeric, grade_label text,
    classification text, outcome text, sort_order integer
  )
  order by minimum_percentage, sort_order;

  insert into public.audit_events(actor_id, institution_id, action, target_type, target_id, metadata)
  values (
    v_created_by, p_institution_id, 'institution.grading_scheme.version_created',
    'institution_grading_scheme', v_scheme_id::text,
    jsonb_build_object('scheme_name',trim(p_scheme_name),'version',v_version,
      'supersedes_id',v_previous_id,'effective_from',p_effective_from,'scope','institution')
  );
  return v_scheme_id;
end;
$$;

revoke all on function public.save_institution_grading_scheme(uuid,text,uuid,uuid,text,date,jsonb) from public, anon;
grant execute on function public.save_institution_grading_scheme(uuid,text,uuid,uuid,text,date,jsonb) to authenticated;

create or replace function public.calculate_unit_results(p_unit_offering_id uuid)
returns integer
language plpgsql
security definer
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
    where c.plan_id=v_plan.id and x.result_status in ('incomplete','exempt')
  ) then raise exception 'Resolve incomplete or exempt component results before calculating final unit results'; end if;

  select * into v_scheme from public.institution_grading_schemes g
  where g.institution_id=v_offering.institution_id
    and g.programme_id is null and g.learning_level_id is null
    and g.effective_from<=current_date
  order by g.effective_from desc,g.version desc
  limit 1;
  if not found then raise exception 'No effective institution-wide grading scale is configured'; end if;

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
revoke all on function public.calculate_unit_results(uuid) from public, anon;
grant execute on function public.calculate_unit_results(uuid) to authenticated;
