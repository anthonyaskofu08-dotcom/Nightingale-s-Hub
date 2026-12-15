-- Read-only notification security contract; run only after local migrations in an isolated DB.
begin;
do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.user_notifications'::regclass) then
    raise exception 'Notification inbox requires RLS';
  end if;
  if has_table_privilege('authenticated','public.user_notifications','insert')
     or has_table_privilege('authenticated','public.user_notifications','update')
     or has_table_privilege('authenticated','public.user_notifications','delete') then
    raise exception 'Users must not forge, alter or delete notification events';
  end if;
  if not has_function_privilege('authenticated','public.mark_user_notification_read(uuid)','execute')
     or not (select prosecdef from pg_proc where oid='public.mark_user_notification_read(uuid)'::regprocedure) then
    raise exception 'Read state must be changed through the owner-checked RPC';
  end if;
  if position('student_unit_enrolments' in pg_get_functiondef('public.notify_assignment_publication()'::regprocedure))=0
     or position('institution_memberships' in pg_get_functiondef('public.notify_assignment_publication()'::regprocedure))=0
     or position('student_unit_enrolments' in pg_get_functiondef('public.notify_assessment_publication()'::regprocedure))=0
     or position('institution_memberships' in pg_get_functiondef('public.notify_assessment_publication()'::regprocedure))=0 then
    raise exception 'SIS-linked publication notifications must target enrolled active institutional students';
  end if;
end $$;
rollback;
