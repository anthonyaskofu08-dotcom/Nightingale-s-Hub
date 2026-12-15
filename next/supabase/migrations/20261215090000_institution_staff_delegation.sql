-- Institution staff delegation: scoped responsibilities without sharing the institution-admin account.
-- The institution administrator remains the only person who can grant or revoke delegated access.

alter table public.role_assignments
  drop constraint if exists role_assignments_role_check;
alter table public.role_assignments
  add constraint role_assignments_role_check
  check (role in (
    'independent_student',
    'independent_lecturer',
    'institutional_student',
    'tutor',
    'lecturer',
    'institution_admin',
    'institution_finance',
    'global_admin'
  ));

alter table public.role_assignments
  drop constraint if exists role_assignments_check;
alter table public.role_assignments
  add constraint role_assignments_check
  check (
    (role in ('independent_student','independent_lecturer','global_admin') and institution_id is null)
    or
    (role not in ('independent_student','independent_lecturer','global_admin') and institution_id is not null)
  );

create table if not exists public.institution_staff_access (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  access_profile text not null check (access_profile in (
    'registrar',
    'head_of_department',
    'examinations_officer'
  )),
  role_title text not null,
  programme_id uuid references public.programmes(id),
  status text not null default 'active' check (status in ('active','revoked')),
  granted_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (institution_id,user_id,access_profile),
  check ((status = 'active' and revoked_at is null) or (status = 'revoked' and revoked_at is not null))
);

create index if not exists institution_staff_access_user_idx
  on public.institution_staff_access(user_id,institution_id)
  where status = 'active';
create index if not exists institution_staff_access_institution_idx
  on public.institution_staff_access(institution_id,access_profile)
  where status = 'active';

alter table public.institution_staff_access enable row level security;
revoke all on public.institution_staff_access from public,anon,authenticated;
grant select on public.institution_staff_access to authenticated;

drop policy if exists institution_staff_access_read_self_or_admin on public.institution_staff_access;
create policy institution_staff_access_read_self_or_admin
  on public.institution_staff_access
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_active_institution_admin(institution_id)
    or public.is_global_admin()
  );

create schema if not exists private;
revoke all on schema private from public,anon,authenticated;
grant usage on schema private to authenticated;

