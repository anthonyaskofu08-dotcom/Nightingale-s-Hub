CREATE OR REPLACE FUNCTION public.manage_institutional_student_status(p_institution_id uuid, p_record_id uuid, p_action text, p_reason text, p_actor_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
  rec public.institutional_records%rowtype;
  next_status text;
  has_other_institution_role boolean;
begin
  if p_actor_id is null or not private.has_institution_permission_for_actor(p_actor_id,p_institution_id,'students.manage') then
    raise exception 'Only authorised student-register staff can change student access';
  end if;
  if p_action not in ('suspend','reinstate','revoke') then raise exception 'Unsupported student access action'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'Enter a reason between 3 and 500 characters'; end if;

  select * into rec from public.institutional_records
  where id=p_record_id and institution_id=p_institution_id and account_type='student'
  for update;
  if not found or rec.account_user_id is null or rec.verification_status<>'verified' then
    raise exception 'Only an activated, verified student record can have access changed';
  end if;

  if not exists(select 1 from public.institution_memberships m where m.user_id=rec.account_user_id and m.institution_id=p_institution_id) then
    raise exception 'Institutional student membership is missing';
  end if;
  if p_action='suspend' and not exists(select 1 from public.role_assignments r where r.user_id=rec.account_user_id and r.institution_id=p_institution_id and r.role='institutional_student' and r.status='active') then
    raise exception 'Active institutional student role is missing';
  elsif p_action='revoke' and not exists(select 1 from public.role_assignments r where r.user_id=rec.account_user_id and r.institution_id=p_institution_id and r.role='institutional_student' and r.status in ('active','suspended')) then
    raise exception 'Institutional student role is missing';
  elsif p_action='reinstate' and not exists(select 1 from public.role_assignments r where r.user_id=rec.account_user_id and r.institution_id=p_institution_id and r.role='institutional_student' and r.status in ('suspended','revoked')) then
    raise exception 'Suspended or revoked institutional student role is missing';
  end if;

  if p_action='suspend' then
    if rec.access_status<>'active' then raise exception 'Only an active student can be suspended'; end if;
    next_status:='suspended';
    update public.role_assignments set status='suspended'
      where user_id=rec.account_user_id and institution_id=p_institution_id
        and role='institutional_student' and status='active';
  elsif p_action='revoke' then
    if rec.access_status not in ('active','suspended') then raise exception 'This student access is already revoked'; end if;
    next_status:='revoked';
    update public.role_assignments set status='revoked'
      where user_id=rec.account_user_id and institution_id=p_institution_id
        and role='institutional_student' and status in ('active','suspended');
  else
    if rec.access_status not in ('suspended','revoked') then raise exception 'Only suspended or revoked student access can be reinstated'; end if;
    next_status:='active';
    update public.role_assignments set status='active'
      where user_id=rec.account_user_id and institution_id=p_institution_id
        and role='institutional_student' and status in ('suspended','revoked');
  end if;

  select exists (
    select 1 from public.role_assignments r
    where r.user_id=rec.account_user_id and r.institution_id=p_institution_id
      and r.status='active' and r.role<>'institutional_student'
  ) into has_other_institution_role;

  if p_action='suspend' and not has_other_institution_role then
    update public.institution_memberships set status='suspended'
      where user_id=rec.account_user_id and institution_id=p_institution_id and status='active';
  elsif p_action='revoke' and not has_other_institution_role then
    update public.institution_memberships set status='ended'
      where user_id=rec.account_user_id and institution_id=p_institution_id and status in ('active','suspended');
  elsif p_action='reinstate' then
    update public.institution_memberships set status='active'
      where user_id=rec.account_user_id and institution_id=p_institution_id and status in ('suspended','ended');
  end if;

  update public.institutional_records set access_status=next_status,updated_by=p_actor_id,updated_at=now()
  where id=p_record_id;

  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(p_actor_id,p_institution_id,'institution.student.'||p_action,'institutional_record',p_record_id::text,
    jsonb_build_object('previous_status',rec.access_status,'new_status',next_status,'reason',trim(p_reason),
      'student_user_id',rec.account_user_id,'academic_records_preserved',true));
  return next_status;
end;
$function$;
revoke all on function public.manage_institutional_student_status(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.manage_institutional_student_status(uuid,uuid,text,text,uuid) to service_role;