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


create or replace function private.validate_institution_intake_scope()
returns trigger
language plpgsql
set search_path = public, private
as $
begin
  if not exists (
    select 1 from public.institution_programme_offerings po
    where po.id = new.programme_offering_id
      and po.institution_id = new.institution_id
      and po.status = 'active'
  ) then
    raise exception 'Intake programme offering must be active and belong to this institution.';
  end if;

  if new.academic_term_id is not null and not exists (
    select 1 from public.institution_academic_terms term
    where term.id = new.academic_term_id
      and term.institution_id = new.institution_id
  ) then
    raise exception 'Intake academic period must belong to this institution.';
  end if;
  return new;
end;
$;

drop trigger if exists institution_intakes_validate_scope on public.institution_intakes;
create trigger institution_intakes_validate_scope
before insert or update of institution_id,programme_offering_id,academic_term_id
on public.institution_intakes
for each row execute function private.validate_institution_intake_scope();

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
  is_global_admin()
  or (institution_id is not null and private.has_institution_permission(institution_id,'students.manage'))
)
with check (
  user_id = (select auth.uid())
  or is_global_admin()
  or (institution_id is not null and private.has_institution_permission(institution_id,'students.manage'))
);

grant select,insert,update,delete on public.institution_intakes to authenticated;

create table if not exists public.platform_support_cases (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid references public.institutions(id) on delete set null,
  created_by uuid not null references auth.users(id),
  assigned_to uuid references auth.users(id),
  subject text not null check (length(btrim(subject)) between 4 and 180),
  description text not null check (length(btrim(description)) between 10 and 8000),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in ('open','in_progress','waiting','resolved','closed')),
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  check (status not in ('resolved','closed') or length(btrim(coalesce(resolution,''))) >= 5)
);

create index if not exists platform_support_cases_status_created_idx
  on public.platform_support_cases(status,created_at desc);

create table if not exists public.platform_support_case_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.platform_support_cases(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.platform_support_cases enable row level security;
alter table public.platform_support_case_events enable row level security;

drop policy if exists platform_support_cases_admin_all on public.platform_support_cases;
create policy platform_support_cases_admin_all
on public.platform_support_cases for all to authenticated
using (is_global_admin())
with check (is_global_admin());

drop policy if exists platform_support_events_admin_read on public.platform_support_case_events;
create policy platform_support_events_admin_read
on public.platform_support_case_events for select to authenticated
using (is_global_admin());

drop policy if exists platform_support_events_admin_insert on public.platform_support_case_events;
create policy platform_support_events_admin_insert
on public.platform_support_case_events for insert to authenticated
with check (is_global_admin() and actor_id = (select auth.uid()));

create or replace function private.log_platform_support_case_change()
returns trigger
language plpgsql
set search_path = public, private
as $$
declare
  actor uuid := (select auth.uid());
  action_name text;
  details_json jsonb;
begin
  if tg_op = 'INSERT' then
    action_name := 'case_created';
    details_json := jsonb_build_object('status',new.status,'priority',new.priority,'subject',new.subject);
    insert into public.platform_support_case_events(case_id,actor_id,action,details)
    values(new.id,actor,action_name,details_json);
    return new;
  end if;

  action_name := case
    when old.status is distinct from new.status then 'status_changed'
    when old.assigned_to is distinct from new.assigned_to then 'assignment_changed'
    when old.resolution is distinct from new.resolution then 'resolution_updated'
    else 'case_updated'
  end;
  details_json := jsonb_build_object(
    'previous_status',old.status,
    'status',new.status,
    'previous_assignee',old.assigned_to,
    'assignee',new.assigned_to
  );
  insert into public.platform_support_case_events(case_id,actor_id,action,details)
  values(new.id,actor,action_name,details_json);
  return new;
end;
$$;

drop trigger if exists platform_support_case_audit on public.platform_support_cases;
create trigger platform_support_case_audit
after insert or update on public.platform_support_cases
for each row execute function private.log_platform_support_case_change();

grant select,insert,update on public.platform_support_cases to authenticated;
grant select,insert on public.platform_support_case_events to authenticated;
