-- Explicit read-only fee schedule appointment for staff who need exceptional access.
begin;

alter table public.institution_staff_access
  drop constraint if exists institution_staff_access_access_profile_check;
alter table public.institution_staff_access
  add constraint institution_staff_access_access_profile_check check (access_profile = any(array[
    'registrar','head_of_department','examinations_officer','finance_officer',
    'student_affairs_officer','matron','principal','deputy_principal',
    'clinical_instructor','clinical_placement_coordinator','skills_lab_instructor',
    'research_coordinator','quality_assurance_officer','ict_technician','librarian',
    'procurement_officer','human_resources_officer','secretary','stores_officer',
    'maintenance_officer','security_officer','groundskeeper','driver','fee_schedule_viewer'
  ]) or (access_profile='timetable_coordinator' and status='revoked'));

create or replace function public.manage_institution_fee_schedule_viewer(
  p_action text,p_institution_id uuid,p_user_id uuid
) returns void
language plpgsql security definer
set search_path=pg_catalog,public,private,auth
as $function$
begin
  if auth.uid() is null or not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the School Administrator can manage exceptional fee schedule viewing access';
  end if;
  if p_action is null or p_action not in ('grant','revoke') then raise exception 'Unsupported fee schedule access action'; end if;
  if p_user_id=auth.uid() then raise exception 'Administrators cannot grant this access to themselves'; end if;
  if not exists(
    select 1 from public.institution_staff_directory d
    join public.institution_memberships m on m.institution_id=d.institution_id and m.user_id=d.user_id
    where d.institution_id=p_institution_id and d.user_id=p_user_id
      and d.status='active' and m.status='active'
  ) then raise exception 'Choose an active staff member at this institution'; end if;

  if p_action='grant' then
    insert into public.institution_staff_access(
      institution_id,user_id,access_profile,role_title,programme_id,status,granted_by,revoked_at,updated_at
    ) values(
      p_institution_id,p_user_id,'fee_schedule_viewer','Fee Schedule Viewer',null,'active',auth.uid(),null,now()
    ) on conflict(institution_id,user_id,access_profile) do update
      set role_title='Fee Schedule Viewer',status='active',granted_by=auth.uid(),revoked_at=null,updated_at=now();
  else
    update public.institution_staff_access set status='revoked',revoked_at=now(),updated_at=now()
    where institution_id=p_institution_id and user_id=p_user_id
      and access_profile='fee_schedule_viewer' and status='active';
  end if;

  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(auth.uid(),p_institution_id,
    case when p_action='grant' then 'institution_fee_schedule_view_access_granted' else 'institution_fee_schedule_view_access_revoked' end,
    'institution_staff_access',p_user_id::text,jsonb_build_object('appointment','fee_schedule_viewer'));
end;
$function$;
revoke all on function public.manage_institution_fee_schedule_viewer(text,uuid,uuid) from public,anon;
grant execute on function public.manage_institution_fee_schedule_viewer(text,uuid,uuid) to authenticated;

create or replace function private.has_institution_course_fee_schedule_access(target_institution uuid,target_programme uuid)
returns boolean
language sql stable security definer
set search_path=pg_catalog,public,private,auth
as $function$
  select (select auth.uid()) is not null and (
    public.has_institution_finance_permission(target_institution,'view')
    or exists (
      select 1 from public.institution_memberships m
      join public.role_assignments r on r.user_id=m.user_id and r.institution_id=m.institution_id
      join public.student_enrolments e on e.user_id=m.user_id and e.institution_id=m.institution_id
      where m.user_id=(select auth.uid()) and m.institution_id=target_institution
        and e.programme_id=target_programme and e.status='active'
        and m.status='active' and r.status='active' and r.role='institutional_student'
    )
    or exists (
      select 1 from public.institution_memberships m
      join public.institution_staff_access a on a.user_id=m.user_id and a.institution_id=m.institution_id
      where m.user_id=(select auth.uid()) and m.institution_id=target_institution
        and m.status='active' and a.status='active'
        and a.access_profile in ('registrar','principal','deputy_principal','fee_schedule_viewer')
    )
  );
$function$;
revoke all on function private.has_institution_course_fee_schedule_access(uuid,uuid) from public,anon;
grant execute on function private.has_institution_course_fee_schedule_access(uuid,uuid) to authenticated;

commit;
