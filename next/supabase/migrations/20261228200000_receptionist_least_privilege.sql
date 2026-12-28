-- Keep receptionist access limited to student records; student activation is OTP-only for new accounts.
CREATE OR REPLACE FUNCTION private.has_institution_permission(target_institution uuid, required_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'private'
AS $function$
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
            'institution.read','students.read','students.manage','records.read','records.manage'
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

CREATE OR REPLACE FUNCTION private.has_institution_permission_for_actor(p_actor_id uuid, p_institution_id uuid, p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'private'
AS $function$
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
            'institution.read','students.read','students.manage','records.read','records.manage'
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
grant execute on function private.has_institution_permission_for_actor(uuid,uuid,text) to service_role;

CREATE OR REPLACE FUNCTION public.create_institutional_invitation(p_actor_id uuid, p_institution_id uuid, p_record_id uuid, p_account_type text, p_token_hash text, p_expires_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'private'
AS $function$
declare rec record; invitation_id uuid; required_permission text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and p_actor_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;
  if p_account_type <> 'tutor' then raise exception 'Student activation uses the official registered email or phone one-time code.'; end if;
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

revoke all on function public.create_institutional_invitation(uuid,uuid,uuid,text,text,timestamptz) from public,anon;
grant execute on function public.create_institutional_invitation(uuid,uuid,uuid,text,text,timestamptz) to authenticated,service_role;
