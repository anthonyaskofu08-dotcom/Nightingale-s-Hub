-- Institution-owned, versioned grading schemes.
-- Each edit creates a new immutable version; published academic records can retain the exact scheme version used.
create table if not exists public.institution_grading_schemes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  scheme_name text not null check (length(trim(scheme_name)) between 2 and 100),
  programme_id uuid references public.programmes(id) on delete restrict,
  learning_level_id uuid references public.learning_levels(id) on delete restrict,
  version integer not null check (version > 0),
  rounding_mode text not null default 'two_decimals'
    check (rounding_mode in ('whole_number','one_decimal','two_decimals')),
  effective_from date not null,
  supersedes_id uuid references public.institution_grading_schemes(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (learning_level_id is null or programme_id is not null),
  unique (id, institution_id)
);

create index if not exists institution_grading_schemes_scope_idx
  on public.institution_grading_schemes(institution_id, programme_id, learning_level_id, effective_from desc, version desc);

create table if not exists public.institution_grading_bands (
  id uuid primary key default gen_random_uuid(),
  scheme_id uuid not null references public.institution_grading_schemes(id) on delete restrict,
  minimum_percentage numeric(5,2) not null check (minimum_percentage between 0 and 100),
  maximum_percentage numeric(5,2) not null check (maximum_percentage between 0 and 100),
  grade_label text not null check (length(trim(grade_label)) between 1 and 20),
  classification text not null default '' check (length(classification) <= 60),
  outcome text not null check (outcome in ('pass','fail')),
  sort_order integer not null check (sort_order >= 0),
  check (maximum_percentage >= minimum_percentage),
  unique (scheme_id, sort_order)
);

create index if not exists institution_grading_bands_scheme_idx
  on public.institution_grading_bands(scheme_id, sort_order);

alter table public.institution_grading_schemes enable row level security;
alter table public.institution_grading_bands enable row level security;

drop policy if exists institution_grading_schemes_read on public.institution_grading_schemes;
create policy institution_grading_schemes_read on public.institution_grading_schemes
  for select to authenticated
  using (public.is_active_institution_admin(institution_id) or public.is_global_admin());

drop policy if exists institution_grading_schemes_insert on public.institution_grading_schemes;
create policy institution_grading_schemes_insert on public.institution_grading_schemes
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (public.is_active_institution_admin(institution_id) or public.is_global_admin())
  );

drop policy if exists institution_grading_bands_read on public.institution_grading_bands;
create policy institution_grading_bands_read on public.institution_grading_bands
  for select to authenticated
  using (exists (
    select 1 from public.institution_grading_schemes s
    where s.id = institution_grading_bands.scheme_id
      and (public.is_active_institution_admin(s.institution_id) or public.is_global_admin())
  ));

drop policy if exists institution_grading_bands_insert on public.institution_grading_bands;
create policy institution_grading_bands_insert on public.institution_grading_bands
  for insert to authenticated
  with check (exists (
    select 1 from public.institution_grading_schemes s
    where s.id = institution_grading_bands.scheme_id
      and (public.is_active_institution_admin(s.institution_id) or public.is_global_admin())
  ));

