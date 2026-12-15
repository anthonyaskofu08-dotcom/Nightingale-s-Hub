-- Additive academic structure for institutional terms, units, teaching allocations and enrolments.
create table if not exists public.academic_units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) between 2 and 30),
  name text not null check (length(trim(name)) between 2 and 180),
  description text not null default '' check (length(description) <= 4000),
  subject_area text not null default '',
  programme_id uuid references public.programmes(id),
  learning_level_id uuid references public.learning_levels(id),
  default_year_of_study smallint check (default_year_of_study between 1 and 10),
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists academic_units_programme_level_idx
  on public.academic_units (programme_id, learning_level_id, active);

create table if not exists public.institution_academic_terms (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  academic_year text not null check (length(trim(academic_year)) between 4 and 24),
  semester text not null check (length(trim(semester)) between 1 and 40),
  starts_on date,
  ends_on date,
  status text not null default 'planned' check (status in ('planned','active','closed')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  unique (institution_id, academic_year, semester)
);

create table if not exists public.institution_unit_offerings (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  academic_term_id uuid not null references public.institution_academic_terms(id),
  academic_unit_id uuid not null references public.academic_units(id),
  programme_id uuid not null references public.programmes(id),
  learning_level_id uuid not null references public.learning_levels(id),
  year_of_study smallint not null check (year_of_study between 1 and 10),
  class_name text not null default '' check (length(class_name) <= 100),
  status text not null default 'active' check (status in ('active','closed')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (academic_term_id, academic_unit_id, programme_id, year_of_study, class_name)
);
create index if not exists institution_unit_offerings_scope_idx
  on public.institution_unit_offerings (institution_id, academic_term_id, programme_id, year_of_study, status);

create table if not exists public.student_unit_enrolments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  student_id uuid not null references auth.users(id),
  unit_offering_id uuid not null references public.institution_unit_offerings(id),
  status text not null default 'enrolled' check (status in ('enrolled','withdrawn','completed')),
  enrolled_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, unit_offering_id)
);
create index if not exists student_unit_enrolments_student_idx
  on public.student_unit_enrolments (student_id, status);

create table if not exists public.lecturer_unit_allocations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  lecturer_id uuid not null references auth.users(id),
  unit_offering_id uuid not null references public.institution_unit_offerings(id),
  status text not null default 'active' check (status in ('active','ended')),
  allocated_by uuid not null references auth.users(id),
  allocated_at timestamptz not null default now(),
  unique (lecturer_id, unit_offering_id)
);
create index if not exists lecturer_unit_allocations_staff_idx
  on public.lecturer_unit_allocations (lecturer_id, status);

alter table public.academic_units enable row level security;
alter table public.institution_academic_terms enable row level security;
alter table public.institution_unit_offerings enable row level security;
alter table public.student_unit_enrolments enable row level security;
alter table public.lecturer_unit_allocations enable row level security;

-- Avoid reading role_assignments directly from tenant policies: that table's
-- own RLS intentionally hides other users' roles from institution staff.
create or replace function public.is_active_academic_member(
  target_user uuid, target_institution uuid, target_role text
) returns boolean
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if target_role not in ('institutional_student','tutor','lecturer') then return false; end if;
  if target_user <> auth.uid() and not public.is_global_admin()
     and not public.is_active_institution_admin(target_institution) then return false; end if;
  return exists (
    select 1 from public.role_assignments ra
    join public.institution_memberships im on im.user_id = ra.user_id and im.institution_id = ra.institution_id
    where ra.user_id = target_user and ra.institution_id = target_institution
      and ra.role = target_role and ra.status = 'active' and im.status = 'active'
  );
end;
$$;
revoke all on function public.is_active_academic_member(uuid,uuid,text) from public, anon;
grant execute on function public.is_active_academic_member(uuid,uuid,text) to authenticated;

