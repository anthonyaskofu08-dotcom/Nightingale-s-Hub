-- Institution staff delegation: scoped responsibilities without sharing the institution-admin account.
-- The institution administrator remains the only person who can grant or revoke delegated access.


-- Every institution receives a short, stable school code for staff sign-in.
alter table public.institutions add column if not exists school_code text;
update public.institutions
set school_code = 'NH-' || upper(substr(replace(id::text,'-',''),1,10))
where school_code is null or trim(school_code) = '';
alter table public.institutions
  alter column school_code set default ('NH-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)));
alter table public.institutions alter column school_code set not null;
create unique index if not exists institutions_school_code_unique
  on public.institutions(upper(trim(school_code)));

alter table public.role_assignments
  drop constraint if exists role_assignments_role_check;
alter table public.role_assignments
  add constraint role_assignments_role_check
  check (role in (
    'independent_student',
    'independent_lecturer',
    'independent_staff',
    'institution_staff',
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
    (role in ('independent_student','independent_lecturer','independent_staff','global_admin') and institution_id is null)
    or
    (role not in ('independent_student','independent_lecturer','independent_staff','global_admin') and institution_id is not null)
  );

create table if not exists public.institution_staff_access (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  access_profile text not null check (access_profile in (
    'registrar',
    'head_of_department',
    'finance_officer',
    'examinations_officer',
    'student_affairs_officer',
    'matron',
    'timetable_coordinator'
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


create table if not exists public.institution_staff_counters (
  institution_id uuid primary key references public.institutions(id) on delete cascade,
  next_value bigint not null default 1 check (next_value > 0)
);

create table if not exists public.institution_staff_directory (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  staff_number text not null,
  normalized_staff_number text not null,
  full_name text not null,
  department text not null default '',
  job_title text not null default '',
  status text not null default 'active' check (status in ('active','inactive','suspended')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(institution_id,user_id),
  unique(institution_id,normalized_staff_number)
);
create index if not exists institution_staff_directory_active_idx
  on public.institution_staff_directory(institution_id,status,staff_number);
alter table public.institution_staff_directory enable row level security;
alter table public.institution_staff_counters enable row level security;
revoke all on public.institution_staff_directory,public.institution_staff_counters from public,anon,authenticated;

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
            'invitations.manage'
          ])
          when 'head_of_department' then required_permission = any(array[
            'institution.read','academics.read','academics.manage','staff.read','staff.manage',
            'assessments.read','assessments.manage','timetable.read','timetable.manage','invitations.manage'
          ])
          when 'examinations_officer' then required_permission = any(array[
            'institution.read','assessments.read','assessments.manage','records.read','timetable.read'
          ])
          when 'finance_officer' then required_permission = any(array[
            'finance.view','finance.record','finance.reconcile'
          ])
          when 'student_affairs_officer' then required_permission = any(array[
            'institution.read','students.read','announcements.read','announcements.manage','notifications.read'
          ])
          when 'matron' then required_permission = any(array[
            'institution.read','hostels.read','hostels.manage'
          ])
          when 'timetable_coordinator' then required_permission = any(array[
            'institution.read','academics.read','timetable.read','timetable.manage'
          ])
          else false
        end
    );
$function$;

revoke all on function private.has_institution_permission(uuid,text) from public,anon;
grant execute on function private.has_institution_permission(uuid,text) to authenticated;

create or replace function private.has_institution_permission_for_actor(
  p_actor_id uuid,
  p_institution_id uuid,
  p_permission text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, private
as $function$
  select
    public.is_active_institution_admin_actor(p_actor_id,p_institution_id)
    or exists (
      select 1
      from public.institution_staff_access a
      join public.institution_memberships m
        on m.user_id = a.user_id
       and m.institution_id = a.institution_id
       and m.status = 'active'
      join public.institutions i
        on i.id = a.institution_id
       and i.status in ('approved','published')
      where a.user_id = p_actor_id
        and a.institution_id = p_institution_id
        and a.status = 'active'
        and case a.access_profile
          when 'registrar' then p_permission = any(array[
            'institution.read','students.read','students.manage','records.read','records.manage',
            'invitations.manage'
          ])
          when 'head_of_department' then p_permission = any(array[
            'institution.read','academics.read','academics.manage','staff.read','staff.manage',
            'assessments.read','assessments.manage','timetable.read','timetable.manage','invitations.manage'
          ])
          when 'examinations_officer' then p_permission = any(array[
            'institution.read','assessments.read','assessments.manage','records.read','timetable.read'
          ])
          when 'finance_officer' then p_permission = any(array[
            'finance.view','finance.record','finance.reconcile'
          ])
          when 'student_affairs_officer' then p_permission = any(array[
            'institution.read','students.read','announcements.read','announcements.manage','notifications.read'
          ])
          when 'matron' then p_permission = any(array[
            'institution.read','hostels.read','hostels.manage'
          ])
          when 'timetable_coordinator' then p_permission = any(array[
            'institution.read','academics.read','timetable.read','timetable.manage'
          ])
          else false
        end
    );
$function$;

revoke all on function private.has_institution_permission_for_actor(uuid,uuid,text) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.has_institution_permission_for_actor(uuid,uuid,text) to service_role;

create or replace function public.has_institution_permission_for_actor(
  p_actor_id uuid,
  p_institution_id uuid,
  p_permission text
)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, private
as $function$
  select private.has_institution_permission_for_actor(p_actor_id,p_institution_id,p_permission);
$function$;

revoke all on function public.has_institution_permission_for_actor(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.has_institution_permission_for_actor(uuid,uuid,text) to service_role;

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
  staff_sequence bigint;
  existing_staff_number text;
  affected_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the institution administrator can delegate staff access';
  end if;

  if p_action is null or p_action not in ('grant','revoke') then
    raise exception 'Unsupported staff access action';
  end if;

  if p_programme_id is not null then
    raise exception 'Programme-specific delegation is not enabled yet';
  end if;

  if p_access_profile is null or p_access_profile not in ('registrar','head_of_department','examinations_officer','finance_officer','student_affairs_officer','matron','timetable_coordinator') then
    raise exception 'Choose a supported institutional responsibility';
  end if;

  if p_action = 'grant' then
    if p_user_id is null or not exists (
      select 1 from auth.users u
      where u.id = p_user_id and u.email_confirmed_at is not null
    ) then
      raise exception 'Choose a verified staff account';
    end if;

    if exists (
      select 1 from public.role_assignments r
      where r.user_id = p_user_id and r.status = 'active'
        and (
          r.role in ('global_admin','independent_student')
          or r.role in ('institution_admin','institution_finance')
          or (r.institution_id=p_institution_id and r.role='institutional_student')
        )
    ) then
      raise exception 'Student, finance and platform administrator accounts cannot be assigned a delegated school staff role';
    end if;

    if exists (
      select 1 from public.institution_staff_access a
      where a.user_id=p_user_id and a.status='active' and a.institution_id<>p_institution_id
    ) then
      raise exception 'This staff account already has delegated responsibilities at another institution. Revoke those first before assigning a new institution.';
    end if;

    if not (
      exists (
        select 1 from public.role_assignments r
        where r.user_id = p_user_id and r.role in ('independent_staff','independent_lecturer')
          and r.institution_id is null and r.status = 'active'
      )
      or exists (
        select 1 from public.role_assignments r
        where r.user_id = p_user_id
          and r.institution_id = p_institution_id
          and r.role in ('lecturer','tutor','institution_staff')
          and r.status = 'active'
      )
    ) then
      raise exception 'The person needs a verified independent lecturer or school staff account, or an active lecturer/tutor account at this institution';
    end if;

    insert into public.institution_memberships(institution_id,user_id,status)
    values(p_institution_id,p_user_id,'active')
    on conflict (institution_id,user_id) do update set status='active';

    -- An independent lecturer keeps one login and gains an institution-scoped
    -- lecturer role so the school can allocate teaching units to that account.
    if exists (
      select 1 from public.role_assignments r
      where r.user_id=p_user_id and r.role='independent_lecturer'
        and r.institution_id is null and r.status='active'
    ) then
      insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
      values(p_user_id,'lecturer',p_institution_id,'active',actor_id)
      on conflict do nothing;
    end if;

    update public.role_assignments
       set status='active',granted_by=actor_id
     where user_id=p_user_id and institution_id=p_institution_id and role='institution_staff';
    if not found then
      insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
      values(p_user_id,'institution_staff',p_institution_id,'active',actor_id)
      on conflict do nothing;
    end if;

    if p_access_profile='finance_officer' then
      if to_regprocedure('public.grant_institution_finance_access(uuid,uuid,text[])') is null then
        raise exception 'The institution finance backend must be deployed before assigning a Finance Officer';
      end if;
      perform public.grant_institution_finance_access(p_institution_id,p_user_id,array['view','record','reconcile']);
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
        when 'finance_officer' then 'Finance Officer'
        when 'student_affairs_officer' then 'Student Affairs Officer'
        when 'matron' then 'Matron / Hostel Warden'
        when 'timetable_coordinator' then 'Timetable Coordinator'
      end
    );

    select d.staff_number into existing_staff_number
    from public.institution_staff_directory d
    where d.institution_id=p_institution_id and d.user_id=p_user_id
    for update;

    if existing_staff_number is null then
      insert into public.institution_staff_counters(institution_id,next_value)
      values(p_institution_id,1)
      on conflict(institution_id) do nothing;
      update public.institution_staff_counters
         set next_value=next_value+1
       where institution_id=p_institution_id
       returning next_value-1 into staff_sequence;

      insert into public.institution_staff_directory(
        institution_id,user_id,staff_number,normalized_staff_number,full_name,job_title,status,created_by
      )
      select p_institution_id,p_user_id,
        'STF-' || lpad(staff_sequence::text,4,'0'),
        'stf' || lpad(staff_sequence::text,4,'0'),
        coalesce(nullif(trim(pr.display_name),''),nullif(trim(u.raw_user_meta_data->>'display_name'),''),u.email),
        clean_title,'active',actor_id
      from auth.users u left join public.profiles pr on pr.id=u.id
      where u.id=p_user_id
      on conflict(institution_id,user_id) do update
        set full_name=excluded.full_name,job_title=excluded.job_title,status='active',updated_at=now()
      returning staff_number into existing_staff_number;
    else
      update public.institution_staff_directory d
      set full_name=coalesce(nullif(trim(pr.display_name),''),nullif(trim(u.raw_user_meta_data->>'display_name'),''),u.email),
          job_title=case when d.job_title is null or trim(d.job_title)='' or d.job_title='School staff member' then clean_title else d.job_title end,
          status='active',updated_at=now()
      from auth.users u left join public.profiles pr on pr.id=u.id
      where d.institution_id=p_institution_id and d.user_id=p_user_id and u.id=p_user_id;
    end if;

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

  if p_access_profile='finance_officer'
    and to_regprocedure('public.revoke_institution_finance_access(uuid,uuid,text[])') is not null then
    perform public.revoke_institution_finance_access(p_institution_id,p_user_id,array['view','record','reconcile']);
  end if;

  if not exists (
    select 1 from public.institution_staff_access
    where institution_id=p_institution_id and user_id=p_user_id and status='active'
  ) then
    update public.institution_staff_directory
       set status='inactive',updated_at=now()
     where institution_id=p_institution_id and user_id=p_user_id
       and not exists (
         select 1 from public.role_assignments r
         where r.institution_id=p_institution_id and r.user_id=p_user_id
           and r.role in ('lecturer','tutor') and r.status='active'
       );
    update public.role_assignments
       set status='revoked'
     where institution_id=p_institution_id and user_id=p_user_id and role='institution_staff' and status='active';
    if not exists (
      select 1 from public.role_assignments
      where institution_id=p_institution_id and user_id=p_user_id
        and role in ('lecturer','tutor') and status='active'
    ) then
      update public.institution_memberships
         set status='ended'
       where institution_id=p_institution_id and user_id=p_user_id and status='active';
    end if;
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


-- The service-role Edge Functions pass an actor only after verifying the user's JWT.
-- Direct authenticated RPC callers must identify themselves; they cannot nominate another administrator.
create or replace function public.manage_institution_programme(
  p_actor_id uuid,
  p_institution_id uuid,
  p_action text,
  p_programme_id uuid default null,
  p_offering_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $function$
declare result_id uuid;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;
  if not private.has_institution_permission_for_actor(p_actor_id,p_institution_id,'academics.manage') then
    raise exception 'forbidden';
  end if;
  if p_action='add' then
    if not exists(select 1 from public.programmes where id=p_programme_id and active) then raise exception 'programme unavailable'; end if;
    insert into public.institution_programme_offerings(institution_id,programme_id,status)
    values(p_institution_id,p_programme_id,'active') returning id into result_id;
  elsif p_action in ('activate','deactivate') then
    update public.institution_programme_offerings
       set status=case when p_action='activate' then 'active' else 'inactive' end
     where id=p_offering_id and institution_id=p_institution_id
     returning id into result_id;
    if result_id is null then raise exception 'programme offering unavailable'; end if;
  else
    raise exception 'invalid programme action';
  end if;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id)
  values(p_actor_id,p_institution_id,'institution_programme_'||p_action,'institution_programme_offering',result_id::text);
  return result_id;
end;
$function$;

create or replace function public.create_institutional_invitation(
  p_actor_id uuid,
  p_institution_id uuid,
  p_record_id uuid,
  p_account_type text,
  p_token_hash text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $function$
declare rec record; invitation_id uuid; required_permission text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;
  if p_account_type not in ('student','tutor') then raise exception 'invalid account type'; end if;
  required_permission := case when p_account_type='student' then 'students.manage' else 'staff.manage' end;
  if not private.has_institution_permission_for_actor(p_actor_id,p_institution_id,required_permission)
    or not private.has_institution_permission_for_actor(p_actor_id,p_institution_id,'invitations.manage') then
    raise exception 'forbidden';
  end if;
  select * into rec
  from public.institutional_records
  where id=p_record_id and institution_id=p_institution_id
  for update;
  if not found or rec.account_type<>p_account_type or rec.account_user_id is not null or rec.verification_status<>'verified' then
    raise exception 'record unavailable';
  end if;
  update public.institutional_invitations
     set revoked_at=now()
   where record_id=rec.id and consumed_at is null and revoked_at is null and expires_at<=now();
  insert into public.institutional_invitations(
    institution_id,record_id,account_type,intended_identifier,token_hash,expires_at,created_by
  )
  values(p_institution_id,rec.id,p_account_type,rec.identifier,p_token_hash,p_expires_at,p_actor_id)
  returning id into invitation_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,p_institution_id,'invitation_created','institutional_invitation',invitation_id::text,
    jsonb_build_object('account_type',p_account_type,'identifier_suffix',right(rec.identifier,3),'expires_at',p_expires_at)
  );
  return invitation_id;
end;
$function$;

create or replace function public.sync_tutor_authorizations(
  p_actor_id uuid,
  p_record_id uuid
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $function$
declare rec record; affected integer;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;
  select * into rec from public.institutional_records where id=p_record_id for update;
  if not found or rec.account_type<>'tutor' or rec.account_user_id is null or rec.verification_status<>'verified' then
    raise exception 'verified linked tutor record required';
  end if;
  if not private.has_institution_permission_for_actor(p_actor_id,rec.institution_id,'staff.manage') then
    raise exception 'forbidden';
  end if;
  if not exists(
    select 1 from public.role_assignments
    where user_id=rec.account_user_id and institution_id=rec.institution_id
      and role in ('tutor','lecturer') and status='active'
  ) then raise exception 'tutor account is inactive'; end if;
  if nullif(trim(coalesce(rec.current_data->>'subjects','')),'') is null then
    raise exception 'no verified subjects';
  end if;
  update public.tutor_authorizations
     set status='revoked',revoked_at=now()
   where tutor_user_id=rec.account_user_id and institution_id=rec.institution_id and status='active';
  insert into public.tutor_authorizations(institution_id,tutor_user_id,subject_name,granted_by)
  select rec.institution_id,rec.account_user_id,trim(subject),p_actor_id
  from unnest(string_to_array(rec.current_data->>'subjects',',')) as subjects(subject)
  where trim(subject)<>'';
  get diagnostics affected = row_count;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,rec.institution_id,'tutor_subject_authorizations_updated','institutional_record',rec.id::text,
    jsonb_build_object('active_subject_count',affected)
  );
  return affected;
end;
$function$;


create or replace function public.create_institutional_record(
  p_actor_id uuid,
  p_institution_id uuid,
  p_account_type text,
  p_identifier text,
  p_data jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $function$
declare record_id uuid; norm text; programme_id uuid; level_id uuid; required_permission text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  if p_account_type not in ('student','tutor') or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'invalid record'; end if;
  required_permission := case when p_account_type='student' then 'students.manage' else 'staff.manage' end;
  if not private.has_institution_permission_for_actor(p_actor_id,p_institution_id,required_permission) then raise exception 'forbidden'; end if;
  norm := lower(regexp_replace(normalize(trim(coalesce(p_identifier,'')),NFKC),'[-[:space:]]+','','g'));
  if norm='' or length(norm)>100 or length(trim(coalesce(p_data->>'full_name',''))) not between 1 and 200 then raise exception 'invalid record'; end if;
  if p_account_type='student' then
    programme_id := (p_data->>'programme_id')::uuid;
    level_id := (p_data->>'learning_level_id')::uuid;
    if not exists(
      select 1 from public.programmes p
      join public.institution_programme_offerings o on o.programme_id=p.id
      where p.id=programme_id and p.active and o.institution_id=p_institution_id and o.status='active'
    ) or not exists(select 1 from public.learning_levels where id=level_id and active) then
      raise exception 'academic assignment unavailable';
    end if;
  end if;
  insert into public.institutional_records(
    institution_id,account_type,identifier,original_data,current_data,verification_status,source,created_by,updated_by
  )
  values(p_institution_id,p_account_type,trim(p_identifier),p_data,p_data,'pending','manual',p_actor_id,p_actor_id)
  returning id into record_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,p_institution_id,'institutional_record_created','institutional_record',record_id::text,
    jsonb_build_object('account_type',p_account_type,'identifier_suffix',right(trim(p_identifier),3),'source','manual')
  );
  return record_id;
end;
$function$;

create or replace function public.update_institutional_record(
  p_actor_id uuid,
  p_record_id uuid,
  p_next_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $function$
declare rec record; next_status text; fields jsonb; required_permission text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  select * into rec from public.institutional_records where id=p_record_id for update;
  if not found then raise exception 'record unavailable'; end if;
  required_permission := case when rec.account_type='student' then 'students.manage' else 'staff.manage' end;
  if not private.has_institution_permission_for_actor(p_actor_id,rec.institution_id,required_permission) then raise exception 'forbidden'; end if;
  if p_next_data is null or jsonb_typeof(p_next_data) is distinct from 'object' or nullif(trim(p_next_data->>'full_name'),'') is null then raise exception 'invalid record data'; end if;
  if p_next_data ?| array['identifier','institution_id','account_user_id','account_type','verification_status','verified_data'] then raise exception 'protected record field'; end if;
  next_status := case when rec.account_user_id is null then 'pending' else 'needs_review' end;
  select coalesce(jsonb_agg(key order by key),'[]'::jsonb) into fields
  from (
    select keys.key
    from jsonb_object_keys(rec.current_data || p_next_data) as keys(key)
    where rec.current_data->keys.key is distinct from p_next_data->keys.key
  ) changed;
  if fields='[]'::jsonb then
    return jsonb_build_object('updated',false,'verificationStatus',rec.verification_status,'changedFields',fields);
  end if;
  update public.institutional_records
     set current_data=p_next_data,verification_status=next_status,updated_by=p_actor_id,updated_at=now()
   where id=rec.id;
  insert into public.institutional_record_change_log(record_id,actor_id,changed_fields,previous_data,next_data)
  values(rec.id,p_actor_id,fields,rec.current_data,p_next_data);
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(
    p_actor_id,rec.institution_id,'institutional_record_corrected','institutional_record',rec.id::text,
    jsonb_build_object('fields',fields,'linked_account',rec.account_user_id is not null)
  );
  return jsonb_build_object('updated',true,'verificationStatus',next_status,'changedFields',fields);
end;
$function$;

create or replace function public.verify_institutional_record_and_issue_setup(
  p_actor_id uuid,
  p_record_id uuid,
  p_token_hash text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $function$
declare rec record; required_permission text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  select * into rec from public.institutional_records where id=p_record_id for update;
  if not found then raise exception 'record unavailable'; end if;
  required_permission := case when rec.account_type='student' then 'students.manage' else 'staff.manage' end;
  if not private.has_institution_permission_for_actor(p_actor_id,rec.institution_id,required_permission) then raise exception 'forbidden'; end if;
  if rec.verification_status not in ('pending','needs_review','verified') then raise exception 'record requires review'; end if;
  if rec.verification_status<>'verified' then
    update public.institutional_records
       set verification_status='verified',verified_data=rec.current_data,updated_by=p_actor_id,updated_at=now()
     where id=rec.id;
    insert into public.institutional_record_change_log(record_id,actor_id,changed_fields,previous_data,next_data)
    values(
      rec.id,p_actor_id,'["verification_status","verified_data"]'::jsonb,
      jsonb_build_object('verification_status',rec.verification_status,'verified_data',rec.verified_data),
      jsonb_build_object('verification_status','verified','verified_data',rec.current_data)
    );
  end if;
  if rec.account_user_id is null then
    update public.institutional_account_tokens set revoked_at=now()
    where record_id=rec.id and consumed_at is null and revoked_at is null and expires_at<=now();
    insert into public.institutional_account_tokens(institution_id,record_id,token_hash,expires_at,created_by)
    values(rec.institution_id,rec.id,p_token_hash,p_expires_at,p_actor_id);
    insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(
      p_actor_id,rec.institution_id,'official_record_verified_and_setup_link_issued',
      'institutional_record',rec.id::text,jsonb_build_object('expires_at',p_expires_at)
    );
    return jsonb_build_object('verified',true,'setupIssued',true);
  end if;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id)
  values(p_actor_id,rec.institution_id,'linked_official_record_reverified','institutional_record',rec.id::text);
  return jsonb_build_object('verified',true,'setupIssued',false);
end;
$function$;

create or replace function public.revoke_institutional_token(
  p_actor_id uuid,
  p_token_id uuid,
  p_kind text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private
as $function$
declare target_institution uuid; target_record uuid; target_account_type text; changed_id uuid; required_permission text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  if p_kind='invitation' then
    select institution_id,record_id into target_institution,target_record
    from public.institutional_invitations where id=p_token_id for update;
  elsif p_kind='setup' then
    select institution_id,record_id into target_institution,target_record
    from public.institutional_account_tokens where id=p_token_id for update;
  else
    raise exception 'invalid token type';
  end if;
  if target_institution is null then raise exception 'token unavailable'; end if;
  select account_type into target_account_type from public.institutional_records where id=target_record and institution_id=target_institution;
  required_permission := case when target_account_type='student' then 'students.manage' else 'staff.manage' end;
  if not private.has_institution_permission_for_actor(p_actor_id,target_institution,required_permission)
    or not private.has_institution_permission_for_actor(p_actor_id,target_institution,'invitations.manage') then
    raise exception 'forbidden';
  end if;
  if p_kind='invitation' then
    update public.institutional_invitations set revoked_at=now()
    where id=p_token_id and consumed_at is null and revoked_at is null returning id into changed_id;
  else
    update public.institutional_account_tokens set revoked_at=now()
    where id=p_token_id and consumed_at is null and revoked_at is null returning id into changed_id;
  end if;
  if changed_id is null then raise exception 'token unavailable'; end if;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id)
  values(
    p_actor_id,target_institution,
    case when p_kind='invitation' then 'invitation_revoked' else 'setup_link_revoked' end,
    case when p_kind='invitation' then 'institutional_invitation' else 'institutional_account_token' end,
    p_token_id::text
  );
  return true;
end;
$function$;


-- Enable delegated academic, timetable and examination responsibilities when
-- those later-stage modules are present. This is conditional because the live
-- project is currently behind the repository migration set.
do $delegated_module_policies$
begin
  if to_regclass('public.institution_academic_terms') is not null then
    execute 'drop policy if exists institution_terms_insert_admin on public.institution_academic_terms';
    execute 'create policy institution_terms_insert_admin on public.institution_academic_terms for insert to authenticated with check ((public.is_global_admin() or private.has_institution_permission(institution_id,''academics.manage'')) and created_by = (select auth.uid()))';
    execute 'drop policy if exists institution_terms_update_admin on public.institution_academic_terms';
    execute 'create policy institution_terms_update_admin on public.institution_academic_terms for update to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''academics.manage'')) with check (public.is_global_admin() or private.has_institution_permission(institution_id,''academics.manage''))';
    execute 'drop policy if exists institution_terms_delete_admin on public.institution_academic_terms';
    execute 'create policy institution_terms_delete_admin on public.institution_academic_terms for delete to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''academics.manage''))';
  end if;

  if to_regclass('public.institution_unit_offerings') is not null then
    execute 'drop policy if exists unit_offerings_insert_admin on public.institution_unit_offerings';
    execute 'create policy unit_offerings_insert_admin on public.institution_unit_offerings for insert to authenticated with check ((public.is_global_admin() or private.has_institution_permission(institution_id,''academics.manage'')) and created_by = (select auth.uid()) and exists (select 1 from public.institution_academic_terms t where t.id = institution_unit_offerings.academic_term_id and t.institution_id = institution_unit_offerings.institution_id) and exists (select 1 from public.academic_units u where u.id = institution_unit_offerings.academic_unit_id and u.active and u.programme_id = institution_unit_offerings.programme_id and u.learning_level_id = institution_unit_offerings.learning_level_id))';
    execute 'drop policy if exists unit_offerings_update_admin on public.institution_unit_offerings';
    execute 'create policy unit_offerings_update_admin on public.institution_unit_offerings for update to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''academics.manage'')) with check ((public.is_global_admin() or private.has_institution_permission(institution_id,''academics.manage'')) and exists (select 1 from public.institution_academic_terms t where t.id = institution_unit_offerings.academic_term_id and t.institution_id = institution_unit_offerings.institution_id) and exists (select 1 from public.academic_units u where u.id = institution_unit_offerings.academic_unit_id and u.active and u.programme_id = institution_unit_offerings.programme_id and u.learning_level_id = institution_unit_offerings.learning_level_id))';
    execute 'drop policy if exists unit_offerings_delete_admin on public.institution_unit_offerings';
    execute 'create policy unit_offerings_delete_admin on public.institution_unit_offerings for delete to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''academics.manage''))';
  end if;

  if to_regclass('public.student_unit_enrolments') is not null then
    execute 'drop policy if exists student_unit_enrolments_read_scoped on public.student_unit_enrolments';
    execute 'create policy student_unit_enrolments_read_scoped on public.student_unit_enrolments for select to authenticated using (student_id = (select auth.uid()) or public.is_global_admin() or private.has_institution_permission(institution_id,''students.read'') or exists (select 1 from public.lecturer_unit_allocations la where la.lecturer_id = (select auth.uid()) and la.unit_offering_id = student_unit_enrolments.unit_offering_id and la.status = ''active''))';
    execute 'drop policy if exists student_unit_enrolments_manage_admin on public.student_unit_enrolments';
    execute 'create policy student_unit_enrolments_manage_admin on public.student_unit_enrolments for all to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''students.manage'')) with check ((public.is_global_admin() or private.has_institution_permission(institution_id,''students.manage'')) and exists (select 1 from public.institution_unit_offerings o where o.id = unit_offering_id and o.institution_id = student_unit_enrolments.institution_id and o.status = ''active'') and public.is_active_academic_member(student_unit_enrolments.student_id,student_unit_enrolments.institution_id,''institutional_student'') and exists (select 1 from public.student_enrolments se join public.institution_unit_offerings o on o.id = student_unit_enrolments.unit_offering_id where se.user_id = student_unit_enrolments.student_id and se.institution_id = student_unit_enrolments.institution_id and se.programme_id = o.programme_id and se.learning_level_id = o.learning_level_id and se.status = ''active'' and (se.year_of_study is null or se.year_of_study = o.year_of_study::text)))';
  end if;

  if to_regclass('public.lecturer_unit_allocations') is not null then
    execute 'drop policy if exists lecturer_allocations_read_scoped on public.lecturer_unit_allocations';
    execute 'create policy lecturer_allocations_read_scoped on public.lecturer_unit_allocations for select to authenticated using ((lecturer_id = (select auth.uid()) and (public.is_active_academic_member(lecturer_id,institution_id,''tutor'') or public.is_active_academic_member(lecturer_id,institution_id,''lecturer''))) or public.is_global_admin() or private.has_institution_permission(institution_id,''staff.read''))';
    execute 'drop policy if exists lecturer_allocations_insert_admin on public.lecturer_unit_allocations';
    execute 'create policy lecturer_allocations_insert_admin on public.lecturer_unit_allocations for insert to authenticated with check ((public.is_global_admin() or private.has_institution_permission(institution_id,''staff.manage'')) and allocated_by = (select auth.uid()) and exists (select 1 from public.institution_unit_offerings o where o.id = lecturer_unit_allocations.unit_offering_id and o.institution_id = lecturer_unit_allocations.institution_id) and (public.is_active_academic_member(lecturer_unit_allocations.lecturer_id,lecturer_unit_allocations.institution_id,''tutor'') or public.is_active_academic_member(lecturer_unit_allocations.lecturer_id,lecturer_unit_allocations.institution_id,''lecturer'')))';
    execute 'drop policy if exists lecturer_allocations_update_admin on public.lecturer_unit_allocations';
    execute 'create policy lecturer_allocations_update_admin on public.lecturer_unit_allocations for update to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''staff.manage'')) with check ((public.is_global_admin() or private.has_institution_permission(institution_id,''staff.manage'')) and exists (select 1 from public.institution_unit_offerings o where o.id = lecturer_unit_allocations.unit_offering_id and o.institution_id = lecturer_unit_allocations.institution_id) and (public.is_active_academic_member(lecturer_unit_allocations.lecturer_id,lecturer_unit_allocations.institution_id,''tutor'') or public.is_active_academic_member(lecturer_unit_allocations.lecturer_id,lecturer_unit_allocations.institution_id,''lecturer'')))';
    execute 'drop policy if exists lecturer_allocations_delete_admin on public.lecturer_unit_allocations';
    execute 'create policy lecturer_allocations_delete_admin on public.lecturer_unit_allocations for delete to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''staff.manage''))';
  end if;

  if to_regprocedure('public.can_manage_class_session(uuid,uuid)') is not null then
    execute $function$
      create or replace function public.can_manage_class_session(target_offering uuid,target_institution uuid)
      returns boolean language sql stable security definer set search_path=pg_catalog,public,private as $body$
        select public.is_global_admin()
          or private.has_institution_permission(target_institution,'timetable.manage')
          or exists(
            select 1 from public.lecturer_unit_allocations la
            where la.unit_offering_id=target_offering and la.lecturer_id=auth.uid() and la.status='active'
              and (public.is_active_academic_member(auth.uid(),target_institution,'tutor') or public.is_active_academic_member(auth.uid(),target_institution,'lecturer'))
          );
      $body$;
    $function$;
    execute 'revoke all on function public.can_manage_class_session(uuid,uuid) from public,anon';
    execute 'grant execute on function public.can_manage_class_session(uuid,uuid) to authenticated';
  end if;

  if to_regprocedure('public.can_access_live_class_session(uuid)') is not null then
    execute $function$
      create or replace function public.can_access_live_class_session(target_session uuid)
      returns boolean language sql stable security definer set search_path=pg_catalog,public,private as $body$
        select auth.uid() is not null and exists (
          select 1 from public.institution_class_sessions s
          where s.id=target_session and s.status='scheduled'
            and (
              public.is_global_admin()
              or private.has_institution_permission(s.institution_id,'timetable.read')
              or exists (
                select 1 from public.lecturer_unit_allocations la
                join public.institution_memberships im on im.institution_id=s.institution_id and im.user_id=la.lecturer_id and im.status='active'
                join public.role_assignments ra on ra.user_id=la.lecturer_id and ra.institution_id=s.institution_id and ra.role in ('lecturer','tutor') and ra.status='active'
                where la.unit_offering_id=s.unit_offering_id and la.lecturer_id=auth.uid() and la.status='active'
              )
              or exists (
                select 1 from public.student_unit_enrolments se
                join public.institution_memberships im on im.institution_id=s.institution_id and im.user_id=se.student_id and im.status='active'
                join public.role_assignments ra on ra.user_id=se.student_id and ra.institution_id=s.institution_id and ra.role='institutional_student' and ra.status='active'
                where se.unit_offering_id=s.unit_offering_id and se.student_id=auth.uid() and se.status='enrolled'
              )
            )
        );
      $body$;
    $function$;
    execute 'revoke all on function public.can_access_live_class_session(uuid) from public,anon';
    execute 'grant execute on function public.can_access_live_class_session(uuid) to authenticated';
  end if;

  if to_regclass('public.institution_announcements') is not null then
    execute 'drop policy if exists institution_announcements_read_scoped on public.institution_announcements';
    execute 'create policy institution_announcements_read_scoped on public.institution_announcements for select to authenticated using (public.is_global_admin() or public.is_active_institution_admin(institution_id) or private.has_institution_permission(institution_id,''announcements.read'') or (status=''published'' and exists(select 1 from public.institution_memberships im where im.user_id=auth.uid() and im.institution_id=institution_announcements.institution_id and im.status=''active'') and exists(select 1 from public.role_assignments ra where ra.user_id=auth.uid() and ra.institution_id=institution_announcements.institution_id and ra.status=''active'' and (audience=''all'' or (audience=''students'' and ra.role=''institutional_student'') or (audience=''staff'' and ra.role in (''tutor'',''lecturer'',''institution_admin'',''institution_staff'',''institution_finance''))))))';
    execute 'drop policy if exists institution_announcements_insert_admin on public.institution_announcements';
    execute 'create policy institution_announcements_insert_admin on public.institution_announcements for insert to authenticated with check ((public.is_active_institution_admin(institution_id) or private.has_institution_permission(institution_id,''announcements.manage'')) and created_by=auth.uid() and updated_by=auth.uid() and status=''draft'' and published_at is null)';
    execute 'drop policy if exists institution_announcements_update_admin on public.institution_announcements';
    execute 'create policy institution_announcements_update_admin on public.institution_announcements for update to authenticated using ((public.is_active_institution_admin(institution_id) or private.has_institution_permission(institution_id,''announcements.manage'')) and status=''draft'') with check ((public.is_active_institution_admin(institution_id) or private.has_institution_permission(institution_id,''announcements.manage'')) and updated_by=auth.uid() and ((status=''draft'' and published_at is null) or (status=''published'' and published_at is not null)))';
  end if;

  if to_regclass('public.assessments') is not null then
    execute 'drop policy if exists assessments_delegated_read on public.assessments';
    execute 'create policy assessments_delegated_read on public.assessments for select to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.read''))';
    execute 'drop policy if exists assessments_delegated_insert on public.assessments';
    execute 'create policy assessments_delegated_insert on public.assessments for insert to authenticated with check (created_by = (select auth.uid()) and (public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.manage'')))';
    execute 'drop policy if exists assessments_delegated_update on public.assessments';
    execute 'create policy assessments_delegated_update on public.assessments for update to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.manage'')) with check (public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.manage''))';
    execute 'drop policy if exists assessments_delegated_delete on public.assessments';
    execute 'create policy assessments_delegated_delete on public.assessments for delete to authenticated using (status = ''draft'' and (public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.manage'')))';
  end if;

  if to_regclass('public.assessment_questions') is not null then
    execute 'drop policy if exists assessment_questions_delegated_read on public.assessment_questions';
    execute 'create policy assessment_questions_delegated_read on public.assessment_questions for select to authenticated using (public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.read''))';
    execute 'drop policy if exists assessment_questions_delegated_insert on public.assessment_questions';
    execute 'create policy assessment_questions_delegated_insert on public.assessment_questions for insert to authenticated with check (author_id = (select auth.uid()) and (public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.manage'')))';
    execute 'drop policy if exists assessment_questions_delegated_update on public.assessment_questions';
    execute 'create policy assessment_questions_delegated_update on public.assessment_questions for update to authenticated using ((public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.manage'')) and not exists (select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id where i.question_id=assessment_questions.id and a.status in (''published'',''scheduled''))) with check ((public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.manage'')) and not exists (select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id where i.question_id=assessment_questions.id and a.status in (''published'',''scheduled'')))';
    execute 'drop policy if exists assessment_questions_delegated_delete on public.assessment_questions';
    execute 'create policy assessment_questions_delegated_delete on public.assessment_questions for delete to authenticated using ((public.is_global_admin() or private.has_institution_permission(institution_id,''assessments.manage'')) and not exists (select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id where i.question_id=assessment_questions.id and a.status in (''published'',''scheduled'')))';
  end if;

  if to_regclass('public.assessment_items') is not null then
    execute 'drop policy if exists assessment_items_delegated_read on public.assessment_items';
    execute 'create policy assessment_items_delegated_read on public.assessment_items for select to authenticated using (exists (select 1 from public.assessments a where a.id=assessment_id and (public.is_global_admin() or private.has_institution_permission(a.institution_id,''assessments.read''))))';
    execute 'drop policy if exists assessment_items_delegated_insert on public.assessment_items';
    execute 'create policy assessment_items_delegated_insert on public.assessment_items for insert to authenticated with check (exists (select 1 from public.assessments a where a.id=assessment_id and a.status=''draft'' and (public.is_global_admin() or private.has_institution_permission(a.institution_id,''assessments.manage''))))';
    execute 'drop policy if exists assessment_items_delegated_delete on public.assessment_items';
    execute 'create policy assessment_items_delegated_delete on public.assessment_items for delete to authenticated using (exists (select 1 from public.assessments a where a.id=assessment_id and a.status=''draft'' and (public.is_global_admin() or private.has_institution_permission(a.institution_id,''assessments.manage''))))';
  end if;

  if to_regclass('public.assessment_attempts') is not null then
    execute 'drop policy if exists assessment_attempts_delegated_read on public.assessment_attempts';
    execute 'create policy assessment_attempts_delegated_read on public.assessment_attempts for select to authenticated using (exists (select 1 from public.assessments a where a.id=assessment_id and (public.is_global_admin() or private.has_institution_permission(a.institution_id,''assessments.read''))))';
  end if;
  if to_regclass('public.assessment_attempt_items') is not null then
    execute 'drop policy if exists assessment_attempt_items_delegated_read on public.assessment_attempt_items';
    execute 'create policy assessment_attempt_items_delegated_read on public.assessment_attempt_items for select to authenticated using (exists (select 1 from public.assessment_attempts x join public.assessments a on a.id=x.assessment_id where x.id=attempt_id and (public.is_global_admin() or private.has_institution_permission(a.institution_id,''assessments.read''))))';
  end if;
  if to_regclass('public.assessment_attempt_responses') is not null then
    execute 'drop policy if exists assessment_responses_delegated_read on public.assessment_attempt_responses';
    execute 'create policy assessment_responses_delegated_read on public.assessment_attempt_responses for select to authenticated using (exists (select 1 from public.assessment_attempts x join public.assessments a on a.id=x.assessment_id where x.id=attempt_id and (public.is_global_admin() or private.has_institution_permission(a.institution_id,''assessments.read''))))';
  end if;
  if to_regclass('public.assessment_audit_events') is not null then
    execute 'drop policy if exists assessment_audit_delegated_read on public.assessment_audit_events';
    execute 'create policy assessment_audit_delegated_read on public.assessment_audit_events for select to authenticated using (exists (select 1 from public.assessments a where a.id=assessment_id and (public.is_global_admin() or private.has_institution_permission(a.institution_id,''assessments.read''))))';
  end if;
end;
$delegated_module_policies$;


do $delegated_assessment_functions$
begin
  if to_regprocedure('public.publish_assessment(uuid)') is not null then
    execute $function$
      create or replace function public.publish_assessment(p_assessment_id uuid)
      returns void language plpgsql security definer set search_path = public, pg_temp as $body$
      declare a public.assessments%rowtype;
      begin
        select * into a from public.assessments where id=p_assessment_id for update;
        if not found or (a.created_by <> auth.uid() and not private.has_institution_permission(a.institution_id,'assessments.manage')) or a.status <> 'draft' then
          raise exception 'Assessment access denied';
        end if;
        if a.closes_at is not null and a.closes_at <= now() then raise exception 'Closing time must be in the future'; end if;
        if not exists(select 1 from public.assessment_items where assessment_id=a.id) then raise exception 'Add questions before publishing'; end if;
        if exists(
          select 1 from public.assessment_items i
          join public.assessment_questions q on q.id=i.question_id
          left join public.assessment_question_keys k on k.question_id=q.id
          where i.assessment_id=a.id and q.question_type in ('multiple_choice','multiple_select','true_false') and k.question_id is null
        ) then raise exception 'Objective questions require answer keys'; end if;
        update public.assessments
          set total_marks=(select coalesce(sum(marks),0) from public.assessment_items where assessment_id=a.id),
              status=case when opens_at is not null and opens_at>now() then 'scheduled' else 'published' end
          where id=a.id;
        insert into public.assessment_audit_events(assessment_id,actor_id,event_type)
        values(a.id,auth.uid(),'assessment_published');
      end;
      $body$;
    $function$;
  end if;

  if to_regprocedure('public.grade_assessment_response(uuid,uuid,numeric,text)') is not null then
    execute $function$
      create or replace function public.grade_assessment_response(
        p_attempt_id uuid,p_question_id uuid,p_marks numeric,p_feedback text default null
      )
      returns void language plpgsql security definer set search_path = public, pg_temp as $body$
      declare a public.assessments%rowtype; q public.assessment_attempt_items%rowtype; x public.assessment_attempts%rowtype;
      begin
        select * into x from public.assessment_attempts where id=p_attempt_id for update;
        select * into a from public.assessments where id=x.assessment_id;
        if x.id is null
          or (a.created_by <> auth.uid() and not private.has_institution_permission(a.institution_id,'assessments.manage'))
          or a.results_published_at is not null
          or x.status not in ('needs_marking','submitted','marked') then
          raise exception 'Assessment marking access denied';
        end if;
        select * into q from public.assessment_attempt_items where attempt_id=p_attempt_id and question_id=p_question_id;
        if q.question_type not in ('short_answer','structured','essay','clinical_scenario') then raise exception 'This question is automatically marked'; end if;
        if p_marks < 0 or p_marks > q.marks then raise exception 'Mark is outside the question range'; end if;
        insert into public.assessment_attempt_responses(attempt_id,question_id,response,manual_marks,feedback)
        values(p_attempt_id,p_question_id,'null'::jsonb,p_marks,left(coalesce(p_feedback,''),12000))
        on conflict(attempt_id,question_id) do update set manual_marks=excluded.manual_marks,feedback=excluded.feedback;
        if not exists(
          select 1 from public.assessment_attempt_items i
          left join public.assessment_attempt_responses r on r.attempt_id=i.attempt_id and r.question_id=i.question_id
          where i.attempt_id=p_attempt_id and i.question_type in ('short_answer','structured','essay','clinical_scenario') and r.manual_marks is null
        ) then
          update public.assessment_attempts
            set manual_score=(select coalesce(sum(manual_marks),0) from public.assessment_attempt_responses where attempt_id=p_attempt_id),
                feedback=(select string_agg(feedback, ' | ' order by saved_at) from public.assessment_attempt_responses where attempt_id=p_attempt_id and feedback is not null and feedback<>''),
                status='marked'
            where id=p_attempt_id;
        end if;
        insert into public.assessment_audit_events(assessment_id,attempt_id,actor_id,event_type,details)
        values(a.id,p_attempt_id,auth.uid(),'response_marked',jsonb_build_object('question_id',p_question_id));
      end;
      $body$;
    $function$;
  end if;

  if to_regprocedure('public.publish_assessment_results(uuid)') is not null then
    execute $function$
      create or replace function public.publish_assessment_results(p_assessment_id uuid)
      returns void language plpgsql security definer set search_path = public, pg_temp as $body$
      declare a public.assessments%rowtype;
      begin
        select * into a from public.assessments where id=p_assessment_id for update;
        if not found or (a.created_by <> auth.uid() and not private.has_institution_permission(a.institution_id,'assessments.manage')) then
          raise exception 'Assessment access denied';
        end if;
        if a.status not in ('published','scheduled','suspended','closed') then raise exception 'Assessment must be published before releasing results'; end if;
        if a.results_published_at is not null then raise exception 'Assessment results have already been released'; end if;
        if exists(select 1 from public.assessment_attempts where assessment_id=a.id and status in ('in_progress','needs_marking')) then raise exception 'All attempts must be submitted and marked first'; end if;
        update public.assessments set results_published_at=now() where id=a.id;
        update public.assessment_attempts set result_published_at=now() where assessment_id=a.id and status in ('submitted','marked');
        insert into public.assessment_audit_events(assessment_id,actor_id,event_type)
        values(a.id,auth.uid(),'results_published');
      end;
      $body$;
    $function$;
  end if;

  if to_regprocedure('public.set_assessment_status(uuid,text)') is not null then
    execute $function$
      create or replace function public.set_assessment_status(p_assessment_id uuid,p_status text)
      returns void language plpgsql security definer set search_path = public, pg_temp as $body$
      declare a public.assessments%rowtype;
      begin
        select * into a from public.assessments where id=p_assessment_id for update;
        if not found or (a.created_by <> auth.uid() and not private.has_institution_permission(a.institution_id,'assessments.manage')) then
          raise exception 'Assessment access denied';
        end if;
        if p_status not in ('suspended','closed','published','scheduled') then raise exception 'Invalid status transition'; end if;
        if p_status='suspended' and a.status not in ('published','scheduled') then raise exception 'Only an open assessment can be suspended'; end if;
        if p_status='closed' and a.status not in ('draft','published','scheduled','suspended') then raise exception 'Assessment cannot be closed from its current status'; end if;
        if p_status in ('published','scheduled') and a.status <> 'suspended' then raise exception 'Only a suspended assessment can be resumed'; end if;
        if p_status in ('published','scheduled') and a.closes_at is not null and a.closes_at<=now() then raise exception 'Assessment closing time has passed'; end if;
        update public.assessments
          set status=case when p_status in ('published','scheduled') then case when opens_at is not null and opens_at>now() then 'scheduled' else 'published' end else p_status end
          where id=a.id;
        insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details)
        values(a.id,auth.uid(),'assessment_status_changed',jsonb_build_object('status',p_status));
      end;
      $body$;
    $function$;
  end if;

  if to_regprocedure('public.save_assessment_question_key(uuid,jsonb,text)') is not null then
    execute $function$
      create or replace function public.save_assessment_question_key(
        p_question_id uuid,p_correct_answer jsonb,p_explanation text default null
      )
      returns void language plpgsql security definer set search_path = public, pg_temp as $body$
      declare q public.assessment_questions%rowtype;
      begin
        select * into q from public.assessment_questions where id=p_question_id for update;
        if found and (
          (q.question_type='multiple_select' and (jsonb_typeof(p_correct_answer)<>'array' or exists(
            select 1 from jsonb_array_elements_text(p_correct_answer) as v(value)
            where not exists(select 1 from jsonb_array_elements(q.options) as o(value) where o.value->>'id'=v.value)
          )))
          or (q.question_type='multiple_choice' and (jsonb_typeof(p_correct_answer)<>'string' or not exists(
            select 1 from jsonb_array_elements(q.options) as o(value) where o.value->>'id'=p_correct_answer#>>'{}'
          )))
          or (q.question_type='true_false' and jsonb_typeof(p_correct_answer)<>'boolean')
          or q.question_type not in ('multiple_select','multiple_choice','true_false')
        ) then raise exception 'Answer key format does not match question type'; end if;
        if found and exists(
          select 1 from public.assessment_items i join public.assessments a on a.id=i.assessment_id
          where i.question_id=q.id and a.status in ('published','scheduled')
        ) then raise exception 'Question belongs to a published assessment'; end if;
        if not found or not (
          (
            q.author_id=auth.uid()
            and exists(
              select 1 from public.tutor_authorizations t
              where t.tutor_user_id=auth.uid()
                and t.institution_id=q.institution_id
                and t.status='active'
                and lower(trim(t.subject_name))=lower(trim(q.unit_name))
            )
          )
          or private.has_institution_permission(q.institution_id,'assessments.manage')
        ) then raise exception 'Question access denied'; end if;
        insert into public.assessment_question_keys(question_id,correct_answer,explanation,updated_by)
        values(p_question_id,p_correct_answer,left(p_explanation,12000),auth.uid())
        on conflict(question_id) do update
          set correct_answer=excluded.correct_answer,explanation=excluded.explanation,updated_by=excluded.updated_by,updated_at=now();
      end;
      $body$;
    $function$;
  end if;
end;
$delegated_assessment_functions$;


do $delegated_records_functions$
begin
  if to_regprocedure('public.transition_student_unit_enrolment(uuid,text)') is not null then
    execute $function$
      create or replace function public.transition_student_unit_enrolment(p_enrolment_id uuid,p_status text)
      returns void language plpgsql security definer set search_path=pg_catalog,public,private as $body$
      declare e public.student_unit_enrolments%rowtype;
      begin
        if auth.uid() is null then raise exception 'Sign in required'; end if;
        if p_status not in ('completed','withdrawn') then raise exception 'Invalid academic progression status'; end if;
        select * into e from public.student_unit_enrolments where id=p_enrolment_id for update;
        if not found or not (public.is_global_admin() or private.has_institution_permission(e.institution_id,'students.manage')) then
          raise exception 'Academic progression access denied';
        end if;
        if e.status <> 'enrolled' then raise exception 'Only active unit enrolments can be closed'; end if;
        update public.student_unit_enrolments set status=p_status,updated_at=now() where id=e.id;
      end;
      $body$;
    $function$;
  end if;

  if to_regprocedure('public.record_historical_academic_result(uuid,uuid,uuid,text,text,text,text,numeric,numeric,text,numeric,text,uuid)') is not null then
    execute $function$
      create or replace function public.record_historical_academic_result(
        p_institution_id uuid,p_student_id uuid,p_unit_offering_id uuid,
        p_unit_code text,p_unit_name text,p_academic_year text,p_semester text,
        p_score numeric,p_maximum_score numeric,p_grade text,p_credits numeric,
        p_source_reference text,p_supersedes_id uuid default null
      )
      returns uuid language plpgsql security definer set search_path=pg_catalog,public,private as $body$
      declare new_id uuid; prior public.historical_academic_results%rowtype;
      begin
        if auth.uid() is null or not (
          public.is_global_admin()
          or private.has_institution_permission(p_institution_id,'students.manage')
          or private.has_institution_permission(p_institution_id,'academics.manage')
        ) then
          raise exception 'Historical academic record access denied';
        end if;
        if not exists(
          select 1 from public.institutional_records r
          where r.institution_id=p_institution_id and r.account_user_id=p_student_id
            and r.account_type='student' and r.verification_status='verified'
        ) then raise exception 'Student must have a verified institutional record'; end if;
        if p_unit_offering_id is not null and not exists(
          select 1 from public.institution_unit_offerings o
          join public.academic_units u on u.id=o.academic_unit_id
          join public.institution_academic_terms t on t.id=o.academic_term_id
          where o.id=p_unit_offering_id and o.institution_id=p_institution_id
            and lower(trim(u.code))=lower(trim(p_unit_code))
            and lower(trim(u.name))=lower(trim(p_unit_name))
            and lower(trim(t.academic_year))=lower(trim(p_academic_year))
            and lower(trim(t.semester))=lower(trim(p_semester))
        ) then raise exception 'Unit, year or semester does not match the selected offering'; end if;
        if p_supersedes_id is not null then
          select * into prior from public.historical_academic_results r
          where r.id=p_supersedes_id and r.institution_id=p_institution_id and r.student_id=p_student_id;
          if not found
            or lower(trim(prior.unit_code))<>lower(trim(p_unit_code))
            or lower(trim(prior.unit_name))<>lower(trim(p_unit_name))
            or lower(trim(prior.academic_year))<>lower(trim(p_academic_year))
            or lower(trim(prior.semester))<>lower(trim(p_semester)) then
            raise exception 'Correction must refer to the same student, unit and academic period';
          end if;
        end if;
        insert into public.historical_academic_results(
          institution_id,student_id,unit_offering_id,unit_code,unit_name,academic_year,semester,
          score,maximum_score,grade,credits,source_reference,recorded_by,supersedes_id
        )
        values(
          p_institution_id,p_student_id,p_unit_offering_id,left(trim(p_unit_code),40),
          left(trim(p_unit_name),180),left(trim(p_academic_year),24),left(trim(p_semester),40),
          p_score,p_maximum_score,left(trim(coalesce(p_grade,'')),20),p_credits,
          left(trim(p_source_reference),160),auth.uid(),p_supersedes_id
        )
        returning id into new_id;
        insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
        values(
          auth.uid(),p_institution_id,'historical_result.recorded','historical_academic_result',new_id::text,
          jsonb_build_object('student_id',p_student_id,'supersedes_id',p_supersedes_id,'source_reference',left(trim(p_source_reference),160))
        );
        return new_id;
      end;
      $body$;
    $function$;
  end if;

  if to_regclass('public.historical_academic_results') is not null then
    execute 'drop policy if exists historical_results_read_scoped on public.historical_academic_results';
    execute 'create policy historical_results_read_scoped on public.historical_academic_results for select to authenticated using (student_id = (select auth.uid()) or public.is_global_admin() or private.has_institution_permission(institution_id,''students.read'') or private.has_institution_permission(institution_id,''academics.read''))';
  end if;
end;
$delegated_records_functions$;


create or replace function public.complete_independent_staff_registration()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  current_user_id uuid := auth.uid();
  user_record record;
  inserted_role integer := 0;
begin
  if current_user_id is null then raise exception 'authentication required'; end if;

  select id,email_confirmed_at,raw_user_meta_data into user_record
  from auth.users where id=current_user_id;
  if not found or user_record.email_confirmed_at is null then raise exception 'email verification required'; end if;
  if user_record.raw_user_meta_data->>'registration_path' is distinct from 'independent_staff' then
    raise exception 'school staff registration required';
  end if;

  if exists(
    select 1 from public.role_assignments
    where user_id=current_user_id and status='active' and role not in ('independent_staff','institution_staff','institution_finance')
  ) then raise exception 'account already has another active role'; end if;

  if exists(
    select 1 from public.role_assignments
    where user_id=current_user_id and role='independent_staff' and status<>'active'
  ) then
    if exists(
      select 1 from public.role_assignments r
      join public.institution_memberships m on m.user_id=r.user_id and m.institution_id=r.institution_id and m.status='active'
      join public.institution_staff_access a on a.user_id=r.user_id and a.institution_id=r.institution_id and a.status='active'
      where r.user_id=current_user_id and r.role='institution_staff' and r.status='active'
    ) then return;
    else raise exception 'school staff account is not active'; end if;
  end if;

  insert into public.profiles(id,display_name)
  values(current_user_id,coalesce(user_record.raw_user_meta_data->>'display_name',''))
  on conflict(id) do nothing;

  insert into public.role_assignments(user_id,role,institution_id,status)
  values(current_user_id,'independent_staff',null,'active')
  on conflict do nothing;
  get diagnostics inserted_role = row_count;

  if inserted_role > 0 then
    insert into public.audit_events(actor_id,action,target_type,target_id)
    values(current_user_id,'independent_staff_account_completed','user',current_user_id::text);
  end if;
end;
$function$;

revoke all on function public.complete_independent_staff_registration() from public,anon;
grant execute on function public.complete_independent_staff_registration() to authenticated;


-- Independent lecturer registration remains idempotent after the lecturer joins a school.
create or replace function public.complete_independent_lecturer_registration()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  current_user_id uuid := auth.uid();
  user_record record;
  inserted_role integer := 0;
begin
  if current_user_id is null then raise exception 'authentication required'; end if;

  select id,email_confirmed_at,raw_user_meta_data into user_record
  from auth.users where id=current_user_id;
  if not found or user_record.email_confirmed_at is null then raise exception 'email verification required'; end if;
  if user_record.raw_user_meta_data->>'registration_path' is distinct from 'independent_lecturer' then
    raise exception 'independent lecturer registration required';
  end if;

  if exists(
    select 1 from public.role_assignments
    where user_id=current_user_id and status='active'
      and role not in ('independent_lecturer','lecturer','tutor','institution_staff','institution_finance')
  ) then raise exception 'account already has another active role'; end if;

  if exists(
    select 1 from public.role_assignments
    where user_id=current_user_id and role='independent_lecturer' and status<>'active'
  ) then
    if exists(
      select 1 from public.role_assignments r
      join public.institution_memberships m on m.user_id=r.user_id and m.institution_id=r.institution_id and m.status='active'
      where r.user_id=current_user_id and r.role in ('lecturer','tutor') and r.status='active'
    ) then return;
    else raise exception 'independent lecturer account is not active'; end if;
  end if;

  insert into public.profiles(id,display_name)
  values(current_user_id,coalesce(user_record.raw_user_meta_data->>'display_name',''))
  on conflict(id) do nothing;

  insert into public.role_assignments(user_id,role,institution_id,status)
  values(current_user_id,'independent_lecturer',null,'active')
  on conflict do nothing;
  get diagnostics inserted_role = row_count;

  if inserted_role>0 then
    insert into public.audit_events(actor_id,action,target_type,target_id)
    values(current_user_id,'independent_lecturer_account_completed','user',current_user_id::text);
  end if;
end;
$function$;

revoke all on function public.complete_independent_lecturer_registration() from public,anon;
grant execute on function public.complete_independent_lecturer_registration() to authenticated;

create or replace function public.find_assignable_institution_staff(
  p_institution_id uuid,
  p_email text
)
returns table(user_id uuid,email text,display_name text,account_role text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $function$
begin
  if not public.is_active_institution_admin(p_institution_id) then raise exception 'forbidden'; end if;
  if nullif(trim(p_email),'') is null or length(trim(p_email))>254 then return; end if;

  return query
    select u.id,u.email,coalesce(nullif(trim(p.display_name),''),u.raw_user_meta_data->>'display_name','Staff member'),
      r.role
    from auth.users u
    join public.role_assignments r on r.user_id=u.id and r.status='active'
    left join public.profiles p on p.id=u.id
    where lower(u.email)=lower(trim(p_email))
      and u.email_confirmed_at is not null
      and (
        (r.role in ('independent_staff','independent_lecturer') and r.institution_id is null)
        or (r.role in ('lecturer','tutor','institution_staff') and r.institution_id=p_institution_id)
      )
    order by case r.role
      when 'institution_staff' then 1
      when 'lecturer' then 2
      when 'tutor' then 3
      when 'independent_staff' then 4
      else 5 end
    limit 1;
end;
$function$;

revoke all on function public.find_assignable_institution_staff(uuid,text) from public,anon;
grant execute on function public.find_assignable_institution_staff(uuid,text) to authenticated;

create or replace function public.list_institution_staff_access(p_institution_id uuid)
returns table(
  id uuid,user_id uuid,email text,display_name text,staff_number text,access_profile text,
  role_title text,programme_id uuid,status text,created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $function$
begin
  if not public.is_active_institution_admin(p_institution_id) then raise exception 'forbidden'; end if;
  return query
    select a.id,a.user_id,u.email,coalesce(nullif(trim(p.display_name),''),u.raw_user_meta_data->>'display_name','Staff member'),
      d.staff_number,a.access_profile,a.role_title,a.programme_id,a.status,a.created_at
    from public.institution_staff_access a
    join auth.users u on u.id=a.user_id
    left join public.profiles p on p.id=a.user_id
    left join public.institution_staff_directory d on d.institution_id=a.institution_id and d.user_id=a.user_id
    where a.institution_id=p_institution_id and a.status='active'
    order by a.created_at desc;
end;
$function$;

revoke all on function public.list_institution_staff_access(uuid) from public,anon;
grant execute on function public.list_institution_staff_access(uuid) to authenticated;


do $delegated_finance_grant$
begin
  if to_regprocedure('public.grant_institution_finance_access(uuid,uuid,text[])') is not null then
    execute $function$
      create or replace function public.grant_institution_finance_access(
        p_institution_id uuid,p_user_id uuid,p_permissions text[]
      )
      returns void language plpgsql security definer set search_path=pg_catalog,public as $body$
      declare permission_name text;
      begin
        if auth.uid() is null or not public.is_active_institution_admin(p_institution_id) then
          raise exception 'Institution administrator access required';
        end if;
        if p_user_id=auth.uid() then raise exception 'Administrators cannot grant finance access to themselves'; end if;
        if not exists(
          select 1 from public.institution_memberships m
          where m.institution_id=p_institution_id and m.user_id=p_user_id and m.status='active'
        ) then raise exception 'Finance user must be an active institution member'; end if;
        if not exists(
          select 1 from public.role_assignments r
          where r.institution_id=p_institution_id and r.user_id=p_user_id
            and r.role in ('institution_admin','institution_staff','tutor','lecturer')
            and r.status='active'
        ) then raise exception 'Only authorised institutional staff can receive finance access'; end if;
        if coalesce(cardinality(p_permissions),0)=0 or cardinality(p_permissions)>9 then
          raise exception 'Choose valid finance permissions';
        end if;
        if exists(
          select 1 from unnest(p_permissions) p
          where p not in ('view','record','edit_draft','approve','post','reverse','reconcile','export','manage_access')
        ) then raise exception 'Invalid finance permission'; end if;
        update public.role_assignments
           set status='active',granted_by=auth.uid()
         where user_id=p_user_id and role='institution_finance' and institution_id=p_institution_id;
        if not found then
          insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
          values(p_user_id,'institution_finance',p_institution_id,'active',auth.uid())
          on conflict do nothing;
        end if;
        foreach permission_name in array p_permissions loop
          insert into public.institution_finance_permissions(institution_id,user_id,permission,granted_by,revoked_at)
          values(p_institution_id,p_user_id,permission_name,auth.uid(),null)
          on conflict(institution_id,user_id,permission)
          do update set granted_by=auth.uid(),granted_at=now(),revoked_at=null;
        end loop;
        insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
        values(auth.uid(),p_institution_id,'finance.access_granted','user',p_user_id::text,jsonb_build_object('permissions',to_jsonb(p_permissions)));
      end;
      $body$;
    $function$;
    execute 'revoke all on function public.grant_institution_finance_access(uuid,uuid,text[]) from public,anon';
    execute 'grant execute on function public.grant_institution_finance_access(uuid,uuid,text[]) to authenticated';
  end if;
end;
$delegated_finance_grant$;


create or replace function public.list_available_institution_staff_profiles(p_institution_id uuid)
returns table(access_profile text,label text,description text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $function$
begin
  if not public.is_active_institution_admin(p_institution_id) then raise exception 'forbidden'; end if;

  if to_regclass('public.institutional_records') is not null
    and to_regclass('public.institutional_invitations') is not null
    and to_regclass('public.institutional_account_tokens') is not null then
    return query select
      'registrar'::text,'Academic Registrar'::text,
      'Student registers, official records and student account invitations.'::text;
  end if;

  if to_regclass('public.institutional_records') is not null
    and to_regclass('public.institution_programme_offerings') is not null
    and to_regclass('public.tutor_authorizations') is not null
    and to_regclass('public.assignments') is not null
    and to_regclass('public.assignment_submissions') is not null
    and to_regclass('public.assignment_reviews') is not null then
    return query select
      'head_of_department'::text,'Head of Department'::text,
      'Programme offerings, lecturer and tutor records, staff invitations and assignments.'::text;
  end if;

  if to_regclass('public.assessments') is not null
    and to_regclass('public.assessment_questions') is not null
    and to_regclass('public.assessment_attempts') is not null
    and to_regclass('public.assessment_attempt_responses') is not null
    and to_regprocedure('public.publish_assessment(uuid)') is not null
    and to_regprocedure('public.grade_assessment_response(uuid,uuid,numeric,text)') is not null
    and to_regprocedure('public.publish_assessment_results(uuid)') is not null then
    return query select
      'examinations_officer'::text,'Examinations Officer'::text,
      'Examination administration, marking oversight and results workflows.'::text;
  end if;

  if to_regclass('public.institution_finance_permissions') is not null
    and to_regclass('public.institution_finance_periods') is not null
    and to_regclass('public.institution_finance_accounts') is not null
    and to_regclass('public.institution_finance_journals') is not null
    and to_regprocedure('public.grant_institution_finance_access(uuid,uuid,text[])') is not null then
    return query select
      'finance_officer'::text,'Finance Officer'::text,
      'Institution finance viewing, recording and reconciliation. Approval and posting remain separately controlled.'::text;
  end if;

  if to_regclass('public.institution_announcements') is not null
    and to_regclass('public.user_notifications') is not null then
    return query select
      'student_affairs_officer'::text,'Student Affairs Officer'::text,
      'Student directory visibility and institution-wide announcements and updates.'::text;
  end if;

  if to_regclass('public.institution_hostel_blocks') is not null
    and to_regclass('public.institution_hostels') is not null
    and to_regclass('public.institution_hostel_allocations') is not null
    and to_regclass('public.institution_hostel_condition_logs') is not null then
    return query select
      'matron'::text,'Matron / Hostel Warden'::text,
      'Manage hostel blocks, room capacity, student accommodation and inspection records.'::text;
  end if;

  if to_regclass('public.institution_unit_offerings') is not null
    and to_regclass('public.institution_class_sessions') is not null
    and to_regprocedure('public.can_manage_class_session(uuid,uuid)') is not null then
    return query select
      'timetable_coordinator'::text,'Timetable Coordinator'::text,
      'Prepare the school timetable, schedule classes and coordinate room or online session details.'::text;
  end if;
end;
$function$;

revoke all on function public.list_available_institution_staff_profiles(uuid) from public,anon;
grant execute on function public.list_available_institution_staff_profiles(uuid) to authenticated;



-- Hostel operations: blocks contain hostels; capacity is configurable per hostel.
create table if not exists public.institution_hostel_blocks (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  block_name text not null check(length(trim(block_name)) between 2 and 100),
  location text not null default '' check(length(location)<=200),
  description text not null default '' check(length(description)<=2000),
  status text not null default 'active' check(status in ('active','maintenance','closed')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(institution_id,block_name),
  unique(id,institution_id)
);

create table if not exists public.institution_hostels (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  block_id uuid not null references public.institution_hostel_blocks(id) on delete cascade,
  hostel_name text not null check(length(trim(hostel_name)) between 1 and 100),
  capacity integer not null default 4 check(capacity between 1 and 100),
  location text not null default '' check(length(location)<=200),
  status text not null default 'active' check(status in ('active','maintenance','closed')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(block_id,hostel_name),
  unique(id,institution_id),
  foreign key(block_id,institution_id)
    references public.institution_hostel_blocks(id,institution_id)
);

create table if not exists public.institution_hostel_allocations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  hostel_id uuid not null references public.institution_hostels(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  allocated_by uuid not null references auth.users(id),
  allocated_at timestamptz not null default now(),
  start_date date not null default current_date,
  end_date date,
  status text not null default 'active' check(status in ('active','ended')),
  notes text not null default '' check(length(notes)<=1000),
  created_at timestamptz not null default now(),
  check(end_date is null or end_date>=start_date),
  check((status='active' and end_date is null) or (status='ended' and end_date is not null)),
  foreign key(hostel_id,institution_id)
    references public.institution_hostels(id,institution_id)
);
create unique index if not exists hostel_one_active_allocation_per_student
  on public.institution_hostel_allocations(institution_id,student_id)
  where status='active';
create index if not exists hostel_allocations_hostel_active_idx
  on public.institution_hostel_allocations(hostel_id,status);

create table if not exists public.institution_hostel_condition_logs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  hostel_id uuid not null references public.institution_hostels(id) on delete cascade,
  logged_by uuid not null references auth.users(id),
  condition_rating text not null check(condition_rating in ('good','fair','poor','unsafe')),
  issue_type text not null default 'general' check(issue_type in ('general','cleanliness','water','electricity','sanitation','furniture','safety','maintenance','other')),
  details text not null check(length(trim(details)) between 5 and 4000),
  action_required text not null default '' check(length(action_required)<=2000),
  status text not null default 'open' check(status in ('open','in_progress','resolved')),
  inspected_at timestamptz not null default now(),
  resolved_by uuid references auth.users(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key(hostel_id,institution_id)
    references public.institution_hostels(id,institution_id),
  check((status='resolved' and resolved_at is not null and resolved_by is not null) or status<>'resolved')
);

create index if not exists hostel_condition_logs_recent_idx
  on public.institution_hostel_condition_logs(institution_id,inspected_at desc);

alter table public.institution_hostel_blocks enable row level security;
alter table public.institution_hostels enable row level security;
alter table public.institution_hostel_allocations enable row level security;
alter table public.institution_hostel_condition_logs enable row level security;
revoke all on public.institution_hostel_blocks,public.institution_hostels,
  public.institution_hostel_allocations,public.institution_hostel_condition_logs
  from public,anon,authenticated;
grant select,insert,update on public.institution_hostel_blocks,public.institution_hostels to authenticated;
grant select,insert on public.institution_hostel_allocations,public.institution_hostel_condition_logs to authenticated;
revoke update on public.institution_hostel_allocations,public.institution_hostel_condition_logs from authenticated;
grant update(status,end_date,notes) on public.institution_hostel_allocations to authenticated;
grant update(status,resolved_by,resolved_at) on public.institution_hostel_condition_logs to authenticated;

create policy hostel_blocks_read on public.institution_hostel_blocks for select to authenticated
  using(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.read'));
create policy hostel_blocks_insert on public.institution_hostel_blocks for insert to authenticated
  with check(created_by=(select auth.uid()) and (public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage')));
create policy hostel_blocks_update on public.institution_hostel_blocks for update to authenticated
  using(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage'))
  with check(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage'));
drop policy if exists hostel_blocks_delete on public.institution_hostel_blocks;

create policy hostels_read on public.institution_hostels for select to authenticated
  using(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.read'));
create policy hostels_insert on public.institution_hostels for insert to authenticated
  with check(created_by=(select auth.uid()) and (public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage'))
    and exists(select 1 from public.institution_hostel_blocks b where b.id=institution_hostels.block_id and b.institution_id=institution_hostels.institution_id));
create policy hostels_update on public.institution_hostels for update to authenticated
  using(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage'))
  with check(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage'));
drop policy if exists hostels_delete on public.institution_hostels;

create policy hostel_allocations_read on public.institution_hostel_allocations for select to authenticated
  using(student_id=(select auth.uid()) or public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.read'));
create policy hostel_allocations_insert on public.institution_hostel_allocations for insert to authenticated
  with check(allocated_by=(select auth.uid()) and status='active'
    and (public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage')));
create policy hostel_allocations_update on public.institution_hostel_allocations for update to authenticated
  using(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage'))
  with check(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage'));

create policy hostel_condition_logs_read on public.institution_hostel_condition_logs for select to authenticated
  using(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.read'));
create policy hostel_condition_logs_insert on public.institution_hostel_condition_logs for insert to authenticated
  with check(logged_by=(select auth.uid()) and (public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage')));
create policy hostel_condition_logs_update on public.institution_hostel_condition_logs for update to authenticated
  using(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage'))
  with check(public.is_global_admin() or private.has_institution_permission(institution_id,'hostels.manage'));

create or replace function public.guard_hostel_allocation_capacity()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare hostel_capacity integer; occupied integer; hostel_status text; block_status text;
begin
  if new.status<>'active' then return new; end if;
  select h.capacity,h.status,b.status into hostel_capacity,hostel_status,block_status
  from public.institution_hostels h
  join public.institution_hostel_blocks b on b.id=h.block_id and b.institution_id=h.institution_id
  where h.id=new.hostel_id and h.institution_id=new.institution_id
  for update of h,b;
  if hostel_capacity is null then raise exception 'Choose a hostel in this institution'; end if;
  if hostel_status<>'active' or block_status<>'active' then raise exception 'This hostel or its block is not accepting new allocations'; end if;
  if not exists(
    select 1 from public.institutional_records ir
    join public.role_assignments ra on ra.user_id=ir.account_user_id
      and ra.institution_id=ir.institution_id and ra.role='institutional_student' and ra.status='active'
    join public.institution_memberships im on im.user_id=ir.account_user_id
      and im.institution_id=ir.institution_id and im.status='active'
    where ir.institution_id=new.institution_id and ir.account_user_id=new.student_id
      and ir.account_type='student' and ir.verification_status='verified'
  ) then raise exception 'Only a verified active student at this institution can be allocated'; end if;
  select count(*) into occupied from public.institution_hostel_allocations a
  where a.hostel_id=new.hostel_id and a.status='active' and a.id is distinct from new.id;
  if occupied>=hostel_capacity then raise exception 'This hostel is full. Increase its capacity or choose another hostel.'; end if;
  return new;
end;
$function$;
revoke all on function public.guard_hostel_allocation_capacity() from public,anon,authenticated;
drop trigger if exists guard_hostel_allocation_capacity on public.institution_hostel_allocations;
create trigger guard_hostel_allocation_capacity
before insert or update of hostel_id,institution_id,student_id,status
on public.institution_hostel_allocations
for each row execute function public.guard_hostel_allocation_capacity();

create or replace function public.guard_hostel_capacity_change()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare occupied integer;
begin
  select count(*) into occupied
  from public.institution_hostel_allocations a
  where a.hostel_id=old.id and a.status='active';
  if new.capacity<occupied then
    raise exception 'Capacity cannot be reduced below the number of students currently allocated';
  end if;
  return new;
end;
$function$;
revoke all on function public.guard_hostel_capacity_change() from public,anon,authenticated;
drop trigger if exists guard_hostel_capacity_change on public.institution_hostels;
create trigger guard_hostel_capacity_change
before update of capacity on public.institution_hostels
for each row execute function public.guard_hostel_capacity_change();

create or replace function public.list_hostel_eligible_students(p_institution_id uuid)
returns table(student_id uuid,admission_number text,display_name text)
language plpgsql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
begin
  if auth.uid() is null or not (
    public.is_global_admin() or private.has_institution_permission(p_institution_id,'hostels.manage')
  ) then raise exception 'Hostel management access required'; end if;
  return query
    select ir.account_user_id,ir.identifier,
      coalesce(nullif(trim(ir.current_data->>'full_name'),''),nullif(trim(concat_ws(' ',
        ir.current_data->>'first_name',ir.current_data->>'middle_name',ir.current_data->>'last_name'
      )),''),ir.identifier)
    from public.institutional_records ir
    join public.role_assignments ra on ra.user_id=ir.account_user_id
      and ra.institution_id=ir.institution_id and ra.role='institutional_student' and ra.status='active'
    join public.institution_memberships im on im.user_id=ir.account_user_id
      and im.institution_id=ir.institution_id and im.status='active'
    where ir.institution_id=p_institution_id and ir.account_type='student'
      and ir.verification_status='verified' and ir.account_user_id is not null
    order by 3;
end;
$function$;
revoke all on function public.list_hostel_eligible_students(uuid) from public,anon;
grant execute on function public.list_hostel_eligible_students(uuid) to authenticated;

create or replace function public.audit_hostel_change()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare row_data jsonb;
begin
  row_data:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(auth.uid(),(row_data->>'institution_id')::uuid,
    'hostel.'||lower(tg_op),tg_table_name,row_data->>'id',
    jsonb_build_object('record',row_data));
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$function$;
revoke all on function public.audit_hostel_change() from public,anon,authenticated;
drop trigger if exists audit_hostel_blocks on public.institution_hostel_blocks;
create trigger audit_hostel_blocks after insert or update or delete on public.institution_hostel_blocks
for each row execute function public.audit_hostel_change();
drop trigger if exists audit_hostels on public.institution_hostels;
create trigger audit_hostels after insert or update or delete on public.institution_hostels
for each row execute function public.audit_hostel_change();
drop trigger if exists audit_hostel_allocations on public.institution_hostel_allocations;
create trigger audit_hostel_allocations after insert or update or delete on public.institution_hostel_allocations
for each row execute function public.audit_hostel_change();
drop trigger if exists audit_hostel_condition_logs on public.institution_hostel_condition_logs;
create trigger audit_hostel_condition_logs after insert or update or delete on public.institution_hostel_condition_logs
for each row execute function public.audit_hostel_change();

-- Independent lecturers own their own classes. Guest invitations are prepared for Google Calendar.
create table if not exists public.independent_lecturer_classes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check(length(trim(title)) between 2 and 160),
  description text not null default '' check(length(description)<=4000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  meeting_url text not null check(meeting_url ~ '^https://meet[.]google[.]com/'),
  invite_emails text[] not null default '{}',
  status text not null default 'scheduled' check(status in ('scheduled','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(ends_at>starts_at),
  check(cardinality(invite_emails)<=100)
);
create index if not exists independent_lecturer_classes_owner_time_idx
  on public.independent_lecturer_classes(owner_id,starts_at desc);
alter table public.independent_lecturer_classes enable row level security;
revoke all on public.independent_lecturer_classes from public,anon,authenticated;
grant select,insert,update,delete on public.independent_lecturer_classes to authenticated;
create policy independent_lecturer_classes_read on public.independent_lecturer_classes for select to authenticated
  using(owner_id=(select auth.uid()));
create policy independent_lecturer_classes_insert on public.independent_lecturer_classes for insert to authenticated
  with check(owner_id=(select auth.uid()) and exists(
    select 1 from public.role_assignments r
    where r.user_id=(select auth.uid()) and r.role='independent_lecturer'
      and r.institution_id is null and r.status='active'
  ));
create policy independent_lecturer_classes_update on public.independent_lecturer_classes for update to authenticated
  using(owner_id=(select auth.uid()))
  with check(owner_id=(select auth.uid()) and exists(
    select 1 from public.role_assignments r
    where r.user_id=(select auth.uid()) and r.role='independent_lecturer'
      and r.institution_id is null and r.status='active'
  ));
create policy independent_lecturer_classes_delete on public.independent_lecturer_classes for delete to authenticated
  using(owner_id=(select auth.uid()));



-- These SECURITY DEFINER routines are trigger callbacks, not public RPC endpoints.
-- Triggers continue to invoke them without exposing direct execution to API roles.
do $trigger_function_acl$
begin
  if to_regprocedure('public.audit_nightingale_short_admin_change()') is not null then
    execute 'revoke all on function public.audit_nightingale_short_admin_change() from public,anon,authenticated';
  end if;
  if to_regprocedure('public.enqueue_student_material()') is not null then
    execute 'revoke all on function public.enqueue_student_material() from public,anon,authenticated';
  end if;
end;
$trigger_function_acl$;


-- Apply Supabase's recommended init-plan pattern to older public RLS policies
-- that still evaluate auth.uid() once for every row.
do $rls_initplan_cleanup$
declare
  policy_row record;
  using_expression text;
  check_expression text;
begin
  for policy_row in
    select p.polname,p.polrelid,p.polqual,p.polwithcheck,n.nspname,c.relname
    from pg_policy p
    join pg_class c on c.oid=p.polrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public'
      and (
        (
          p.polqual is not null
          and pg_get_expr(p.polqual,p.polrelid) like '%auth.uid()%'
          and lower(pg_get_expr(p.polqual,p.polrelid)) not like '%select auth.uid()%'
        )
        or
        (
          p.polwithcheck is not null
          and pg_get_expr(p.polwithcheck,p.polrelid) like '%auth.uid()%'
          and lower(pg_get_expr(p.polwithcheck,p.polrelid)) not like '%select auth.uid()%'
        )
      )
  loop
    using_expression := case
      when policy_row.polqual is null then null
      else pg_get_expr(policy_row.polqual,policy_row.polrelid)
    end;
    check_expression := case
      when policy_row.polwithcheck is null then null
      else pg_get_expr(policy_row.polwithcheck,policy_row.polrelid)
    end;

    if using_expression is not null
      and using_expression like '%auth.uid()%'
      and lower(using_expression) not like '%select auth.uid()%' then
      using_expression := replace(using_expression,'auth.uid()','(select auth.uid())');
    end if;
    if check_expression is not null
      and check_expression like '%auth.uid()%'
      and lower(check_expression) not like '%select auth.uid()%' then
      check_expression := replace(check_expression,'auth.uid()','(select auth.uid())');
    end if;

    if using_expression is not null and check_expression is not null then
      execute format('alter policy %I on %I.%I using (%s) with check (%s)',
        policy_row.polname,policy_row.nspname,policy_row.relname,using_expression,check_expression);
    elsif using_expression is not null then
      execute format('alter policy %I on %I.%I using (%s)',
        policy_row.polname,policy_row.nspname,policy_row.relname,using_expression);
    elsif check_expression is not null then
      execute format('alter policy %I on %I.%I with check (%s)',
        policy_row.polname,policy_row.nspname,policy_row.relname,check_expression);
    end if;
  end loop;
end;
$rls_initplan_cleanup$;



-- School administrators can issue staff numbers before or alongside assigning a responsibility.
create or replace function public.allocate_institution_staff_number(
  p_institution_id uuid,
  p_user_id uuid,
  p_department text default null,
  p_job_title text default null
)
returns text
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $function$
declare
  actor_id uuid := auth.uid();
  staff_sequence bigint;
  allocated_number text;
  staff_name text;
  clean_department text := left(trim(coalesce(p_department,'')),120);
  clean_job_title text := left(trim(coalesce(p_job_title,'')),80);
begin
  if actor_id is null or not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the school administrator can allocate staff numbers';
  end if;
  if p_user_id is null or not exists(
    select 1 from auth.users u where u.id=p_user_id and u.email_confirmed_at is not null
  ) then raise exception 'Choose a verified staff account'; end if;

  if exists(
    select 1 from public.role_assignments r
    where r.user_id=p_user_id and r.status='active'
      and r.role in ('global_admin','independent_student','institutional_student','institution_admin','institution_finance')
  ) then raise exception 'Student, finance and platform administrator accounts cannot be added to the school staff directory'; end if;

  if not (
    exists(
      select 1 from public.role_assignments r
      where r.user_id=p_user_id and r.status='active'
        and r.role in ('independent_staff','independent_lecturer') and r.institution_id is null
    )
    or exists(
      select 1 from public.role_assignments r
      where r.user_id=p_user_id and r.institution_id=p_institution_id
        and r.role in ('lecturer','tutor','institution_staff') and r.status='active'
    )
  ) then raise exception 'The person needs a verified independent staff/lecturer account or an active teaching account at this school'; end if;

  insert into public.institution_memberships(institution_id,user_id,status)
  values(p_institution_id,p_user_id,'active')
  on conflict(institution_id,user_id) do update set status='active';

  if exists(
    select 1 from public.role_assignments r
    where r.user_id=p_user_id and r.role='independent_lecturer'
      and r.institution_id is null and r.status='active'
  ) then
    update public.role_assignments set status='active',granted_by=actor_id
    where user_id=p_user_id and role='lecturer' and institution_id=p_institution_id;
    if not found then
      insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
      values(p_user_id,'lecturer',p_institution_id,'active',actor_id)
      on conflict do nothing;
    end if;
  end if;

  update public.role_assignments set status='active',granted_by=actor_id
  where user_id=p_user_id and role='institution_staff' and institution_id=p_institution_id;
  if not found then
    insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
    values(p_user_id,'institution_staff',p_institution_id,'active',actor_id)
    on conflict do nothing;
  end if;

  select coalesce(nullif(trim(p.display_name),''),nullif(trim(u.raw_user_meta_data->>'display_name'),''),u.email)
  into staff_name
  from auth.users u left join public.profiles p on p.id=u.id
  where u.id=p_user_id;

  select d.staff_number into allocated_number
  from public.institution_staff_directory d
  where d.institution_id=p_institution_id and d.user_id=p_user_id
  for update;

  if allocated_number is null then
    insert into public.institution_staff_counters(institution_id,next_value)
    values(p_institution_id,1)
    on conflict(institution_id) do nothing;
    update public.institution_staff_counters
      set next_value=next_value+1
      where institution_id=p_institution_id
      returning next_value-1 into staff_sequence;
    allocated_number:='STF-'||lpad(staff_sequence::text,4,'0');
    insert into public.institution_staff_directory(
      institution_id,user_id,staff_number,normalized_staff_number,full_name,department,job_title,status,created_by
    ) values(
      p_institution_id,p_user_id,allocated_number,
      'stf'||lpad(staff_sequence::text,4,'0'),
      staff_name,clean_department,coalesce(nullif(clean_job_title,''),'School staff member'),'active',actor_id
    )
    on conflict(institution_id,user_id) do update
      set full_name=excluded.full_name,
          department=case when clean_department='' then institution_staff_directory.department else excluded.department end,
          job_title=case when clean_job_title='' then institution_staff_directory.job_title else excluded.job_title end,
          status='active',updated_at=now()
    returning staff_number into allocated_number;
  else
    update public.institution_staff_directory
    set full_name=staff_name,
        department=case when clean_department='' then department else clean_department end,
        job_title=case when clean_job_title='' then job_title else clean_job_title end,
        status='active',updated_at=now()
    where institution_id=p_institution_id and user_id=p_user_id;
  end if;

  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(actor_id,p_institution_id,'institution_staff_number_allocated','institution_staff_directory',
    p_user_id::text,jsonb_build_object('staff_number',allocated_number,'department',clean_department,'job_title',clean_job_title));

  return allocated_number;
end;
$function$;
revoke all on function public.allocate_institution_staff_number(uuid,uuid,text,text) from public,anon;
grant execute on function public.allocate_institution_staff_number(uuid,uuid,text,text) to authenticated;

create or replace function public.list_institution_staff_directory(p_institution_id uuid)
returns table(
  user_id uuid,staff_number text,email text,display_name text,department text,job_title text,
  status text,responsibilities text[]
)
language plpgsql
stable
security definer
set search_path=pg_catalog,public,auth
as $function$
begin
  if auth.uid() is null or not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the school administrator can view the staff directory';
  end if;
  return query
    select d.user_id,d.staff_number,u.email,d.full_name,d.department,d.job_title,d.status,
      coalesce(a.responsibilities,'{}'::text[])
    from public.institution_staff_directory d
    join auth.users u on u.id=d.user_id
    left join lateral (
      select array_agg(distinct x.role_title order by x.role_title) as responsibilities
      from public.institution_staff_access x
      where x.institution_id=d.institution_id and x.user_id=d.user_id and x.status='active'
    ) a on true
    where d.institution_id=p_institution_id
    order by d.staff_number;
end;
$function$;
revoke all on function public.list_institution_staff_directory(uuid) from public,anon;
grant execute on function public.list_institution_staff_directory(uuid) to authenticated;
