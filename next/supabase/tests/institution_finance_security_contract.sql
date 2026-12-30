-- Run only in a disposable non-production database after local migrations.
begin;
do $$
declare t text; enabled boolean;
begin
  foreach t in array array['institution_finance_permissions','institution_finance_periods','institution_finance_accounts','institution_finance_journals','institution_finance_journal_lines','institution_finance_audit'] loop
    select c.relrowsecurity into enabled from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=t;
    if coalesce(enabled,false) is not true then raise exception 'RLS missing on public.%',t; end if;
  end loop;
  if has_table_privilege('authenticated','public.institution_finance_journals','insert') or has_table_privilege('authenticated','public.institution_finance_journals','update') or has_table_privilege('authenticated','public.institution_finance_journals','delete') then
    raise exception 'Authenticated client can mutate finance journals outside RPCs';
  end if;
  if has_table_privilege('authenticated','public.institution_finance_journal_lines','insert') or has_table_privilege('authenticated','public.institution_finance_journal_lines','update') or has_table_privilege('authenticated','public.institution_finance_journal_lines','delete') then
    raise exception 'Authenticated client can mutate finance journal lines outside RPCs';
  end if;
  if has_table_privilege('authenticated','public.institution_finance_audit','update') or has_table_privilege('authenticated','public.institution_finance_audit','delete') then
    raise exception 'Finance audit history is mutable';
  end if;
  if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='post_institution_finance_journal') then
    raise exception 'Transactional journal posting RPC missing';
  end if;
  if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='get_institution_finance_account_balances') then
    raise exception 'Institution account balance RPC missing';
  end if;
  if not exists(
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='has_institution_finance_permission'
      and pg_get_functiondef(p.oid) ilike '%institution_staff_access%'
      and pg_get_functiondef(p.oid) ilike '%principal%'
  ) then
    raise exception 'Principal read-only finance permission path missing';
  end if;
  if not exists(
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='grant_institution_finance_access'
      and pg_get_functiondef(p.oid) ilike '%finance_officer%'
      and pg_get_functiondef(p.oid) ilike '%institution_staff_access%'
  ) then
    raise exception 'Finance access is not restricted to an active Accountant appointment';
  end if;
  if not exists(
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='manage_institution_staff_appointment'
      and pg_get_functiondef(p.oid) ilike '%export%'
      and pg_get_functiondef(p.oid) ilike '%manage_access%'
  ) then
    raise exception 'Accountant appointment does not receive complete operational finance permissions';
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.institution_finance_journal_lines'::regclass and contype='f') then
    raise exception 'Institution-scoped ledger foreign keys missing';
  end if;
  if exists(select 1 from pg_policies where schemaname='public' and tablename in ('institution_finance_journals','institution_finance_journal_lines') and (qual ilike '%is_global_admin%' or with_check ilike '%is_global_admin%')) then
    raise exception 'Global admin has an implicit finance-data RLS bypass';
  end if;
end $$;
rollback;