create or replace function public.list_my_allocated_students(p_unit_offering_id uuid)
returns table(student_user_id uuid, admission_number text, display_name text, enrolment_status text)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.lecturer_unit_allocations la
    where la.lecturer_id = auth.uid() and la.unit_offering_id = p_unit_offering_id and la.status = 'active'
  ) or not (
    public.is_active_academic_member(auth.uid(), (select o.institution_id from public.institution_unit_offerings o where o.id = p_unit_offering_id), 'tutor')
    or public.is_active_academic_member(auth.uid(), (select o.institution_id from public.institution_unit_offerings o where o.id = p_unit_offering_id), 'lecturer')
  ) then raise exception 'not authorised for this class'; end if;
  return query
  select se.student_id, ir.identifier,
    coalesce(nullif(trim(ir.current_data ->> 'full_name'), ''), nullif(trim(concat_ws(' ',
      nullif(ir.current_data ->> 'first_name',''),
      nullif(ir.current_data ->> 'middle_name',''),
      nullif(ir.current_data ->> 'last_name','')
    )), ''), ir.identifier), se.status
  from public.student_unit_enrolments se
  join public.institutional_records ir
    on ir.account_user_id = se.student_id and ir.institution_id = se.institution_id
   and ir.account_type = 'student' and ir.verification_status = 'verified'
  where se.unit_offering_id = p_unit_offering_id and se.status = 'enrolled'
  order by ir.identifier;
end;
$$;
revoke all on function public.list_my_allocated_students(uuid) from public, anon;
grant execute on function public.list_my_allocated_students(uuid) to authenticated;

drop policy if exists academic_units_read_active on public.academic_units;
create policy academic_units_read_active on public.academic_units
  for select to authenticated using (active or public.is_global_admin());
drop policy if exists academic_units_admin_insert on public.academic_units;
create policy academic_units_admin_insert on public.academic_units
  for insert to authenticated with check (public.is_global_admin() and created_by = auth.uid());
drop policy if exists academic_units_admin_update on public.academic_units;
create policy academic_units_admin_update on public.academic_units
  for update to authenticated using (public.is_global_admin()) with check (public.is_global_admin());
drop policy if exists academic_units_admin_delete on public.academic_units;
create policy academic_units_admin_delete on public.academic_units
  for delete to authenticated using (public.is_global_admin());

drop policy if exists institution_terms_read_member on public.institution_academic_terms;
create policy institution_terms_read_member on public.institution_academic_terms
  for select to authenticated using (
    public.is_global_admin() or exists (
      select 1 from public.institution_memberships im where im.user_id = auth.uid()
        and im.institution_id = institution_academic_terms.institution_id and im.status = 'active'
    )
  );
drop policy if exists institution_terms_manage_admin on public.institution_academic_terms;
drop policy if exists institution_terms_insert_admin on public.institution_academic_terms;
create policy institution_terms_insert_admin on public.institution_academic_terms
  for insert to authenticated with check ((public.is_active_institution_admin(institution_id) or public.is_global_admin()) and created_by = auth.uid());
drop policy if exists institution_terms_update_admin on public.institution_academic_terms;
create policy institution_terms_update_admin on public.institution_academic_terms
  for update to authenticated using (public.is_active_institution_admin(institution_id) or public.is_global_admin())
  with check (public.is_active_institution_admin(institution_id) or public.is_global_admin());
drop policy if exists institution_terms_delete_admin on public.institution_academic_terms;
create policy institution_terms_delete_admin on public.institution_academic_terms
  for delete to authenticated using (public.is_active_institution_admin(institution_id) or public.is_global_admin());

drop policy if exists unit_offerings_read_member on public.institution_unit_offerings;
create policy unit_offerings_read_member on public.institution_unit_offerings
  for select to authenticated using (
    public.is_global_admin() or exists (
      select 1 from public.institution_memberships im where im.user_id = auth.uid()
        and im.institution_id = institution_unit_offerings.institution_id and im.status = 'active'
    )
  );
drop policy if exists unit_offerings_manage_admin on public.institution_unit_offerings;
drop policy if exists unit_offerings_insert_admin on public.institution_unit_offerings;
create policy unit_offerings_insert_admin on public.institution_unit_offerings
  for insert to authenticated with check (
    (public.is_active_institution_admin(institution_id) or public.is_global_admin())
    and created_by = auth.uid()
    and exists (select 1 from public.institution_academic_terms t where t.id = institution_unit_offerings.academic_term_id and t.institution_id = institution_unit_offerings.institution_id)
    and exists (select 1 from public.academic_units u where u.id = institution_unit_offerings.academic_unit_id and u.active and u.programme_id = institution_unit_offerings.programme_id and u.learning_level_id = institution_unit_offerings.learning_level_id)
  );
