-- Run only after applying local migrations in an isolated database.
begin;
do $$
begin
  if not exists (
    select 1 from information_schema.columns where table_schema = 'public'
      and table_name = 'assignments' and column_name = 'unit_offering_id'
  ) then raise exception 'Assignment unit offering link is missing'; end if;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='assignments'
      and t.tgname='validate_assignment_unit_offering' and not t.tgisinternal
  ) then raise exception 'Assignment offering integrity trigger is missing'; end if;
  if not exists (
    select 1 from pg_policy p join pg_class c on c.oid=p.polrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='assignments'
      and p.polname='assignments_student_read' and p.polcmd='r'
  ) then raise exception 'Student assignment access policy is missing'; end if;
  if not exists (
    select 1 from pg_policy p join pg_class c on c.oid=p.polrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='assignment_submissions'
      and p.polname='submissions_student_insert' and p.polcmd='a'
  ) then raise exception 'Student assignment submission policy is missing'; end if;
end $$;
rollback;
