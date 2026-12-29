-- Email-first institutional staff invitations. Existing independent lecturer accounts remain separate.
create table if not exists public.institution_staff_invitations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  normalized_email text not null,
  staff_number text not null,
  normalized_staff_number text not null,
  display_name text not null,
  department text not null default '',
  job_title text not null default '',
  staff_category text not null check (staff_category in ('teaching','non_teaching')),
  teaching_role text check (teaching_role in ('tutor')),
  access_profile text check (access_profile in ('registrar','finance_officer','student_affairs_officer','matron','librarian','ict_technician','procurement_officer','human_resources_officer','secretary','stores_officer','maintenance_officer','security_officer','groundskeeper','driver')),
  programme_id uuid references public.programmes(id),
  status text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  invited_by uuid not null references auth.users(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (staff_category='teaching' and teaching_role is not null and access_profile is null)
    or
    (staff_category='non_teaching' and teaching_role is null and access_profile is not null)
  )
);
alter table public.institution_staff_directory
  add column if not exists staff_category text not null default 'non_teaching'
    check (staff_category in ('teaching','non_teaching')),
  add column if not exists assigned_role text;

update public.role_assignments tutor_role
set status='active',granted_by=coalesce(tutor_role.granted_by,lecturer_role.granted_by)
from public.role_assignments lecturer_role
where lecturer_role.user_id=tutor_role.user_id and lecturer_role.institution_id=tutor_role.institution_id
  and lecturer_role.role='lecturer' and lecturer_role.status='active'
  and tutor_role.role='tutor';

update public.role_assignments lecturer_role
set status='revoked'
where lecturer_role.role='lecturer' and lecturer_role.institution_id is not null and lecturer_role.status='active'
  and exists(select 1 from public.role_assignments tutor_role where tutor_role.user_id=lecturer_role.user_id
    and tutor_role.institution_id=lecturer_role.institution_id and tutor_role.role='tutor');

update public.role_assignments
set role='tutor'
where role='lecturer' and institution_id is not null and status='active';

update public.institution_staff_directory d
set staff_category='teaching', assigned_role='tutor'
where exists(select 1 from public.role_assignments r where r.user_id=d.user_id and r.institution_id=d.institution_id and r.role in ('lecturer','tutor') and r.status='active');

update public.institution_staff_directory d
set staff_category='teaching',assigned_role='tutor',updated_at=now()
where exists(
  select 1 from public.institution_staff_access a
  where a.institution_id=d.institution_id and a.user_id=d.user_id and a.status='active'
    and a.access_profile in ('head_of_department','examinations_officer','timetable_coordinator')
);

insert into public.institution_memberships(institution_id,user_id,status)
select distinct d.institution_id,d.user_id,'active'
from public.institution_staff_directory d
join public.institution_staff_access a on a.institution_id=d.institution_id and a.user_id=d.user_id and a.status='active'
where d.staff_category='teaching'
on conflict(institution_id,user_id) do update set status='active';

update public.role_assignments r
set status='active',granted_by=coalesce(r.granted_by,d.created_by)
from public.institution_staff_directory d
where d.institution_id=r.institution_id and d.user_id=r.user_id
  and d.staff_category='teaching' and r.role='tutor' and r.status<>'active'
  and exists(select 1 from public.institution_staff_access a where a.institution_id=d.institution_id and a.user_id=d.user_id
    and a.status='active' and a.access_profile in ('head_of_department','examinations_officer','timetable_coordinator'));

insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
select distinct d.user_id,'tutor',d.institution_id,'active',coalesce(d.created_by,a.granted_by)
from public.institution_staff_directory d
join public.institution_staff_access a on a.institution_id=d.institution_id and a.user_id=d.user_id and a.status='active'
where d.staff_category='teaching'
  and a.access_profile in ('head_of_department','examinations_officer','timetable_coordinator')
  and not exists(select 1 from public.role_assignments r where r.user_id=d.user_id and r.institution_id=d.institution_id and r.role='tutor')
on conflict do nothing;

update public.institution_staff_directory d
set staff_category='non_teaching',assigned_role=a.access_profile
from public.institution_staff_access a
where a.institution_id=d.institution_id and a.user_id=d.user_id and a.status='active'
  and d.assigned_role is null and d.staff_category='non_teaching';

create unique index if not exists institution_staff_invitations_one_pending_email
  on public.institution_staff_invitations(institution_id,normalized_email) where status='pending';
create index if not exists institution_staff_invitations_pending_idx
  on public.institution_staff_invitations(institution_id,status,created_at desc);