drop policy if exists unit_offerings_update_admin on public.institution_unit_offerings;
create policy unit_offerings_update_admin on public.institution_unit_offerings
  for update to authenticated using (public.is_active_institution_admin(institution_id) or public.is_global_admin())
  with check ((public.is_active_institution_admin(institution_id) or public.is_global_admin()) and exists (
    select 1 from public.institution_academic_terms t where t.id = institution_unit_offerings.academic_term_id and t.institution_id = institution_unit_offerings.institution_id
  ) and exists (
    select 1 from public.academic_units u where u.id = institution_unit_offerings.academic_unit_id and u.active and u.programme_id = institution_unit_offerings.programme_id and u.learning_level_id = institution_unit_offerings.learning_level_id
  ));
drop policy if exists unit_offerings_delete_admin on public.institution_unit_offerings;
create policy unit_offerings_delete_admin on public.institution_unit_offerings
  for delete to authenticated using (public.is_active_institution_admin(institution_id) or public.is_global_admin());

drop policy if exists student_unit_enrolments_read_scoped on public.student_unit_enrolments;
create policy student_unit_enrolments_read_scoped on public.student_unit_enrolments
  for select to authenticated using (
    student_id = auth.uid()
    or public.is_active_institution_admin(institution_id)
    or public.is_global_admin()
    or exists (
      select 1 from public.lecturer_unit_allocations la
      where la.lecturer_id = auth.uid() and la.unit_offering_id = student_unit_enrolments.unit_offering_id and la.status = 'active'
    )
  );
drop policy if exists student_unit_enrolments_manage_admin on public.student_unit_enrolments;
create policy student_unit_enrolments_manage_admin on public.student_unit_enrolments
  for all to authenticated using (public.is_active_institution_admin(institution_id) or public.is_global_admin())
  with check (
    (public.is_active_institution_admin(institution_id) or public.is_global_admin())
    and exists (
      select 1 from public.institution_unit_offerings o where o.id = unit_offering_id
        and o.institution_id = student_unit_enrolments.institution_id and o.status = 'active'
    )
    and public.is_active_academic_member(student_unit_enrolments.student_id, student_unit_enrolments.institution_id, 'institutional_student')
    and exists (
      select 1 from public.student_enrolments se
      join public.institution_unit_offerings o on o.id = student_unit_enrolments.unit_offering_id
      where se.user_id = student_unit_enrolments.student_id
        and se.institution_id = student_unit_enrolments.institution_id
        and se.programme_id = o.programme_id and se.learning_level_id = o.learning_level_id
        and se.status = 'active'
        and (se.year_of_study is null or se.year_of_study = o.year_of_study::text)
    )
  );

drop policy if exists lecturer_allocations_read_scoped on public.lecturer_unit_allocations;
create policy lecturer_allocations_read_scoped on public.lecturer_unit_allocations
  for select to authenticated using (
    (lecturer_id = auth.uid() and (
      public.is_active_academic_member(lecturer_unit_allocations.lecturer_id, lecturer_unit_allocations.institution_id, 'tutor')
      or public.is_active_academic_member(lecturer_unit_allocations.lecturer_id, lecturer_unit_allocations.institution_id, 'lecturer')
    )) or public.is_active_institution_admin(institution_id) or public.is_global_admin()
  );
drop policy if exists lecturer_allocations_manage_admin on public.lecturer_unit_allocations;
drop policy if exists lecturer_allocations_insert_admin on public.lecturer_unit_allocations;
create policy lecturer_allocations_insert_admin on public.lecturer_unit_allocations
  for insert to authenticated with check (
    (public.is_active_institution_admin(institution_id) or public.is_global_admin())
    and allocated_by = auth.uid()
    and exists (
      select 1 from public.institution_unit_offerings o where o.id = lecturer_unit_allocations.unit_offering_id
        and o.institution_id = lecturer_unit_allocations.institution_id
    )
    and (
      public.is_active_academic_member(lecturer_unit_allocations.lecturer_id, lecturer_unit_allocations.institution_id, 'tutor')
      or public.is_active_academic_member(lecturer_unit_allocations.lecturer_id, lecturer_unit_allocations.institution_id, 'lecturer')
    )
  );