create or replace function private.has_institution_permission(
  target_institution uuid,
  required_permission text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, private
as $function$
  select
    public.is_active_institution_admin(target_institution)
    or exists (
      select 1
      from public.institution_staff_access a
      where a.user_id = (select auth.uid())
        and a.institution_id = target_institution
        and a.status = 'active'
        and case a.access_profile
          when 'registrar' then required_permission = any(array[
            'institution.read','students.read','students.manage','records.read','records.manage',
            'invitations.manage','staff.read'
          ])
          when 'head_of_department' then required_permission = any(array[
            'institution.read','academics.read','academics.manage','staff.read','staff.manage',
            'assessments.read','timetable.read','timetable.manage'
          ])
          when 'examinations_officer' then required_permission = any(array[
            'institution.read','assessments.read','assessments.manage','records.read','timetable.read'
          ])
          else false
        end
    );
$function$;

revoke all on function private.has_institution_permission(uuid,text) from public,anon;
grant execute on function private.has_institution_permission(uuid,text) to authenticated;

create or replace function private.manage_institution_staff_access(
  p_action text,
  p_institution_id uuid,
  p_user_id uuid,
  p_access_profile text,
  p_role_title text default null,
  p_programme_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $function$
declare
  actor_id uuid := auth.uid();
  clean_title text;
  affected_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the institution administrator can delegate staff access';
  end if;

  if p_action not in ('grant','revoke') then
    raise exception 'Unsupported staff access action';
  end if;

  if p_access_profile not in ('registrar','head_of_department','examinations_officer') then
    raise exception 'Choose a supported institutional responsibility';
  end if;

  if p_action = 'grant' then
    if p_user_id is null or not exists (
      select 1 from auth.users u
      where u.id = p_user_id and u.email_confirmed_at is not null
    ) then
      raise exception 'Choose a verified staff account';
    end if;

    if not exists (
      select 1
      from public.role_assignments r
      join public.institution_memberships m
        on m.user_id = r.user_id
       and m.institution_id = r.institution_id
       and m.status = 'active'
      where r.user_id = p_user_id
        and r.institution_id = p_institution_id
        and r.role in ('lecturer','tutor')
        and r.status = 'active'
    ) then
      raise exception 'The person must first have an active lecturer or tutor account at this institution';
    end if;

    if p_programme_id is not null and not exists (
      select 1
      from public.institution_programme_offerings o
      where o.institution_id = p_institution_id
        and o.programme_id = p_programme_id
        and o.status = 'active'
    ) then
      raise exception 'Choose a programme offered by this institution';
    end if;

    clean_title := coalesce(
      nullif(left(trim(coalesce(p_role_title,'')),80),''),
      case p_access_profile
        when 'registrar' then 'Academic Registrar'
        when 'head_of_department' then 'Head of Department'
        when 'examinations_officer' then 'Examinations Officer'
      end
    );

    insert into public.institution_staff_access(
      institution_id,user_id,access_profile,role_title,programme_id,status,granted_by,revoked_at,updated_at
    )
    values (
      p_institution_id,p_user_id,p_access_profile,clean_title,p_programme_id,'active',actor_id,null,now()
    )
    on conflict (institution_id,user_id,access_profile)
    do update set
      role_title = excluded.role_title,
      programme_id = excluded.programme_id,
      status = 'active',
      granted_by = actor_id,
      revoked_at = null,
      updated_at = now()
    returning id into affected_id;

    insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values (
      actor_id,p_institution_id,'institution_staff_access_granted',
      'institution_staff_access',affected_id::text,
      jsonb_build_object('user_id',p_user_id,'access_profile',p_access_profile,'role_title',clean_title,'programme_id',p_programme_id)
    );

    return jsonb_build_object('status','granted','id',affected_id);
  end if;

  update public.institution_staff_access
     set status = 'revoked', revoked_at = now(), updated_at = now()
   where institution_id = p_institution_id
     and user_id = p_user_id
     and access_profile = p_access_profile
     and status = 'active'
  returning id into affected_id;

  if affected_id is null then
    raise exception 'No active delegated responsibility was found';
  end if;

  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values (
    actor_id,p_institution_id,'institution_staff_access_revoked',
    'institution_staff_access',affected_id::text,
    jsonb_build_object('user_id',p_user_id,'access_profile',p_access_profile)
  );

  return jsonb_build_object('status','revoked','id',affected_id);
end;
$function$;

revoke all on function private.manage_institution_staff_access(text,uuid,uuid,text,text,uuid) from public,anon;
grant execute on function private.manage_institution_staff_access(text,uuid,uuid,text,text,uuid) to authenticated;

create or replace function public.manage_institution_staff_access(
  p_action text,
  p_institution_id uuid,
  p_user_id uuid,
  p_access_profile text,
  p_role_title text default null,
  p_programme_id uuid default null
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, private
as $function$
  select private.manage_institution_staff_access(
    p_action,p_institution_id,p_user_id,p_access_profile,p_role_title,p_programme_id
  );
$function$;

revoke all on function public.manage_institution_staff_access(text,uuid,uuid,text,text,uuid) from public,anon;
grant execute on function public.manage_institution_staff_access(text,uuid,uuid,text,text,uuid) to authenticated;

-- Let delegated registrars manage student records and invitations, and let academic
-- leaders/examinations officers access only the records and assessments in their remit.
drop policy if exists institutions_read_published on public.institutions;
create policy institutions_read_published
  on public.institutions
  for select
  to authenticated
  using (
    status = 'published'
    or public.is_global_admin()
    or private.has_institution_permission(id,'institution.read')
  );

drop policy if exists records_read_scoped on public.institutional_records;
create policy records_read_scoped
  on public.institutional_records
  for select
  to authenticated
  using (
    public.is_global_admin()
    or account_user_id = (select auth.uid())
    or private.has_institution_permission(
      institution_id,
      case when account_type = 'student' then 'students.read' else 'staff.read' end
    )
    or private.has_institution_permission(institution_id,'records.read')
  );

drop policy if exists records_insert_admin on public.institutional_records;
create policy records_insert_admin
  on public.institutional_records
  for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and account_user_id is null
    and private.has_institution_permission(
      institution_id,
      case when account_type = 'student' then 'students.manage' else 'staff.manage' end
    )
  );

drop policy if exists records_update_admin on public.institutional_records;
create policy records_update_admin
  on public.institutional_records
  for update
  to authenticated
  using (
    account_user_id is null
    and private.has_institution_permission(
      institution_id,
      case when account_type = 'student' then 'students.manage' else 'staff.manage' end
    )
  )
  with check (
    account_user_id is null
    and private.has_institution_permission(
      institution_id,
      case when account_type = 'student' then 'students.manage' else 'staff.manage' end
    )
  );

drop policy if exists invitations_read_admin_status on public.institutional_invitations;
create policy invitations_read_admin_status
  on public.institutional_invitations
  for select
  to authenticated
  using (
    public.is_global_admin()
    or private.has_institution_permission(institution_id,'invitations.manage')
  );

drop policy if exists memberships_read_scoped on public.institution_memberships;
create policy memberships_read_scoped
  on public.institution_memberships
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_global_admin()
    or private.has_institution_permission(institution_id,'students.read')
    or private.has_institution_permission(institution_id,'staff.read')
  );

drop policy if exists tutor_authorizations_read on public.tutor_authorizations;
create policy tutor_authorizations_read
  on public.tutor_authorizations
  for select
  to authenticated
  using (
    tutor_user_id = (select auth.uid())
    or public.is_global_admin()
    or private.has_institution_permission(institution_id,'staff.read')
  );

drop policy if exists assignments_institution_admin_manage on public.assignments;
create policy assignments_institution_admin_manage
  on public.assignments
  for all
  to authenticated
  using (
    public.is_global_admin()
    or private.has_institution_permission(institution_id,'assessments.manage')
  )
  with check (
    public.is_global_admin()
    or private.has_institution_permission(institution_id,'assessments.manage')
  );

drop policy if exists assignments_institution_admin_read on public.assignments;
create policy assignments_institution_admin_read
  on public.assignments
  for select
  to authenticated
  using (
    public.is_global_admin()
    or private.has_institution_permission(institution_id,'assessments.read')
  );

drop policy if exists submissions_admin_read on public.assignment_submissions;
create policy submissions_admin_read
  on public.assignment_submissions
  for select
  to authenticated
  using (
    exists (
      select 1 from public.assignments a
      where a.id = assignment_submissions.assignment_id
        and (
          public.is_global_admin()
          or private.has_institution_permission(a.institution_id,'assessments.read')
        )
    )
  );

drop policy if exists reviews_admin_read on public.assignment_reviews;
create policy reviews_admin_read
  on public.assignment_reviews
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.assignment_submissions s
      join public.assignments a on a.id = s.assignment_id
      where s.id = assignment_reviews.submission_id
        and (
          public.is_global_admin()
          or private.has_institution_permission(a.institution_id,'assessments.read')
        )
    )
  );

drop policy if exists enrolments_read_scoped on public.student_enrolments;
create policy enrolments_read_scoped
  on public.student_enrolments
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_global_admin()
    or (
      institution_id is not null
      and private.has_institution_permission(institution_id,'students.read')
    )
  );

drop policy if exists offerings_read_published on public.institution_programme_offerings;
create policy offerings_read_published
  on public.institution_programme_offerings
  for select
  to authenticated
  using (
    (
      status = 'active'
      and exists (
        select 1 from public.institutions i
        where i.id = institution_programme_offerings.institution_id
          and i.status = 'published'
      )
    )
    or public.is_global_admin()
    or private.has_institution_permission(institution_id,'academics.read')
  );
