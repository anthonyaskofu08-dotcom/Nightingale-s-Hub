-- Stable system-issued admission numbers for independent learners and a
-- student-scoped profile summary backed by verified academic/finance records.

create sequence if not exists public.independent_student_admission_number_seq
  as bigint start with 1 increment by 1;

create table if not exists public.student_admission_numbers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  admission_number text not null unique,
  created_at timestamptz not null default now(),
  check (admission_number ~ '^NH-IND-[0-9]{8,}$')
);

alter table public.student_admission_numbers enable row level security;
revoke all on public.student_admission_numbers from public, anon, authenticated;
grant select on public.student_admission_numbers to authenticated;
drop policy if exists student_admission_numbers_owner_read on public.student_admission_numbers;
create policy student_admission_numbers_owner_read
  on public.student_admission_numbers
  for select to authenticated
  using (user_id = auth.uid());

create or replace function public.assign_independent_student_admission_number()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  next_number bigint;
begin
  if new.status = 'active'
     and new.institution_id is null
     and exists (
       select 1
       from public.role_assignments ra
       where ra.user_id = new.user_id
         and ra.role = 'independent_student'
         and ra.status = 'active'
         and ra.institution_id is null
     ) then
    next_number := nextval('public.independent_student_admission_number_seq');
    insert into public.student_admission_numbers(user_id, admission_number)
    values (
      new.user_id,
      'NH-IND-' || case when length(next_number::text) < 8 then lpad(next_number::text, 8, '0') else next_number::text end
    )
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.assign_independent_student_admission_number() from public, anon, authenticated;
drop trigger if exists assign_independent_student_admission_number on public.student_enrolments;
create trigger assign_independent_student_admission_number
  after insert or update of status, institution_id
  on public.student_enrolments
  for each row
  execute function public.assign_independent_student_admission_number();

-- Backfill previously completed independent registrations without changing
-- institutional admission identifiers.
with eligible as (
  select distinct e.user_id
  from public.student_enrolments e
  join public.role_assignments ra
    on ra.user_id = e.user_id
   and ra.role = 'independent_student'
   and ra.status = 'active'
   and ra.institution_id is null
  where e.status = 'active'
    and e.institution_id is null
),
allocated as (
  select user_id, nextval('public.independent_student_admission_number_seq') as sequence_value
  from eligible
)
insert into public.student_admission_numbers(user_id, admission_number)
select user_id,
       'NH-IND-' || case when length(sequence_value::text) < 8 then lpad(sequence_value::text, 8, '0') else sequence_value::text end
from allocated
on conflict (user_id) do nothing;

create or replace function public.get_my_student_profile()
returns table (
  admission_number text,
  programme_name text,
  academic_level text,
  year_of_study text,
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
  with current_enrolment as (
    select e.user_id, e.institution_id, e.programme_id, e.learning_level_id, e.year_of_study
    from public.student_enrolments e
    where e.user_id = auth.uid() and e.status = 'active'
    order by e.created_at desc
    limit 1
  ),
  institution_record as (
    select r.identifier,
           coalesce(r.verified_data->>'fee_account_reference',
                    r.current_data->>'fee_account_reference') as fee_account_reference
    from public.institutional_records r
    where r.account_user_id = auth.uid()
      and r.account_type = 'student'
    order by r.updated_at desc
    limit 1
  ),
  fee_summary as (
    select
      coalesce(sum(i.subtotal) filter (where i.status in ('issued','partially_paid','paid')), 0)::numeric as total_fees,
      coalesce(sum(i.amount_paid) filter (where i.status in ('issued','partially_paid','paid')), 0)::numeric as total_fees_paid,
      coalesce(sum(i.subtotal - i.amount_paid) filter (where i.status in ('issued','partially_paid')), 0)::numeric as outstanding_balance
    from public.institution_fee_invoices i
    join current_enrolment e on e.user_id = i.student_id and e.institution_id = i.institution_id
  )
  select
    coalesce(sa.admission_number, ir.identifier),
    p.name,
    ll.name,
    e.year_of_study,
    inst.name,
    ir.fee_account_reference,
    fs.total_fees,
    fs.total_fees_paid,
    fs.outstanding_balance
  from current_enrolment e
  left join public.programmes p on p.id = e.programme_id
  left join public.learning_levels ll on ll.id = e.learning_level_id
  left join public.institutions inst on inst.id = e.institution_id
  left join public.student_admission_numbers sa on sa.user_id = e.user_id
  left join institution_record ir on true
  cross join fee_summary fs
  where auth.uid() is not null;
$$;

revoke all on function public.get_my_student_profile() from public, anon;
grant execute on function public.get_my_student_profile() to authenticated;
