-- Allow self-service independent lecturer accounts while keeping institution-employed
-- tutors/lecturers scoped to an institution and provisioned only through invitations.
begin;

alter table public.role_assignments
  drop constraint if exists role_assignments_role_check;
alter table public.role_assignments
  add constraint role_assignments_role_check
  check (role in ('independent_student','independent_lecturer','institutional_student','tutor','lecturer','institution_admin','institution_finance','global_admin'));

alter table public.role_assignments
  drop constraint if exists role_assignments_check;
alter table public.role_assignments
  add constraint role_assignments_institution_scope_check
  check (
    (role in ('independent_student','independent_lecturer','global_admin') and institution_id is null)
    or
    (role not in ('independent_student','independent_lecturer','global_admin') and institution_id is not null)
  );

create or replace function public.complete_independent_lecturer_registration()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  user_record record;
  inserted_role integer := 0;
begin
  if current_user_id is null then
    raise exception 'authentication required';
  end if;

  select id, email_confirmed_at, raw_user_meta_data
    into user_record
  from auth.users
  where id = current_user_id;

  if not found or user_record.email_confirmed_at is null then
    raise exception 'email verification required';
  end if;

  if user_record.raw_user_meta_data->>'registration_path' is distinct from 'independent_lecturer' then
    raise exception 'independent lecturer registration required';
  end if;

  if exists (
    select 1 from public.role_assignments
    where user_id = current_user_id
      and status = 'active'
      and role not in ('independent_lecturer','institution_staff','institution_finance')
  ) then
    raise exception 'account already has another active role';
  end if;

  if exists (
    select 1 from public.role_assignments
    where user_id = current_user_id
      and role = 'independent_lecturer'
      and status <> 'active'
  ) then
    raise exception 'independent lecturer account is not active';
  end if;

  insert into public.profiles(id, display_name)
  values (current_user_id, coalesce(user_record.raw_user_meta_data->>'display_name', ''))
  on conflict (id) do nothing;

  insert into public.role_assignments(user_id, role, institution_id, status)
  values (current_user_id, 'independent_lecturer', null, 'active')
  on conflict do nothing;

  get diagnostics inserted_role = row_count;

  if inserted_role > 0 then
    insert into public.audit_events(actor_id, action, target_type, target_id)
    values (current_user_id, 'independent_lecturer_account_completed', 'user', current_user_id::text);
  end if;
end;
$$;

revoke all on function public.complete_independent_lecturer_registration() from public, anon;
grant execute on function public.complete_independent_lecturer_registration() to authenticated;

commit;
