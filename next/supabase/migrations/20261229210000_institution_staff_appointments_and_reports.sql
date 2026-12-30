-- Institutional appointments, scoped permissions and open-ended staff reports.
-- This migration is prepared for the coordinated release; it is not applied to production here.

alter table public.institution_staff_access
  drop constraint if exists institution_staff_access_access_profile_check;

update public.institution_staff_access
set status='revoked',revoked_at=coalesce(revoked_at,now()),updated_at=now()
where access_profile='timetable_coordinator' and status='active';

alter table public.institution_staff_access
  add constraint institution_staff_access_access_profile_check check (access_profile = any(array[
    'registrar','head_of_department','examinations_officer','finance_officer',
    'student_affairs_officer','matron',
    'principal','deputy_principal','clinical_instructor','clinical_placement_coordinator',
    'skills_lab_instructor','research_coordinator','quality_assurance_officer','ict_technician',
    'librarian','procurement_officer','human_resources_officer','secretary','stores_officer',
    'maintenance_officer','security_officer','groundskeeper','driver'
  ]) or (access_profile='timetable_coordinator' and status='revoked'));

-- Pending invitations can carry several appointments without creating duplicate staff identities.
create table if not exists public.institution_staff_invitation_appointments (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.institution_staff_invitations(id) on delete cascade,
  appointment text not null check (appointment = any(array[
    'principal','deputy_principal','head_of_department','examinations_officer',
    'clinical_instructor','clinical_placement_coordinator',
    'skills_lab_instructor','research_coordinator','quality_assurance_officer','ict_technician',
    'registrar','finance_officer','student_affairs_officer','matron','librarian',
    'procurement_officer','human_resources_officer','secretary','stores_officer',
    'maintenance_officer','security_officer','groundskeeper','driver'
  ])),
  role_title text not null,
  programme_id uuid references public.programmes(id),
  created_at timestamptz not null default now(),
  unique(invitation_id,appointment),
  check ((appointment='head_of_department' and programme_id is not null) or (appointment<>'head_of_department' and programme_id is null))
);
alter table public.institution_staff_invitation_appointments enable row level security;
revoke all on public.institution_staff_invitation_appointments from public,anon,authenticated;
grant select on public.institution_staff_invitation_appointments to authenticated;
create policy institution_staff_invitation_appointments_admin_read
  on public.institution_staff_invitation_appointments for select to authenticated
  using (exists (
    select 1 from public.institution_staff_invitations i
    where i.id=invitation_id and (public.is_active_institution_admin(i.institution_id) or public.is_global_admin())
  ));

