alter table public.student_enrolments
  add column if not exists intake_id uuid;

create table if not exists public.institution_intakes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_offering_id uuid not null references public.institution_programme_offerings(id) on delete restrict,
  academic_term_id uuid references public.institution_academic_terms(id) on delete restrict,
  intake_name text not null check (length(btrim(intake_name)) between 2 and 120),
  starts_on date,
  ends_on date,
  status text not null default 'planned' check (status in ('planned','open','active','completed','cancelled')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or ends_on >= starts_on)
);

create index if not exists institution_intakes_institution_status_idx
  on public.institution_intakes(institution_id,status,starts_on desc);

create index if not exists student_enrolments_intake_idx
  on public.student_enrolments(intake_id) where intake_id is not null;

create or replace function private.validate_student_intake_scope()
returns trigger
language plpgsql
set search_path = public, private
as $$
declare
  intake_row public.institution_intakes%rowtype;
begin
  if new.intake_id is null then
    return new;
  end if;

  select * into intake_row
  from public.institution_intakes
  where id = new.intake_id;

  if not found
     or intake_row.institution_id is distinct from new.institution_id
     or intake_row.status in ('completed','cancelled') then
    raise exception 'Selected intake is not available for this student institution.';
  end if;

  if not exists (
    select 1
    from public.institution_programme_offerings po
    join public.programmes p on p.id = po.programme_id
    where po.id = intake_row.programme_offering_id
      and po.institution_id = new.institution_id
      and po.programme_id = new.programme_id
  ) then
    raise exception 'Student programme does not match the selected intake.';
  end if;

  return new;
end;
$$;

drop trigger if exists student_enrolments_validate_intake on public.student_enrolments;
create trigger student_enrolments_validate_intake
before insert or update of intake_id,institution_id,programme_id
on public.student_enrolments
for each row execute function private.validate_student_intake_scope();

alter table public.institution_intakes enable row level security;

drop policy if exists institution_intakes_read_scoped on public.institution_intakes;
create policy institution_intakes_read_scoped
on public.institution_intakes for select to authenticated
using (
  is_global_admin()
  or private.has_institution_permission(institution_id,'academics.read')
  or private.has_institution_permission(institution_id,'students.read')
);

drop policy if exists institution_intakes_insert_scoped on public.institution_intakes;
create policy institution_intakes_insert_scoped
on public.institution_intakes for insert to authenticated
with check (
  created_by = (select auth.uid())
  and (
    is_global_admin()
    or private.has_institution_permission(institution_id,'academics.manage')
    or private.has_institution_permission(institution_id,'students.manage')
  )
);

drop policy if exists institution_intakes_update_scoped on public.institution_intakes;
create policy institution_intakes_update_scoped
on public.institution_intakes for update to authenticated
using (
  is_global_admin()
  or private.has_institution_permission(institution_id,'academics.manage')
  or private.has_institution_permission(institution_id,'students.manage')
)
with check (
  is_global_admin()
  or private.has_institution_permission(institution_id,'academics.manage')
  or private.has_institution_permission(institution_id,'students.manage')
);

drop policy if exists institution_intakes_delete_scoped on public.institution_intakes;
create policy institution_intakes_delete_scoped
on public.institution_intakes for delete to authenticated
using (
  is_global_admin()
  or private.has_institution_permission(institution_id,'academics.manage')
  or private.has_institution_permission(institution_id,'students.manage')
);

drop policy if exists student_enrolments_update_scoped on public.student_enrolments;
create policy student_enrolments_update_scoped
on public.student_enrolments for update to authenticated
using (
  user_id = (select auth.uid())
  or is_global_admin()
  or (institution_id is not null and private.has_institution_permission(institution_id,'students.manage'))
)
with check (
  user_id = (select auth.uid())
  or is_global_admin()
  or (institution_id is not null and private.has_institution_permission(institution_id,'students.manage'))
);

grant select,insert,update,delete on public.institution_intakes to authenticated;