revoke all on public.institution_grading_schemes, public.institution_grading_bands from anon;
revoke update, delete on public.institution_grading_schemes, public.institution_grading_bands from authenticated;
grant select, insert on public.institution_grading_schemes, public.institution_grading_bands to authenticated;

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
set search_path = pg_catalog, public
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

  if length(trim(coalesce(p_scheme_name,''))) not between 2 and 100 then
    raise exception 'Enter a grading scheme name between 2 and 100 characters';
  end if;
  if p_rounding_mode is null or p_rounding_mode not in ('whole_number','one_decimal','two_decimals') then
    raise exception 'Choose a supported rounding rule';
  end if;
  if p_effective_from is null then
    raise exception 'Choose the date this grading scheme becomes effective';
  end if;
  if p_learning_level_id is not null and p_programme_id is null then
    raise exception 'Choose a programme before selecting a learning level';
  end if;
  if p_programme_id is not null and not exists (
    select 1 from public.institution_programme_offerings o
    where o.institution_id = p_institution_id
      and o.programme_id = p_programme_id and o.status = 'active'
  ) then
    raise exception 'The selected programme is not an active offering of this institution';
  end if;
  if p_learning_level_id is not null and not exists (
    select 1 from public.learning_levels l
    where l.id = p_learning_level_id and l.programme_id = p_programme_id and l.active
  ) then
    raise exception 'The selected learning level does not belong to the selected programme';
  end if;
  if p_rules is null or jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) = 0 then
    raise exception 'Add at least one grade band';
  end if;

  select count(*), min(minimum_percentage), max(maximum_percentage)
    into v_rule_count, v_first_min, v_last_max
  from jsonb_to_recordset(p_rules) as r(
    minimum_percentage numeric,
    maximum_percentage numeric,
    grade_label text,
    classification text,
    outcome text,
    sort_order integer
  );

  if v_rule_count = 0 or v_first_min <> 0 or v_last_max <> 100 then
    raise exception 'Grade bands must cover the full range from 0 to 100';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rules) as r(
      minimum_percentage numeric,
      maximum_percentage numeric,
      grade_label text,
      classification text,
      outcome text,
      sort_order integer
    )
    where minimum_percentage < 0 or maximum_percentage > 100
      or minimum_percentage is null or maximum_percentage is null
      or maximum_percentage < minimum_percentage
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
      minimum_percentage numeric,
      maximum_percentage numeric,
      grade_label text,
      classification text,
      outcome text,
      sort_order integer
    )
  )
  select count(*) into v_gap_count
  from ordered
  where (prior_max is null and minimum_percentage <> 0)
     or (prior_max is not null and minimum_percentage <> prior_max + 0.01);

  if v_gap_count > 0 then
    raise exception 'Grade bands must be ordered, non-overlapping and cover every percentage without gaps (use two decimal places)';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    p_institution_id::text || '|' ||
    coalesce(p_programme_id::text,'*') || '|' || coalesce(p_learning_level_id::text,'*'), 0
  ));

  select id, version into v_previous_id, v_version
  from public.institution_grading_schemes
  where institution_id = p_institution_id
    and programme_id is not distinct from p_programme_id
    and learning_level_id is not distinct from p_learning_level_id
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
    p_institution_id, trim(p_scheme_name), p_programme_id, p_learning_level_id, v_version,
    p_rounding_mode, p_effective_from, v_previous_id, v_created_by
  ) returning id into v_scheme_id;

  insert into public.institution_grading_bands(
    scheme_id, minimum_percentage, maximum_percentage, grade_label, classification, outcome, sort_order
  )
  select v_scheme_id, minimum_percentage, maximum_percentage, trim(grade_label),
    coalesce(trim(classification),''), outcome, sort_order
  from jsonb_to_recordset(p_rules) as r(
    minimum_percentage numeric,
    maximum_percentage numeric,
    grade_label text,
    classification text,
    outcome text,
    sort_order integer
  )
  order by minimum_percentage, sort_order;

  insert into public.audit_events(actor_id, institution_id, action, target_type, target_id, metadata)
  values (
    v_created_by, p_institution_id, 'institution.grading_scheme.version_created',
    'institution_grading_scheme', v_scheme_id::text,
    jsonb_build_object('scheme_name',trim(p_scheme_name),'version',v_version,'supersedes_id',v_previous_id,'effective_from',p_effective_from)
  );

  return v_scheme_id;
end;
$$;

revoke all on function public.save_institution_grading_scheme(uuid,text,uuid,uuid,text,date,jsonb) from public, anon;
grant execute on function public.save_institution_grading_scheme(uuid,text,uuid,uuid,text,date,jsonb) to authenticated;
