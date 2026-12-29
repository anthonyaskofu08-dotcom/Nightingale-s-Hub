-- The institution grading scale is maintained by the institution administrator
-- or its delegated academic registrar. It is not scoped to a trimester, programme or level.

drop policy if exists institution_grading_schemes_read on public.institution_grading_schemes;
create policy institution_grading_schemes_read on public.institution_grading_schemes
  for select to authenticated
  using (
    public.is_active_institution_admin(institution_id)
    or public.is_global_admin()
    or exists (
      select 1
      from public.institution_staff_access a
      join public.institution_memberships m
        on m.institution_id = a.institution_id
       and m.user_id = a.user_id
       and m.status = 'active'
      join public.institutions i on i.id = a.institution_id
      where a.institution_id = institution_grading_schemes.institution_id
        and a.user_id = (select auth.uid())
        and a.access_profile = 'registrar'
        and a.status = 'active'
        and i.status in ('approved','published')
    )
  );

drop policy if exists institution_grading_bands_read on public.institution_grading_bands;
create policy institution_grading_bands_read on public.institution_grading_bands
  for select to authenticated
  using (exists (
    select 1 from public.institution_grading_schemes s
    where s.id = institution_grading_bands.scheme_id
      and (
        public.is_active_institution_admin(s.institution_id)
        or public.is_global_admin()
        or exists (
          select 1
          from public.institution_staff_access a
          join public.institution_memberships m
            on m.institution_id = a.institution_id
           and m.user_id = a.user_id
           and m.status = 'active'
          join public.institutions i on i.id = a.institution_id
          where a.institution_id = s.institution_id
            and a.user_id = (select auth.uid())
            and a.access_profile = 'registrar'
            and a.status = 'active'
            and i.status in ('approved','published')
        )
      )
  ));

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
    public.is_active_institution_admin(p_institution_id)
    or public.is_global_admin()
    or exists (
      select 1
      from public.institution_staff_access a
      join public.institution_memberships m
        on m.institution_id = a.institution_id
       and m.user_id = a.user_id
       and m.status = 'active'
      join public.institutions i on i.id = a.institution_id
      where a.institution_id = p_institution_id
        and a.user_id = v_created_by
        and a.access_profile = 'registrar'
        and a.status = 'active'
        and i.status in ('approved','published')
    )
  ) then
    raise exception 'Only the institution administrator or authorised academic registrar can manage the grading scale';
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
  if p_rules is null or jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) <> 4 then
    raise exception 'The institution grading scale must contain exactly four grades: A, B, C and D';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rules) as r(
      minimum_percentage numeric, maximum_percentage numeric, grade_label text,
      classification text, outcome text, sort_order integer
    )
    where minimum_percentage is null or maximum_percentage is null
      or minimum_percentage < 0 or maximum_percentage > 100
      or maximum_percentage < minimum_percentage
      or minimum_percentage <> trunc(minimum_percentage)
      or maximum_percentage <> trunc(maximum_percentage)
      or length(trim(coalesce(grade_label,''))) not between 1 and 20
      or length(trim(coalesce(classification,''))) not between 1 and 60
      or outcome is null or outcome not in ('pass','fail')
      or sort_order is null or sort_order not between 0 and 3
  ) then
    raise exception 'Enter valid whole-number boundaries and a classification for each grade';
  end if;

  if (select count(distinct grade_label) from jsonb_to_recordset(p_rules) as r(
      minimum_percentage numeric, maximum_percentage numeric, grade_label text,
      classification text, outcome text, sort_order integer
    )) <> 4
    or exists (
      select 1 from jsonb_to_recordset(p_rules) as r(
        minimum_percentage numeric, maximum_percentage numeric, grade_label text,
        classification text, outcome text, sort_order integer
      )
      where not (
        (grade_label = 'A' and sort_order = 0 and outcome = 'pass')
        or (grade_label = 'B' and sort_order = 1 and outcome = 'pass')
        or (grade_label = 'C' and sort_order = 2 and outcome = 'pass')
        or (grade_label = 'D' and sort_order = 3 and outcome = 'fail')
      )
    ) then
    raise exception 'The grading rows must be A, B, C and D in that order; only D is a fail';
  end if;

  select count(*), min(minimum_percentage), max(maximum_percentage)
    into v_rule_count, v_first_min, v_last_max
  from jsonb_to_recordset(p_rules) as r(
    minimum_percentage numeric, maximum_percentage numeric, grade_label text,
    classification text, outcome text, sort_order integer
  );
  if v_rule_count <> 4 or v_first_min <> 0 or v_last_max <> 100 then
    raise exception 'The four grade bands must cover the complete range from 0 to 100';
  end if;

  with ordered as (
    select minimum_percentage, maximum_percentage,
      lag(maximum_percentage) over (order by minimum_percentage, maximum_percentage) as prior_max
    from jsonb_to_recordset(p_rules) as r(
      minimum_percentage numeric, maximum_percentage numeric, grade_label text,
      classification text, outcome text, sort_order integer
    )
  )
  select count(*) into v_gap_count
  from ordered
  where (prior_max is null and minimum_percentage <> 0)
     or (prior_max is not null and minimum_percentage <> prior_max + 1);
  if v_gap_count > 0 then
    raise exception 'Grade ranges must be whole-number, consecutive, non-overlapping and cover 0 to 100';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_institution_id::text || '|institution-wide-grading', 0));

  select id, version into v_previous_id, v_version
  from public.institution_grading_schemes
  where institution_id = p_institution_id
    and programme_id is null and learning_level_id is null
  order by version desc limit 1;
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
  select v_scheme_id, minimum_percentage, maximum_percentage, grade_label,
    trim(classification), outcome, sort_order
  from jsonb_to_recordset(p_rules) as r(
    minimum_percentage numeric, maximum_percentage numeric, grade_label text,
    classification text, outcome text, sort_order integer
  )
  order by sort_order;

  insert into public.audit_events(actor_id, institution_id, action, target_type, target_id, metadata)
  values (
    v_created_by, p_institution_id, 'institution.grading_scheme.version_created',
    'institution_grading_scheme', v_scheme_id::text,
    jsonb_build_object('scheme_name',trim(p_scheme_name),'version',v_version,
      'supersedes_id',v_previous_id,'effective_from',p_effective_from,'scope','institution',
      'grade_count',4,'managed_by','institution_admin_or_registrar')
  );
  return v_scheme_id;
end;
$$;

revoke all on function public.save_institution_grading_scheme(uuid,text,uuid,uuid,text,date,jsonb) from public, anon;
grant execute on function public.save_institution_grading_scheme(uuid,text,uuid,uuid,text,date,jsonb) to authenticated;
