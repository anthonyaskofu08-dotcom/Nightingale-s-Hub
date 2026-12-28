-- Validate the verified Auth identity before changing an existing account password.
create or replace function public.validate_institutional_student_activation_from_otp(
  p_record_id uuid,
  p_user_id uuid,
  p_channel text
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  rec public.institutional_records%rowtype;
  auth_user auth.users%rowtype;
begin
  if current_setting('request.jwt.claim.role',true) <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if p_channel not in ('email','phone') then raise exception 'invalid activation proof'; end if;
  select * into rec from public.institutional_records where id=p_record_id;
  if not found or rec.account_type<>'student' or rec.verification_status<>'verified' or rec.account_user_id is not null then
    raise exception 'official student record is not authorised for activation';
  end if;
  if not exists(select 1 from public.institutions where id=rec.institution_id and status='published') then
    raise exception 'institution is unavailable';
  end if;
  select * into auth_user from auth.users where id=p_user_id;
  if not found then raise exception 'verified account is unavailable'; end if;
  if p_channel='email' then
    if auth_user.email_confirmed_at is null or lower(coalesce(auth_user.email,'')) <> lower(coalesce(rec.current_data->>'official_email','')) then
      raise exception 'verified email does not match the official student record';
    end if;
  else
    if auth_user.phone_confirmed_at is null or auth_user.phone <> public.normalize_institution_phone(rec.current_data->>'official_phone') then
      raise exception 'verified phone does not match the official student record';
    end if;
  end if;
  if exists (
    select 1 from public.role_assignments r
    where r.user_id=p_user_id and r.status='active'
      and r.role in ('global_admin','institution_admin','institution_finance','institutional_student')
  ) then raise exception 'This account already has an incompatible institutional role'; end if;
  if exists (
    select 1 from public.institutional_records other
    where other.account_user_id=p_user_id and other.id<>rec.id and other.account_type='student'
  ) then raise exception 'This account is already linked to another official student record'; end if;
  return true;
end;
$$;
revoke all on function public.validate_institutional_student_activation_from_otp(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.validate_institutional_student_activation_from_otp(uuid,uuid,text) to service_role;