create or replace function public.set_institution_staff_invitation_appointments(
  p_invitation_id uuid,p_appointments jsonb
) returns integer
language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare
  invitation public.institution_staff_invitations%rowtype;
  item jsonb;
  appointment_key text;
  programme uuid;
  title text;
  inserted_count integer:=0;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then
    raise exception 'Service access is required';
  end if;
  select * into invitation from public.institution_staff_invitations where id=p_invitation_id for update;
  if not found or invitation.status<>'pending' then raise exception 'Pending staff invitation not found'; end if;
  delete from public.institution_staff_invitation_appointments where invitation_id=p_invitation_id;
  if p_appointments is null or jsonb_typeof(p_appointments)<>'array' then return 0; end if;
  for item in select value from jsonb_array_elements(p_appointments)
  loop
    appointment_key:=item->>'appointment';
    programme:=nullif(item->>'programmeId','')::uuid;
    title:=left(trim(coalesce(item->>'title','')),80);
    if appointment_key is null or appointment_key not in (
      'principal','deputy_principal','head_of_department','examinations_officer',
      'clinical_instructor','clinical_placement_coordinator',
      'skills_lab_instructor','research_coordinator','quality_assurance_officer','ict_technician',
      'registrar','finance_officer','student_affairs_officer','matron','librarian',
      'procurement_officer','human_resources_officer','secretary','stores_officer',
      'maintenance_officer','security_officer','groundskeeper','driver'
    ) then raise exception 'Unsupported staff appointment'; end if;
    if appointment_key='head_of_department' then
      if programme is null or not exists(
        select 1 from public.institution_programme_offerings o
        where o.institution_id=invitation.institution_id and o.programme_id=programme and o.status='active'
      ) then raise exception 'Choose an active programme for the Head of Department'; end if;
    else
      programme:=null;
    end if;
    if invitation.staff_category='teaching' and appointment_key in (
      'registrar','finance_officer','student_affairs_officer','matron','librarian',
      'procurement_officer','human_resources_officer','secretary','stores_officer',
      'maintenance_officer','security_officer','groundskeeper','driver'
    ) then raise exception 'Choose a teaching appointment for teaching staff'; end if;
    if invitation.staff_category='non_teaching' and appointment_key in (
      'principal','deputy_principal','head_of_department','examinations_officer',
      'clinical_instructor','clinical_placement_coordinator',
      'skills_lab_instructor','research_coordinator','quality_assurance_officer'
    ) then raise exception 'Choose a non-teaching appointment for non-teaching staff'; end if;
    if appointment_key=invitation.access_profile then continue; end if;
    insert into public.institution_staff_invitation_appointments(invitation_id,appointment,role_title,programme_id)
    values(p_invitation_id,appointment_key,coalesce(nullif(title,''),case appointment_key
      when 'head_of_department' then 'Head of Department' when 'ict_technician' then 'ICT Technician'
      when 'skills_lab_instructor' then 'Skills Laboratory Instructor' when 'human_resources_officer' then 'Human Resource Officer'
      when 'finance_officer' then 'Accountant' when 'registrar' then 'Registrar / Receptionist'
      else initcap(replace(appointment_key,'_',' ')) end),programme);
    inserted_count:=inserted_count+1;
  end loop;
  return inserted_count;