alter table public.institution_staff_invitations enable row level security;
revoke all on public.institution_staff_invitations from public,anon,authenticated;
grant select on public.institution_staff_invitations to authenticated;
create policy institution_staff_invitations_admin_read
  on public.institution_staff_invitations for select to authenticated
  using (public.is_active_institution_admin(institution_id) or public.is_global_admin());

create or replace function public.lookup_auth_user_by_email(
  p_actor_id uuid,p_institution_id uuid,p_email text
) returns table(user_id uuid,email_confirmed_at timestamptz)
language plpgsql stable security definer
set search_path=pg_catalog,public,auth
as $function$
begin
  if p_actor_id is null or not public.is_active_institution_admin_actor(p_actor_id,p_institution_id) then
    raise exception 'Only the institution administrator can check staff accounts';
  end if;
  return query
    select u.id,u.email_confirmed_at from auth.users u
    where lower(u.email)=lower(trim(p_email))
    order by u.created_at desc limit 1;
end;
$function$;
revoke all on function public.lookup_auth_user_by_email(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.lookup_auth_user_by_email(uuid,uuid,text) to service_role;

create or replace function public.create_institution_staff_invitation(
  p_actor_id uuid,p_institution_id uuid,p_auth_user_id uuid,p_email text,
  p_display_name text,p_department text,p_job_title text,p_staff_category text,
  p_teaching_role text,p_access_profile text,p_programme_id uuid,p_expires_at timestamptz
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare
  institution_status text;
  sequence_value bigint;
  staff_no text;
  normalized_no text;
  invitation_id uuid;
  existing_status text;
begin
  if p_actor_id is null or not public.is_active_institution_admin_actor(p_actor_id,p_institution_id) then
    raise exception 'Only the institution administrator can invite school staff';
  end if;
  select status into institution_status from public.institutions where id=p_institution_id;
  if institution_status not in ('approved','published') then raise exception 'Institution is not active'; end if;
  if p_auth_user_id is null or lower(trim(coalesce(p_email,''))) !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'A valid staff email is required';
  end if;
  if length(trim(coalesce(p_display_name,'')))<2 or length(trim(p_display_name))>160 then raise exception 'Enter the staff member full name'; end if;
  if p_staff_category not in ('teaching','non_teaching') then raise exception 'Choose a staff category'; end if;
  if p_staff_category='teaching' and p_teaching_role<>'tutor' then raise exception 'All institutional teaching staff have the primary role Tutor'; end if;
  if p_staff_category='non_teaching' and p_access_profile not in ('registrar','finance_officer','student_affairs_officer','matron','librarian','ict_technician','procurement_officer','human_resources_officer','secretary','stores_officer','maintenance_officer','security_officer','groundskeeper','driver') then raise exception 'Choose a valid non-teaching appointment'; end if;
  if p_programme_id is not null then raise exception 'Programme scope belongs to an appointment, not the primary staff category'; end if;
  if p_expires_at<=now() or p_expires_at>now()+interval '1 hour' then raise exception 'Invitation expiry is invalid'; end if;
  if exists(select 1 from public.role_assignments r where r.user_id=p_auth_user_id and r.status='active' and r.role in ('global_admin','institution_admin','institution_finance','independent_student','institutional_student')) then raise exception 'This account cannot be assigned a school staff role'; end if;
  update public.institution_staff_invitations set status='expired'
    where institution_id=p_institution_id and status='pending' and expires_at<=now();
  if exists(select 1 from public.institution_staff_invitations i where i.institution_id=p_institution_id and i.normalized_email=lower(trim(p_email)) and i.status='pending' and i.expires_at>now()) then
    raise exception 'A pending invitation already exists for this email';
  end if;
  select d.staff_number,d.normalized_staff_number,d.status
    into staff_no,normalized_no,existing_status
    from public.institution_staff_directory d
    where d.institution_id=p_institution_id and d.user_id=p_auth_user_id
    for update;
  if existing_status is not null and existing_status<>'inactive' then
    raise exception 'This staff member is already active in the directory';
  end if;
  if staff_no is null then
    insert into public.institution_staff_counters(institution_id,next_value) values(p_institution_id,1)
      on conflict(institution_id) do nothing;
    update public.institution_staff_counters set next_value=next_value+1
      where institution_id=p_institution_id returning next_value-1 into sequence_value;
    staff_no:='STF-'||lpad(sequence_value::text,4,'0');
    normalized_no:='stf'||lpad(sequence_value::text,4,'0');
  end if;
  insert into public.institution_staff_invitations(
    institution_id,auth_user_id,email,normalized_email,staff_number,normalized_staff_number,
    display_name,department,job_title,staff_category,teaching_role,access_profile,
    invited_by,expires_at,programme_id
  ) values (
    p_institution_id,p_auth_user_id,lower(trim(p_email)),lower(trim(p_email)),staff_no,normalized_no,
    trim(p_display_name),left(trim(coalesce(p_department,'')),120),left(trim(coalesce(p_job_title,'')),80),
    p_staff_category,p_teaching_role,p_access_profile,p_actor_id,p_expires_at,p_programme_id
  ) returning id into invitation_id;
  insert into public.institution_staff_directory(
    institution_id,user_id,staff_number,normalized_staff_number,full_name,department,job_title,status,created_by,staff_category,assigned_role
  ) values (
    p_institution_id,p_auth_user_id,staff_no,normalized_no,trim(p_display_name),
    left(trim(coalesce(p_department,'')),120),left(trim(coalesce(p_job_title,'')),80),'inactive',p_actor_id,p_staff_category,coalesce(p_teaching_role,p_access_profile)
  ) on conflict(institution_id,user_id) do update set
    full_name=excluded.full_name,department=excluded.department,job_title=excluded.job_title,
    status='inactive',staff_category=excluded.staff_category,assigned_role=excluded.assigned_role,updated_at=now();
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(p_actor_id,p_institution_id,'institution_staff_invited','institution_staff_invitations',
    invitation_id::text,jsonb_build_object('email',lower(trim(p_email)),'staff_number',staff_no,'staff_category',p_staff_category,
      'teaching_role',p_teaching_role,'access_profile',p_access_profile));
  return jsonb_build_object('id',invitation_id,'staff_number',staff_no);
end;
$function$;
revoke all on function public.create_institution_staff_invitation(uuid,uuid,uuid,text,text,text,text,text,text,text,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.create_institution_staff_invitation(uuid,uuid,uuid,text,text,text,text,text,text,text,uuid,timestamptz) to service_role;

create or replace function public.finalize_institution_staff_invitation(p_auth_user_id uuid)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare
  auth_email text;
  confirmed_at timestamptz;
  invitation public.institution_staff_invitations%rowtype;
  role_name text;
  permission_name text;
begin
  select lower(email),email_confirmed_at into auth_email,confirmed_at from auth.users where id=p_auth_user_id;
  if auth_email is null or confirmed_at is null then raise exception 'Verify your email before activating school access'; end if;
  select * into invitation from public.institution_staff_invitations
  where auth_user_id=p_auth_user_id and normalized_email=auth_email and status='pending'
    and expires_at>now() and revoked_at is null
  order by created_at desc limit 1 for update;
  if not found then raise exception 'No valid pending school staff invitation was found'; end if;

  insert into public.institution_memberships(institution_id,user_id,status)
  values(invitation.institution_id,p_auth_user_id,'active')
  on conflict(institution_id,user_id) do update set status='active';

  role_name:=case when invitation.staff_category='teaching' then invitation.teaching_role else 'institution_staff' end;
  update public.role_assignments set status='active',granted_by=invitation.invited_by
    where user_id=p_auth_user_id and role=role_name and institution_id=invitation.institution_id;
  if not found then
    insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
    values(p_auth_user_id,role_name,invitation.institution_id,'active',invitation.invited_by);
  end if;

  if invitation.staff_category='non_teaching' then
    insert into public.institution_staff_access(
      institution_id,user_id,access_profile,role_title,programme_id,status,granted_by,updated_at
    ) values(
      invitation.institution_id,p_auth_user_id,invitation.access_profile,
      coalesce(nullif(invitation.job_title,''),case invitation.access_profile
        when 'registrar' then 'Registrar / Receptionist' when 'finance_officer' then 'Accountant'
        when 'student_affairs_officer' then 'Student Affairs Officer' when 'matron' then 'Matron'
        when 'librarian' then 'Librarian' when 'ict_technician' then 'ICT Technician'
        when 'procurement_officer' then 'Procurement Officer' when 'human_resources_officer' then 'Human Resource Officer'
        when 'secretary' then 'Secretary' when 'stores_officer' then 'Stores Officer'
        when 'maintenance_officer' then 'Maintenance Officer' when 'security_officer' then 'Security Officer'
        when 'groundskeeper' then 'Groundskeeper' when 'driver' then 'Driver'
        else initcap(replace(invitation.access_profile,'_',' ')) end),
      invitation.programme_id,'active',invitation.invited_by,now()
    ) on conflict(institution_id,user_id,access_profile) do update
      set status='active',revoked_at=null,granted_by=excluded.granted_by,updated_at=now();
  end if;

  if invitation.access_profile='finance_officer' then
    update public.role_assignments set status='active',granted_by=invitation.invited_by
      where user_id=p_auth_user_id and role='institution_finance' and institution_id=invitation.institution_id;
    if not found then
      insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
      values(p_auth_user_id,'institution_finance',invitation.institution_id,'active',invitation.invited_by);
    end if;
    foreach permission_name in array array['view','record','edit_draft','approve','post','reverse','reconcile'] loop
      update public.institution_finance_permissions set granted_by=invitation.invited_by,granted_at=now(),revoked_at=null
        where institution_id=invitation.institution_id and user_id=p_auth_user_id and permission=permission_name;
      if not found then
        insert into public.institution_finance_permissions(institution_id,user_id,permission,granted_by)
        values(invitation.institution_id,p_auth_user_id,permission_name,invitation.invited_by);
      end if;
    end loop;
    insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(invitation.invited_by,invitation.institution_id,'finance.access_granted','user',p_auth_user_id::text,
      jsonb_build_object('permissions',to_jsonb(array['view','record','edit_draft','approve','post','reverse','reconcile'])));
  end if;

  update public.institution_staff_directory set status='active',updated_at=now()
    where institution_id=invitation.institution_id and user_id=p_auth_user_id;
  update public.institution_staff_invitations set status='accepted',accepted_at=now()
    where id=invitation.id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(p_auth_user_id,invitation.institution_id,'institution_staff_invitation_accepted',
    'institution_staff_invitations',invitation.id::text,
    jsonb_build_object('staff_number',invitation.staff_number,'staff_category',invitation.staff_category,'role',role_name));
  return jsonb_build_object('staff_number',invitation.staff_number,'institution_id',invitation.institution_id,'role',role_name);
end;
$function$;
revoke all on function public.finalize_institution_staff_invitation(uuid) from public,anon,authenticated;
grant execute on function public.finalize_institution_staff_invitation(uuid) to service_role;

create or replace function public.revoke_institution_staff_invitation(p_actor_id uuid,p_invitation_id uuid)
returns boolean
language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare invitation public.institution_staff_invitations%rowtype;
begin
  select * into invitation from public.institution_staff_invitations where id=p_invitation_id for update;
  if not found or not public.is_active_institution_admin_actor(p_actor_id,invitation.institution_id) then
    raise exception 'Invitation access could not be verified';
  end if;
  if invitation.status<>'pending' then raise exception 'Only pending invitations can be revoked'; end if;
  update public.institution_staff_invitations set status='revoked',revoked_at=now() where id=p_invitation_id;
  update public.institution_staff_directory set status='inactive',updated_at=now()
    where institution_id=invitation.institution_id and user_id=invitation.auth_user_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(p_actor_id,invitation.institution_id,'institution_staff_invitation_revoked',
    'institution_staff_invitations',p_invitation_id::text,jsonb_build_object('staff_number',invitation.staff_number));
  return true;
end;
$function$;
revoke all on function public.revoke_institution_staff_invitation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.revoke_institution_staff_invitation(uuid,uuid) to service_role;


drop function if exists public.list_institution_staff_directory(uuid);
create function public.list_institution_staff_directory(p_institution_id uuid)
returns table(
  user_id uuid,staff_number text,email text,display_name text,department text,job_title text,
  status text,responsibilities text[],staff_category text,assigned_role text
)
language plpgsql stable security definer
set search_path=pg_catalog,public,auth
as $function$
begin
  if auth.uid() is null or not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the school administrator can view the staff directory';
  end if;
  return query
    select d.user_id,d.staff_number,u.email::text,d.full_name,d.department,d.job_title,d.status,
      coalesce(a.responsibilities,'{}'::text[]),d.staff_category,d.assigned_role
    from public.institution_staff_directory d
    join auth.users u on u.id=d.user_id
    left join lateral (
      select array_agg(distinct x.role_title order by x.role_title) as responsibilities
      from public.institution_staff_access x
      where x.institution_id=d.institution_id and x.user_id=d.user_id and x.status='active'
    ) a on true
    where d.institution_id=p_institution_id
    order by d.staff_category,d.staff_number;
end;
$function$;
revoke all on function public.list_institution_staff_directory(uuid) from public,anon;
grant execute on function public.list_institution_staff_directory(uuid) to authenticated;
