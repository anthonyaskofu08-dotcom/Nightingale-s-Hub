do $$
begin
  if to_regclass('public.student_admission_numbers') is null then
    raise exception 'Independent student admission number storage is missing';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname='public'
      and tablename='student_admission_numbers'
      and indexdef ilike '%unique%'
      and indexdef ilike '%admission_number%'
  ) then
    raise exception 'Student admission numbers must be unique';
  end if;

  if has_table_privilege('authenticated','public.student_admission_numbers','INSERT')
     or has_table_privilege('authenticated','public.student_admission_numbers','UPDATE')
     or has_table_privilege('authenticated','public.student_admission_numbers','DELETE') then
    raise exception 'Students must not be able to write their own admission number';
  end if;

  if not has_function_privilege('authenticated','public.get_my_student_profile()','EXECUTE') then
    raise exception 'Authenticated students must be able to read their own profile summary';
  end if;

  if has_function_privilege('anon','public.get_my_student_profile()','EXECUTE') then
    raise exception 'Anonymous users must not be able to read student profile summaries';
  end if;

  if to_regclass('public.student_platform_subscriptions') is null
     or to_regclass('public.student_platform_subscription_payments') is null then
    raise exception 'Nightingale platform subscription records are missing';
  end if;

  if has_table_privilege('authenticated','public.student_platform_subscriptions','INSERT')
     or has_table_privilege('authenticated','public.student_platform_subscriptions','UPDATE')
     or has_table_privilege('authenticated','public.student_platform_subscriptions','DELETE')
     or has_table_privilege('authenticated','public.student_platform_subscription_payments','INSERT')
     or has_table_privilege('authenticated','public.student_platform_subscription_payments','UPDATE')
     or has_table_privilege('authenticated','public.student_platform_subscription_payments','DELETE') then
    raise exception 'Students must not be able to create or alter verified subscription records';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname='student_platform_subscription_notifications'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgname='student_platform_subscription_payment_notifications'
      and not tgisinternal
  ) then
    raise exception 'Subscription and verified payment changes must notify the student';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname='assign_independent_student_admission_number'
      and not tgisinternal
  ) then
    raise exception 'Independent registration must assign an admission number automatically';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname='student_academic_record_notifications'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgname='student_institutional_record_notifications'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgname='student_unit_enrolment_notifications'
      and not tgisinternal
  ) then
    raise exception 'Academic and student record updates must notify affected students';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname='published_assignment_update_notifications'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgname='published_assessment_update_notifications'
      and not tgisinternal
  ) then
    raise exception 'Published assignment and assessment revisions must notify affected students';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname='class_session_notifications'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgname='student_fee_invoice_notifications'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgname='student_fee_payment_notifications'
      and not tgisinternal
  ) then
    raise exception 'Class and school fee changes must notify affected students';
  end if;
end;
$$;
