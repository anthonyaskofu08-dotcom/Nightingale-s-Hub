-- Nightingale's Hub: read-only live Supabase schema inventory
-- Project: qiclldqchadsmbjgudif
-- This file intentionally performs SELECT statements only.
-- It does not create, alter, delete, backfill, or mark migrations as applied.
--
-- Run in Supabase SQL Editor against the target project and save the complete
-- result sets with the deployment review. Never use table existence alone as
-- proof that a migration was applied: compare columns, constraints, indexes,
-- policies, functions, triggers, and storage configuration too.

-- 1. Inventory summary and migration-history availability.
select jsonb_build_object(
  'captured_at', now(),
  'database_name', current_database(),
  'server_version', current_setting('server_version'),
  'public_table_count', (
    select count(*) from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE'
  ),
  'public_policy_count', (
    select count(*) from pg_policies where schemaname = 'public'
  ),
  'public_function_count', (
    select count(*) from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  ),
  'public_trigger_count', (
    select count(*) from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal
  ),
  'supabase_migration_history_table_exists',
    to_regclass('supabase_migrations.schema_migrations') is not null
) as inventory_summary;

-- 2. Every public table, column, type, nullability, default, and generated/check metadata.
select
  c.table_name,
  c.ordinal_position,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable,
  c.column_default,
  c.is_identity,
  c.is_generated
from information_schema.columns c
join information_schema.tables t
  on t.table_schema = c.table_schema
 and t.table_name = c.table_name
where c.table_schema = 'public'
  and t.table_type = 'BASE TABLE'
order by c.table_name, c.ordinal_position;

-- 3. Primary keys, foreign keys, unique/check constraints and their definitions.
select
  ns.nspname as schema_name,
  tbl.relname as table_name,
  con.conname as constraint_name,
  case con.contype
    when 'p' then 'PRIMARY KEY'
    when 'f' then 'FOREIGN KEY'
    when 'u' then 'UNIQUE'
    when 'c' then 'CHECK'
    when 'x' then 'EXCLUSION'
    else con.contype::text
  end as constraint_type,
  pg_get_constraintdef(con.oid, true) as definition,
  con.convalidated as is_validated
from pg_constraint con
join pg_class tbl on tbl.oid = con.conrelid
join pg_namespace ns on ns.oid = tbl.relnamespace
where ns.nspname = 'public'
order by tbl.relname, con.conname;

-- 4. Index definitions, including partial/unique indexes.
select
  schemaname,
  tablename,
  indexname,
  indexdef
from pg_indexes
where schemaname = 'public'
order by tablename, indexname;

-- 5. RLS state and complete policy expressions.
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced,
  p.policyname,
  p.permissive,
  p.roles,
  p.cmd,
  p.qual as using_expression,
  p.with_check as check_expression
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policies p
  on p.schemaname = n.nspname
 and p.tablename = c.relname
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
order by c.relname, p.policyname;

-- 6. Public function signatures, security mode, volatility and grants.
select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_get_function_result(p.oid) as result_type,
  p.prosecdef as security_definer,
  p.provolatile as volatility,
  p.proconfig as function_settings,
  pg_get_userbyid(p.proowner) as owner,
  coalesce(array_to_string(p.proacl, ', '), '(default privileges)') as acl
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by p.proname, pg_get_function_identity_arguments(p.oid);

-- 7. User-defined triggers and their target functions.
select
  c.relname as table_name,
  t.tgname as trigger_name,
  pg_get_triggerdef(t.oid, true) as trigger_definition,
  p.proname as trigger_function,
  t.tgenabled as enabled_state
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_proc p on p.oid = t.tgfoid
where n.nspname = 'public'
  and not t.tgisinternal
order by c.relname, t.tgname;

-- 8. Storage buckets and configured limits/publicity.
select
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types,
  created_at,
  updated_at
from storage.buckets
order by name;

-- 9. Installed extensions and versions.
select
  e.extname as extension_name,
  e.extversion as version,
  n.nspname as schema_name
from pg_extension e
join pg_namespace n on n.oid = e.extnamespace
order by e.extname;

-- 10. Critical identity/delegation columns and role constraints.
select
  table_name,
  column_name,
  data_type,
  is_nullable,
  column_default
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'institutions' and column_name in ('id', 'name', 'school_code', 'status'))
    or (table_name = 'role_assignments' and column_name in ('user_id', 'role', 'institution_id', 'status'))
    or (table_name = 'institution_memberships' and column_name in ('institution_id', 'user_id', 'status'))
  )
order by table_name, ordinal_position;

select
  c.conname,
  pg_get_constraintdef(c.oid, true) as definition
from pg_constraint c
where c.conrelid in (
  to_regclass('public.role_assignments'),
  to_regclass('public.institutions')
)
and c.contype in ('c', 'u', 'p', 'f')
order by c.conrelid::regclass::text, c.conname;

-- 11. Migration history, if Supabase's history table exists.
-- The SELECT above reports whether the history table exists. Run this query
-- only when that value is true; it is kept separate to avoid assuming the
-- internal migration schema exists in every project.
-- select * from supabase_migrations.schema_migrations order by version;


-- 12. Complete stored definitions for every public function.
-- Use this result set to compare function bodies, not only signatures.
select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_get_functiondef(p.oid) as complete_definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by p.proname, pg_get_function_identity_arguments(p.oid);

-- 13. Table grants for exposed client roles and service_role.
select
  table_name,
  grantee,
  privilege_type,
  is_grantable
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, privilege_type;

-- 14. Storage object policies (bucket access is separate from table RLS).
select
  policyname,
  permissive,
  roles,
  cmd,
  qual as using_expression,
  with_check as check_expression
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
order by policyname;

-- 15. Per-table RLS and FORCE RLS state.
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
order by c.relname;