end;
$function$;
revoke all on function public.set_institution_staff_invitation_appointments(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.set_institution_staff_invitation_appointments(uuid,jsonb) to service_role;

create or replace function public.apply_institution_staff_invitation_appointments(p_auth_user_id uuid)
returns integer
language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare
  invitation public.institution_staff_invitations%rowtype;
  item record;
  count_applied integer:=0;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service access is required'; end if;
  select * into invitation from public.institution_staff_invitations
  where auth_user_id=p_auth_user_id and status='accepted'
  order by accepted_at desc limit 1;
  if not found then raise exception 'Accepted staff invitation not found'; end if;
  for item in
    select a.* from public.institution_staff_invitation_appointments a
    where a.invitation_id=invitation.id
  loop
    insert into public.institution_staff_access(
      institution_id,user_id,access_profile,role_title,programme_id,status,granted_by,revoked_at,updated_at
    ) values(
      invitation.institution_id,p_auth_user_id,item.appointment,item.role_title,item.programme_id,
      'active',invitation.invited_by,null,now()
    ) on conflict(institution_id,user_id,access_profile) do update
      set role_title=excluded.role_title,programme_id=excluded.programme_id,status='active',
          granted_by=excluded.granted_by,revoked_at=null,updated_at=now();
    if item.appointment='principal' then
      insert into public.institution_finance_permissions(institution_id,user_id,permission,granted_by,granted_at,revoked_at)
      values(invitation.institution_id,p_auth_user_id,'view',invitation.invited_by,now(),null)
      on conflict(institution_id,user_id,permission) do update
        set granted_by=excluded.granted_by,granted_at=now(),revoked_at=null;
    elsif item.appointment='finance_officer' then
      update public.role_assignments set status='active',granted_by=invitation.invited_by
        where user_id=p_auth_user_id and role='institution_finance' and institution_id=invitation.institution_id;
      if not found then
        insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
        values(p_auth_user_id,'institution_finance',invitation.institution_id,'active',invitation.invited_by)
        on conflict do nothing;
      end if;
      perform public.grant_institution_finance_access(
        invitation.institution_id,p_auth_user_id,array['view','record','edit_draft','approve','post','reverse','reconcile','export','manage_access']
      );
    end if;
    insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(invitation.invited_by,invitation.institution_id,'institution_staff_appointment_assigned',
      'institution_staff_access',p_auth_user_id::text,
      jsonb_build_object('appointment',item.appointment,'role_title',item.role_title,'programme_id',item.programme_id));
    count_applied:=count_applied+1;
  end loop;
  return count_applied;
end;
$function$;
revoke all on function public.apply_institution_staff_invitation_appointments(uuid) from public,anon,authenticated;
grant execute on function public.apply_institution_staff_invitation_appointments(uuid) to service_role;

create or replace function public.manage_institution_staff_appointment(
  p_action text,p_institution_id uuid,p_user_id uuid,p_appointment text,
  p_role_title text default null,p_programme_id uuid default null
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare
  actor uuid:=auth.uid();
  clean_title text;
  result_id uuid;
  staff_category text;
begin
  if actor is null or not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Only the School Administrator can manage staff appointments';
  end if;
  if p_action is null or p_action not in ('grant','revoke') then raise exception 'Unsupported appointment action'; end if;
  if p_appointment not in (
    'principal','deputy_principal','head_of_department','examinations_officer',
    'clinical_instructor','clinical_placement_coordinator',
    'skills_lab_instructor','research_coordinator','quality_assurance_officer','ict_technician',
    'registrar','finance_officer','student_affairs_officer','matron','librarian',
    'procurement_officer','human_resources_officer','secretary','stores_officer',
    'maintenance_officer','security_officer','groundskeeper','driver'
  ) then raise exception 'Unsupported appointment'; end if;
  select d.staff_category into staff_category from public.institution_staff_directory d
    where d.institution_id=p_institution_id and d.user_id=p_user_id and d.status='active';
  if staff_category is null then raise exception 'Choose an active staff member at this institution'; end if;
  if staff_category='teaching' and p_appointment in ('registrar','finance_officer','student_affairs_officer','matron','librarian','procurement_officer','human_resources_officer','secretary','stores_officer','maintenance_officer','security_officer','groundskeeper','driver') then
    raise exception 'Choose a teaching appointment for teaching staff';
  end if;
  if staff_category='non_teaching' and p_appointment in ('principal','deputy_principal','head_of_department','examinations_officer','clinical_instructor','clinical_placement_coordinator','skills_lab_instructor','research_coordinator','quality_assurance_officer') then
    raise exception 'Choose a non-teaching appointment for non-teaching staff';
  end if;
  if p_programme_id is not null and p_appointment<>'head_of_department' then
    raise exception 'Programme scope is only available for the Head of Department';
  end if;
  if p_appointment='head_of_department' and (
    p_programme_id is null or not exists(
      select 1 from public.institution_programme_offerings o
      where o.institution_id=p_institution_id and o.programme_id=p_programme_id and o.status='active'
    )
  ) then raise exception 'Choose an active programme for the Head of Department'; end if;
  if p_action='grant' then
    if not exists(
      select 1 from public.institution_staff_directory d
      join public.institution_memberships m on m.institution_id=d.institution_id and m.user_id=d.user_id and m.status='active'
      join public.role_assignments r on r.user_id=d.user_id and r.institution_id=d.institution_id and r.status='active'
      where d.institution_id=p_institution_id and d.user_id=p_user_id and d.status='active'
        and r.role in ('institution_staff','tutor','lecturer')
    ) then raise exception 'Choose an active staff member at this institution'; end if;
    clean_title:=coalesce(nullif(left(trim(coalesce(p_role_title,'')),80),''),case p_appointment
      when 'head_of_department' then 'Head of Department' when 'ict_technician' then 'ICT Technician'
      when 'skills_lab_instructor' then 'Skills Laboratory Instructor' when 'human_resources_officer' then 'Human Resource Officer'
      when 'finance_officer' then 'Accountant' when 'registrar' then 'Registrar / Receptionist'
      else initcap(replace(p_appointment,'_',' ')) end);
    insert into public.institution_staff_access(
      institution_id,user_id,access_profile,role_title,programme_id,status,granted_by,revoked_at,updated_at
    ) values(p_institution_id,p_user_id,p_appointment,clean_title,p_programme_id,'active',actor,null,now())
    on conflict(institution_id,user_id,access_profile) do update
      set role_title=excluded.role_title,programme_id=excluded.programme_id,status='active',
          granted_by=actor,revoked_at=null,updated_at=now()
    returning id into result_id;
    if p_appointment='principal' then
      insert into public.institution_finance_permissions(institution_id,user_id,permission,granted_by,granted_at,revoked_at)
      values(p_institution_id,p_user_id,'view',actor,now(),null)
      on conflict(institution_id,user_id,permission) do update
        set granted_by=actor,granted_at=now(),revoked_at=null;
    elsif p_appointment='finance_officer' then
      update public.role_assignments set status='active',granted_by=actor
        where user_id=p_user_id and institution_id=p_institution_id and role='institution_finance';
      if not found then
        insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
        values(p_user_id,'institution_finance',p_institution_id,'active',actor) on conflict do nothing;
      end if;
      perform public.grant_institution_finance_access(
        p_institution_id,p_user_id,array['view','record','edit_draft','approve','post','reverse','reconcile','export','manage_access']
      );
    end if;
    insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(actor,p_institution_id,'institution_staff_appointment_assigned','institution_staff_access',result_id::text,
      jsonb_build_object('user_id',p_user_id,'appointment',p_appointment,'role_title',clean_title,'programme_id',p_programme_id));
    return jsonb_build_object('status','active','id',result_id);
  end if;
  update public.institution_staff_access set status='revoked',revoked_at=now(),updated_at=now()
    where institution_id=p_institution_id and user_id=p_user_id and access_profile=p_appointment and status='active'
    returning id into result_id;
  if result_id is null then raise exception 'No active appointment was found'; end if;
  if p_appointment='principal' and not exists(
    select 1 from public.institution_staff_access a
    where a.institution_id=p_institution_id and a.user_id=p_user_id and a.status='active'
      and a.access_profile in ('principal','finance_officer')
  ) then
    update public.institution_finance_permissions set revoked_at=now()
      where institution_id=p_institution_id and user_id=p_user_id and permission='view' and revoked_at is null;
  end if;
  if p_appointment='finance_officer' then
    if exists(select 1 from public.institution_staff_access a where a.institution_id=p_institution_id and a.user_id=p_user_id and a.access_profile='principal' and a.status='active') then
      perform public.revoke_institution_finance_access(p_institution_id,p_user_id,array['record','edit_draft','approve','post','reverse','reconcile','export','manage_access']);
    else
      perform public.revoke_institution_finance_access(p_institution_id,p_user_id,array['view','record','edit_draft','approve','post','reverse','reconcile','export','manage_access']);
    end if;
    update public.role_assignments set status='revoked'
      where institution_id=p_institution_id and user_id=p_user_id and role='institution_finance' and status='active';
  end if;
  if staff_category='non_teaching' then
    if exists(select 1 from public.institution_staff_access a where a.institution_id=p_institution_id and a.user_id=p_user_id and a.status='active') then
      update public.institution_staff_directory d
      set assigned_role=remaining.access_profile,job_title=remaining.role_title,updated_at=now()
      from (
        select a.access_profile,a.role_title from public.institution_staff_access a
        where a.institution_id=p_institution_id and a.user_id=p_user_id and a.status='active'
        order by a.created_at desc limit 1
      ) remaining
      where d.institution_id=p_institution_id and d.user_id=p_user_id;
    else
      update public.institution_staff_directory set status='inactive',updated_at=now()
        where institution_id=p_institution_id and user_id=p_user_id;
      update public.role_assignments set status='revoked'
        where institution_id=p_institution_id and user_id=p_user_id and role='institution_staff' and status='active';
      update public.institution_memberships set status='ended'
        where institution_id=p_institution_id and user_id=p_user_id and status='active';
    end if;
  end if;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(actor,p_institution_id,'institution_staff_appointment_revoked','institution_staff_access',result_id::text,
    jsonb_build_object('user_id',p_user_id,'appointment',p_appointment));
  return jsonb_build_object('status','revoked','id',result_id);
end;
$function$;
revoke all on function public.manage_institution_staff_appointment(text,uuid,uuid,text,text,uuid) from public,anon;
grant execute on function public.manage_institution_staff_appointment(text,uuid,uuid,text,text,uuid) to authenticated;

create or replace function private.has_institution_permission(target_institution uuid, required_permission text)
returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select public.is_active_institution_admin(target_institution)
    or exists (
      select 1 from public.institution_staff_access a
      where a.user_id=(select auth.uid()) and a.institution_id=target_institution and a.status='active'
        and case a.access_profile
          when 'registrar' then required_permission=any(array['institution.read','students.read','students.manage','records.read','records.manage'])
          when 'principal' then required_permission=any(array['institution.read','students.read','academics.read','assessments.read','reports.read'])
          when 'deputy_principal' then required_permission=any(array['institution.read','students.read','academics.read','assessments.read','reports.read'])
          when 'head_of_department' then required_permission='institution.read'
          when 'examinations_officer' then required_permission=any(array['institution.read','assessments.read','assessments.manage','records.read','timetable.read'])
          when 'finance_officer' then required_permission=any(array['finance.view','finance.record','finance.reconcile'])
          when 'student_affairs_officer' then required_permission=any(array['institution.read','students.read','announcements.read','announcements.manage','notifications.read'])
          when 'matron' then required_permission=any(array['institution.read','hostels.read','hostels.manage'])
          when 'clinical_instructor' then required_permission=any(array['institution.read','academics.read','assessments.read'])
          when 'clinical_placement_coordinator' then required_permission=any(array['institution.read'])
          when 'skills_lab_instructor' then required_permission=any(array['institution.read','academics.read'])
          when 'research_coordinator' then required_permission=any(array['institution.read'])
          when 'quality_assurance_officer' then required_permission=any(array['institution.read'])
          when 'ict_technician' then required_permission=any(array['institution.read'])
          when 'librarian' then required_permission=any(array['institution.read','library.read','library.manage'])
          when 'procurement_officer' then required_permission=any(array['institution.read','procurement.read','procurement.manage'])
          when 'human_resources_officer' then required_permission=any(array['institution.read','staff.read','staff.manage'])
          when 'secretary' then required_permission=any(array['institution.read'])
          when 'stores_officer' then required_permission=any(array['institution.read','stores.read','stores.manage'])
          when 'maintenance_officer' then required_permission=any(array['institution.read'])
          when 'security_officer' then required_permission=any(array['institution.read'])
          when 'groundskeeper' then required_permission=any(array['institution.read'])
          when 'driver' then required_permission=any(array['institution.read'])
          else false
        end
    );
$function$;



-- HOD permissions are programme-scoped; other appointments retain their institution-wide permission map.
create or replace function private.has_institution_programme_permission(
  target_institution uuid,target_programme uuid,required_permission text
) returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select public.is_active_institution_admin(target_institution)
    or private.has_institution_permission(target_institution,required_permission)
    or exists(
      select 1 from public.institution_staff_access h
      join public.institution_memberships m on m.institution_id=h.institution_id and m.user_id=h.user_id and m.status='active'
      join public.role_assignments r on r.institution_id=h.institution_id and r.user_id=h.user_id and r.role in ('tutor','lecturer') and r.status='active'
      where h.user_id=(select auth.uid()) and h.institution_id=target_institution
        and h.access_profile='head_of_department' and h.status='active'
        and (h.programme_id is null or h.programme_id=target_programme)
        and required_permission in ('academics.read','academics.manage','assessments.read','assessments.manage')
    );
$function$;
revoke all on function private.has_institution_programme_permission(uuid,uuid,text) from public,anon;
grant execute on function private.has_institution_programme_permission(uuid,uuid,text) to authenticated;

drop policy if exists assessments_delegated_read on public.assessments;
create policy assessments_delegated_read on public.assessments for select to authenticated
  using (is_global_admin() or private.has_institution_programme_permission(institution_id,programme_id,'assessments.read'));

drop policy if exists assessments_delegated_insert on public.assessments;
create policy assessments_delegated_insert on public.assessments for insert to authenticated
  with check (created_by=(select auth.uid()) and (is_global_admin() or private.has_institution_programme_permission(institution_id,programme_id,'assessments.manage')));

drop policy if exists assessments_delegated_update on public.assessments;
create policy assessments_delegated_update on public.assessments for update to authenticated
  using (is_global_admin() or private.has_institution_programme_permission(institution_id,programme_id,'assessments.manage'))
  with check (is_global_admin() or private.has_institution_programme_permission(institution_id,programme_id,'assessments.manage'));

drop policy if exists assessments_delegated_delete on public.assessments;
create policy assessments_delegated_delete on public.assessments for delete to authenticated
  using (status='draft' and (is_global_admin() or private.has_institution_programme_permission(institution_id,programme_id,'assessments.manage')));

drop policy if exists assessment_attempts_delegated_read on public.assessment_attempts;
create policy assessment_attempts_delegated_read on public.assessment_attempts for select to authenticated
  using (exists(
    select 1 from public.assessments a
    where a.id=assessment_attempts.assessment_id
      and (is_global_admin() or private.has_institution_programme_permission(a.institution_id,a.programme_id,'assessments.read'))
  ));

drop policy if exists historical_results_read_scoped on public.historical_academic_results;
create policy historical_results_read_scoped on public.historical_academic_results for select to authenticated
  using (
    student_id=(select auth.uid()) or is_global_admin()
    or private.has_institution_permission(institution_id,'students.read')
    or (unit_offering_id is not null and exists(
      select 1 from public.institution_unit_offerings o
      where o.id=historical_academic_results.unit_offering_id
        and private.has_institution_programme_permission(institution_id,o.programme_id,'academics.read')
    ))
  );

-- Resolve student visibility from actual teaching allocations without trusting client-supplied user IDs.
create or replace function private.is_tutor_assigned_to_student(target_institution uuid,target_student uuid)
returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select (select auth.uid()) is not null and exists (
    select 1 from public.institution_memberships m
    join public.role_assignments r on r.institution_id=m.institution_id and r.user_id=m.user_id and r.status='active'
    where m.user_id=(select auth.uid()) and m.institution_id=target_institution and m.status='active'
      and r.role in ('tutor','lecturer')
  ) and (
    exists (
      select 1 from public.student_unit_enrolments se
      join public.lecturer_unit_allocations la
        on la.institution_id=se.institution_id and la.unit_offering_id=se.unit_offering_id
      where se.institution_id=target_institution and se.student_id=target_student
        and se.status in ('enrolled','completed') and la.lecturer_id=(select auth.uid()) and la.status='active'
    )
    or exists (
      select 1 from public.historical_academic_results h
      join public.tutor_authorizations ta
        on ta.institution_id=h.institution_id
       and lower(trim(ta.subject_name))=lower(trim(h.unit_name))
      where h.institution_id=target_institution and h.student_id=target_student
        and ta.tutor_user_id=(select auth.uid()) and ta.status='active'
    )
  );
$function$;
revoke all on function private.is_tutor_assigned_to_student(uuid,uuid) from public,anon;
grant execute on function private.is_tutor_assigned_to_student(uuid,uuid) to authenticated;


create or replace function private.is_tutor_assigned_to_assessment(target_institution uuid,target_assessment uuid)
returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select exists(
    select 1 from public.assessment_attempts x
    where x.assessment_id=target_assessment
      and private.is_tutor_assigned_to_student(target_institution,x.student_id)
  );
$function$;
revoke all on function private.is_tutor_assigned_to_assessment(uuid,uuid) from public,anon;
grant execute on function private.is_tutor_assigned_to_assessment(uuid,uuid) to authenticated;

create policy assessments_assigned_students_read
  on public.assessments for select to authenticated
  using (private.is_tutor_assigned_to_assessment(institution_id,id));


-- Assigned Tutors can read submitted/published marks for the unit offerings they teach.
create policy assessment_attempts_assigned_teaching_read
  on public.assessment_attempts for select to authenticated
  using (
    exists (
      select 1 from public.assessments a
      where a.id=assessment_attempts.assessment_id
        and private.is_tutor_assigned_to_student(a.institution_id,assessment_attempts.student_id)
    )
  );



create policy institutional_records_assigned_tutor_read
  on public.institutional_records for select to authenticated
  using (
    account_type='student' and account_user_id is not null
    and private.is_tutor_assigned_to_student(institution_id,account_user_id)
  );

-- Tutors can read historical results only for unit offerings assigned to them.
create policy historical_results_assigned_teaching_read
  on public.historical_academic_results for select to authenticated
  using (private.is_tutor_assigned_to_student(institution_id,student_id));

create policy student_unit_results_assigned_teaching_read
  on public.student_unit_result_snapshots for select to authenticated
  using (private.is_tutor_assigned_to_student(institution_id,student_id));

create policy student_unit_results_institution_read
  on public.student_unit_result_snapshots for select to authenticated
  using (exists(
    select 1 from public.institution_unit_offerings o
    where o.id=student_unit_result_snapshots.unit_offering_id
      and private.has_institution_programme_permission(institution_id,o.programme_id,'academics.read')
  ));

-- A flexible essay-style reporting channel for duties that should not be forced into rigid modules.
create table if not exists public.institution_staff_reports (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  submitted_by uuid not null references auth.users(id) on delete restrict,
  appointment text not null,
  title text not null check (length(trim(title)) between 3 and 180),
  reporting_period text not null default '',
  report_body text not null check (length(trim(report_body)) between 30 and 30000),
  status text not null default 'submitted' check (status in ('submitted','reviewed','returned')),
  reviewer_id uuid references auth.users(id),
  reviewer_notes text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists institution_staff_reports_institution_date_idx
  on public.institution_staff_reports(institution_id,submitted_at desc);
alter table public.institution_staff_reports enable row level security;
revoke all on public.institution_staff_reports from public,anon,authenticated;
grant select,insert on public.institution_staff_reports to authenticated;
create policy institution_staff_reports_submit
  on public.institution_staff_reports for insert to authenticated
  with check (
    submitted_by=(select auth.uid())
    and (
      (appointment='tutor' and exists(select 1 from public.role_assignments r where r.user_id=(select auth.uid()) and r.institution_id=institution_staff_reports.institution_id and r.role in ('tutor','lecturer') and r.status='active'))
      or exists(select 1 from public.institution_staff_access a where a.user_id=(select auth.uid()) and a.institution_id=institution_staff_reports.institution_id and a.access_profile=institution_staff_reports.appointment and a.status='active')
    )
    and exists (
      select 1 from public.institution_memberships m
      join public.role_assignments r on r.user_id=m.user_id and r.institution_id=m.institution_id and r.status='active'
      where m.user_id=(select auth.uid()) and m.institution_id=institution_staff_reports.institution_id
        and m.status='active' and r.role in ('institution_staff','tutor','lecturer')
    )
  );
create policy institution_staff_reports_read
  on public.institution_staff_reports for select to authenticated
  using (
    submitted_by=(select auth.uid())
    or public.is_active_institution_admin(institution_id)
    or private.has_institution_permission(institution_id,'reports.read')
  );

create or replace function public.review_institution_staff_report(
  p_report_id uuid,p_status text,p_reviewer_notes text default null
) returns void
language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare report_row public.institution_staff_reports%rowtype;
begin
  select * into report_row from public.institution_staff_reports where id=p_report_id for update;
  if not found or not (
    public.is_active_institution_admin(report_row.institution_id)
    or private.has_institution_permission(report_row.institution_id,'reports.read')
  ) then raise exception 'You are not authorised to review this report'; end if;
  if p_status is null or p_status not in ('reviewed','returned') then raise exception 'Choose reviewed or returned'; end if;
  if report_row.status<>'submitted' then raise exception 'Only submitted reports can be reviewed'; end if;
  update public.institution_staff_reports set status=p_status,reviewer_id=auth.uid(),
    reviewer_notes=left(trim(coalesce(p_reviewer_notes,'')),5000),reviewed_at=now()
  where id=p_report_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(auth.uid(),report_row.institution_id,'institution_staff_report_reviewed',
    'institution_staff_reports',p_report_id::text,jsonb_build_object('status',p_status));
end;
$function$;
revoke all on function public.review_institution_staff_report(uuid,text,text) from public,anon;
grant execute on function public.review_institution_staff_report(uuid,text,text) to authenticated;


create or replace function public.resubmit_institution_staff_report(
  p_report_id uuid,p_title text,p_reporting_period text,p_report_body text
) returns void
language plpgsql security definer
set search_path=pg_catalog,public,auth
as $function$
declare report_row public.institution_staff_reports%rowtype;
begin
  select * into report_row from public.institution_staff_reports where id=p_report_id for update;
  if not found or report_row.submitted_by<>(select auth.uid()) or report_row.status<>'returned' then
    raise exception 'Only the author can revise a returned report';
  end if;
  if length(trim(coalesce(p_title,''))) not between 3 and 180
    or length(trim(coalesce(p_report_body,''))) not between 30 and 30000 then
    raise exception 'Enter a report title and at least 30 characters of report content';
  end if;
  if not (
    (report_row.appointment='tutor' and exists(
      select 1 from public.role_assignments r
      join public.institution_memberships m on m.institution_id=r.institution_id and m.user_id=r.user_id and m.status='active'
      where r.user_id=(select auth.uid()) and r.institution_id=report_row.institution_id and r.role='tutor' and r.status='active'
    ))
    or exists(
      select 1 from public.institution_staff_access a
      join public.institution_memberships m on m.institution_id=a.institution_id and m.user_id=a.user_id and m.status='active'
      where a.user_id=(select auth.uid()) and a.institution_id=report_row.institution_id
        and a.access_profile=report_row.appointment and a.status='active'
    )
  ) then raise exception 'Your appointment no longer permits this report submission'; end if;
  update public.institution_staff_reports
  set title=trim(p_title),reporting_period=left(trim(coalesce(p_reporting_period,'')),120),
      report_body=trim(p_report_body),status='submitted',reviewer_id=null,reviewer_notes=null,reviewed_at=null,
      submitted_at=now()
  where id=p_report_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values((select auth.uid()),report_row.institution_id,'institution_staff_report_resubmitted',
    'institution_staff_reports',p_report_id::text,jsonb_build_object('appointment',report_row.appointment));
end;
$function$;
revoke all on function public.resubmit_institution_staff_report(uuid,text,text,text) from public,anon;
grant execute on function public.resubmit_institution_staff_report(uuid,text,text,text) to authenticated;