drop policy if exists lecturer_allocations_update_admin on public.lecturer_unit_allocations;
create policy lecturer_allocations_update_admin on public.lecturer_unit_allocations
  for update to authenticated using (public.is_active_institution_admin(institution_id) or public.is_global_admin())
  with check ((public.is_active_institution_admin(institution_id) or public.is_global_admin()) and exists (
    select 1 from public.institution_unit_offerings o where o.id = lecturer_unit_allocations.unit_offering_id and o.institution_id = lecturer_unit_allocations.institution_id
  ) and (
    public.is_active_academic_member(lecturer_unit_allocations.lecturer_id, lecturer_unit_allocations.institution_id, 'tutor')
    or public.is_active_academic_member(lecturer_unit_allocations.lecturer_id, lecturer_unit_allocations.institution_id, 'lecturer')
  ));
drop policy if exists lecturer_allocations_delete_admin on public.lecturer_unit_allocations;
create policy lecturer_allocations_delete_admin on public.lecturer_unit_allocations
  for delete to authenticated using (public.is_active_institution_admin(institution_id) or public.is_global_admin());

-- Keep auditable academic changes without copying student identity or work into the audit log.
create or replace function public.audit_academic_change() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  row_value jsonb;
  previous_value jsonb;
  changed_keys jsonb := '[]'::jsonb;
  scope_id uuid;
begin
  if tg_op = 'DELETE' then
    row_value := to_jsonb(old);
    previous_value := row_value;
  else
    row_value := to_jsonb(new);
    if tg_op = 'UPDATE' then previous_value := to_jsonb(old); end if;
  end if;
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_agg(current_row.key order by current_row.key), '[]'::jsonb)
      into changed_keys
      from jsonb_each(row_value) current_row
      where current_row.value is distinct from previous_value -> current_row.key;
  end if;
  scope_id := nullif(row_value ->> 'institution_id', '')::uuid;
  insert into public.audit_events(actor_id, institution_id, action, target_type, target_id, metadata)
  values (auth.uid(), scope_id, 'academic.' || lower(tg_op), tg_table_name, row_value ->> 'id', jsonb_build_object('changed_fields', changed_keys));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.audit_academic_change() from public, anon, authenticated;

drop trigger if exists audit_academic_units on public.academic_units;
create trigger audit_academic_units after insert or update or delete on public.academic_units for each row execute function public.audit_academic_change();
drop trigger if exists audit_academic_terms on public.institution_academic_terms;
create trigger audit_academic_terms after insert or update or delete on public.institution_academic_terms for each row execute function public.audit_academic_change();
drop trigger if exists audit_unit_offerings on public.institution_unit_offerings;
create trigger audit_unit_offerings after insert or update or delete on public.institution_unit_offerings for each row execute function public.audit_academic_change();
drop trigger if exists audit_student_unit_enrolments on public.student_unit_enrolments;
create trigger audit_student_unit_enrolments after insert or update or delete on public.student_unit_enrolments for each row execute function public.audit_academic_change();
drop trigger if exists audit_lecturer_unit_allocations on public.lecturer_unit_allocations;
create trigger audit_lecturer_unit_allocations after insert or update or delete on public.lecturer_unit_allocations for each row execute function public.audit_academic_change();
drop trigger if exists audit_clinical_case_studies on public.clinical_case_studies;
create trigger audit_clinical_case_studies after insert or update or delete on public.clinical_case_studies for each row execute function public.audit_academic_change();
drop trigger if exists audit_academic_publications on public.academic_publications;
create trigger audit_academic_publications after insert or update or delete on public.academic_publications for each row execute function public.audit_academic_change();

grant select, insert, update, delete on public.academic_units, public.institution_academic_terms,
  public.institution_unit_offerings, public.student_unit_enrolments, public.lecturer_unit_allocations to authenticated;
