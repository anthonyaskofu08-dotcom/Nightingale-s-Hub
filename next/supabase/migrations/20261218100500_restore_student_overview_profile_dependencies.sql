-- Restore the student Overview/Profile data dependencies that the client already uses.
-- Activity rows are private to the signed-in learner. Profile data is derived
-- only from the caller's verified enrolment and institutional record.

begin;

create table if not exists public.student_learning_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_type text not null check (
    activity_type in (
      'resource_opened',
      'assignment_submitted',
      'assignment_feedback',
      'assessment_submitted',
      'assessment_results'
    )
  ),
  title text not null check (length(btrim(title)) between 1 and 240),
  entity_id uuid,
  occurred_at timestamptz not null default now()
);

create index if not exists student_learning_activity_owner_time_idx
  on public.student_learning_activity(user_id, occurred_at desc);

alter table public.student_learning_activity enable row level security;

drop policy if exists student_learning_activity_owner_read
  on public.student_learning_activity;

create policy student_learning_activity_owner_read
  on public.student_learning_activity
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.student_learning_activity from anon, authenticated;
grant select on public.student_learning_activity to authenticated;

create or replace function public.get_my_student_profile()
returns table (
  admission_number text,
  programme_name text,
  academic_level text,
  year_of_study text,
  current_semester text,
  institution_name text,
  fee_account_reference text,
  total_fees numeric,
  total_fees_paid numeric,
  outstanding_balance numeric
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with my_enrolment as (
    select
      e.user_id,
      e.institution_id,
      p.name as programme_name,
      ll.name as academic_level,
      e.year_of_study
    from public.student_enrolments e
    left join public.programmes p on p.id = e.programme_id
    left join public.learning_levels ll on ll.id = e.learning_level_id
    where e.user_id = (select auth.uid())
      and e.status = 'active'
    order by e.created_at desc
    limit 1
  ),
  my_record as (
    select ir.identifier
    from public.institutional_records ir
    where ir.account_user_id = (select auth.uid())
      and ir.account_type = 'student'
      and ir.verification_status = 'verified'
    order by ir.updated_at desc
    limit 1
  )
  select
    (select identifier from my_record),
    e.programme_name,
    e.academic_level,
    e.year_of_study,
    null::text,
    i.name,
    null::text,
    null::numeric,
    null::numeric,
    null::numeric
  from (select (select auth.uid()) as user_id) caller
  left join my_enrolment e on e.user_id = caller.user_id
  left join public.institutions i on i.id = e.institution_id
  where caller.user_id is not null;
$$;

revoke all on function public.get_my_student_profile() from public, anon;
grant execute on function public.get_my_student_profile() to authenticated;

commit;
