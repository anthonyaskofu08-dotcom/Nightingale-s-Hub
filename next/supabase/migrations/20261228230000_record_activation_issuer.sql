CREATE OR REPLACE FUNCTION public.activate_institutional_student_from_otp(p_record_id uuid, p_user_id uuid, p_channel text, p_token_hash text, p_display_name text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  rec public.institutional_records%rowtype;
  auth_user auth.users%rowtype;
begin
  if current_setting('request.jwt.claim.role',true) <> 'service_role' then raise exception 'forbidden'; end if;
  if p_channel not in ('email','phone') or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid activation proof'; end if;
  select * into rec from public.institutional_records where id=p_record_id for update;
  if not found or rec.account_type<>'student' or rec.verification_status<>'verified' then raise exception 'official student record is not authorised for activation'; end if;
  if rec.account_user_id is not null then raise exception 'official student record is already linked'; end if;
  if not exists(select 1 from public.institutions where id=rec.institution_id and status='published') then raise exception 'institution is unavailable'; end if;
  select * into auth_user from auth.users where id=p_user_id;
  if not found then raise exception 'verified account is unavailable'; end if;
  if p_channel='email' then
    if auth_user.email_confirmed_at is null or lower(coalesce(auth_user.email,'')) <> lower(coalesce(rec.current_data->>'official_email','')) then raise exception 'verified email does not match the official student record'; end if;
  else
    if auth_user.phone_confirmed_at is null or auth_user.phone <> public.normalize_institution_phone(rec.current_data->>'official_phone') then raise exception 'verified phone does not match the official student record'; end if;
  end if;
  if exists (select 1 from public.role_assignments r where r.user_id=p_user_id and r.status='active' and r.role in ('global_admin','institution_admin','institution_finance','institutional_student')) then raise exception 'This account already has an incompatible institutional role'; end if;
  if exists (select 1 from public.institutional_records other where other.account_user_id=p_user_id and other.id<>rec.id and other.account_type='student') then raise exception 'This account is already linked to another official student record'; end if;
  insert into public.institutional_account_tokens(institution_id,record_id,token_hash,expires_at,created_by)
  values(rec.institution_id,rec.id,p_token_hash,now()+interval '10 minutes',coalesce(rec.updated_by,rec.created_by));
  perform public.finalize_institutional_provision(p_token_hash,p_user_id,coalesce(nullif(trim(p_display_name),''),rec.current_data->>'full_name'));
  return true;
end;
$function$;
revoke all on function public.activate_institutional_student_from_otp(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.activate_institutional_student_from_otp(uuid,uuid,text,text,text) to service_role;