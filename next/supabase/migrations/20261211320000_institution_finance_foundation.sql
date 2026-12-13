-- Institution finance is separate from platform subscription billing.
-- No global-admin bypass is granted for private finance rows.
alter table public.role_assignments drop constraint if exists role_assignments_role_check;
alter table public.role_assignments add constraint role_assignments_role_check check (role in (
  'independent_student','institutional_student','tutor','lecturer','institution_admin','global_admin','institution_finance'
));
alter table public.role_assignments drop constraint if exists role_assignments_check;
alter table public.role_assignments add constraint role_assignments_check check (
  (role in ('independent_student','global_admin') and institution_id is null)
  or (role not in ('independent_student','global_admin') and institution_id is not null)
);

create table if not exists public.institution_finance_permissions (
  institution_id uuid not null references public.institutions(id),
  user_id uuid not null references auth.users(id),
  permission text not null check(permission in ('view','record','edit_draft','approve','post','reverse','reconcile','export','manage_access')),
  granted_by uuid not null references auth.users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key(institution_id,user_id,permission)
);
create index if not exists institution_finance_permissions_user_idx on public.institution_finance_permissions(user_id,institution_id) where revoked_at is null;
alter table public.institution_finance_permissions enable row level security;
revoke all on public.institution_finance_permissions from public,anon,authenticated;
grant select on public.institution_finance_permissions to authenticated;
create policy finance_permissions_self_or_admin_read on public.institution_finance_permissions for select to authenticated using(user_id=auth.uid() or public.is_active_institution_admin(institution_id));

create or replace function public.has_institution_finance_permission(target_institution uuid,target_permission text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select auth.uid() is not null and exists(
    select 1 from public.institution_memberships m join public.institution_finance_permissions p
      on p.institution_id=m.institution_id and p.user_id=m.user_id
    where m.user_id=auth.uid() and m.institution_id=target_institution and m.status='active'
      and p.permission=target_permission and p.revoked_at is null
      and exists(select 1 from public.role_assignments r where r.user_id=m.user_id and r.institution_id=m.institution_id and r.role='institution_finance' and r.status='active')
  );
$$;
revoke all on function public.has_institution_finance_permission(uuid,text) from public,anon;
grant execute on function public.has_institution_finance_permission(uuid,text) to authenticated;
drop policy if exists institutions_read_finance_member on public.institutions;
create policy institutions_read_finance_member on public.institutions for select to authenticated
  using(public.has_institution_finance_permission(id,'view'));

create or replace function public.grant_institution_finance_access(p_institution_id uuid,p_user_id uuid,p_permissions text[])
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare permission_name text;
begin
  if auth.uid() is null or not public.is_active_institution_admin(p_institution_id) then raise exception 'Institution administrator access required'; end if;
  if p_user_id=auth.uid() then raise exception 'Administrators cannot grant finance access to themselves'; end if;
  if not exists(select 1 from public.institution_memberships m where m.institution_id=p_institution_id and m.user_id=p_user_id and m.status='active') then raise exception 'Finance user must be an active institution member'; end if;
  if not exists(select 1 from public.role_assignments r where r.institution_id=p_institution_id and r.user_id=p_user_id and r.role in ('institution_admin','tutor','lecturer') and r.status='active') then raise exception 'Only authorised institutional staff can receive finance access'; end if;
  if coalesce(cardinality(p_permissions),0)=0 or cardinality(p_permissions)>9 then raise exception 'Choose valid finance permissions'; end if;
  if exists(select 1 from unnest(p_permissions) p where p not in ('view','record','edit_draft','approve','post','reverse','reconcile','export','manage_access')) then raise exception 'Invalid finance permission'; end if;
  insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
    values(p_user_id,'institution_finance',p_institution_id,'active',auth.uid())
    on conflict do update set status='active',granted_by=auth.uid();
  foreach permission_name in array p_permissions loop
    insert into public.institution_finance_permissions(institution_id,user_id,permission,granted_by,revoked_at)
      values(p_institution_id,p_user_id,permission_name,auth.uid(),null)
      on conflict(institution_id,user_id,permission) do update set granted_by=auth.uid(),granted_at=now(),revoked_at=null;
  end loop;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(auth.uid(),p_institution_id,'finance.access_granted','user',p_user_id::text,jsonb_build_object('permissions',to_jsonb(p_permissions)));
end;
$$;
revoke all on function public.grant_institution_finance_access(uuid,uuid,text[]) from public,anon;
grant execute on function public.grant_institution_finance_access(uuid,uuid,text[]) to authenticated;

create or replace function public.revoke_institution_finance_access(p_institution_id uuid,p_user_id uuid,p_permissions text[] default null)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if auth.uid() is null or not public.is_active_institution_admin(p_institution_id) then raise exception 'Institution administrator access required'; end if;
  update public.institution_finance_permissions set revoked_at=now()
    where institution_id=p_institution_id and user_id=p_user_id and revoked_at is null
      and (p_permissions is null or permission=any(p_permissions));
  if not exists(select 1 from public.institution_finance_permissions where institution_id=p_institution_id and user_id=p_user_id and revoked_at is null) then
    update public.role_assignments set status='revoked' where institution_id=p_institution_id and user_id=p_user_id and role='institution_finance' and status='active';
  end if;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(auth.uid(),p_institution_id,'finance.access_revoked','user',p_user_id::text,jsonb_build_object('permissions',p_permissions));
end;
$$;
revoke all on function public.revoke_institution_finance_access(uuid,uuid,text[]) from public,anon;
grant execute on function public.revoke_institution_finance_access(uuid,uuid,text[]) to authenticated;

create table if not exists public.institution_finance_periods (
  id uuid primary key default gen_random_uuid(), institution_id uuid not null references public.institutions(id),
  name text not null check(length(trim(name)) between 2 and 80), starts_on date not null, ends_on date not null,
  status text not null default 'open' check(status in ('open','closed')),
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
  check(ends_on>=starts_on), unique(institution_id,name), unique(id,institution_id)
);
create index if not exists finance_period_scope_idx on public.institution_finance_periods(institution_id,starts_on desc);

create table if not exists public.institution_finance_accounts (
  id uuid primary key default gen_random_uuid(), institution_id uuid not null references public.institutions(id),
  code text not null check(length(trim(code)) between 2 and 20), name text not null check(length(trim(name)) between 2 and 120),
  account_type text not null check(account_type in ('asset','liability','equity','income','expense')),
  cash_equivalent boolean not null default false,
  active boolean not null default true, created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
  unique(institution_id,code), unique(id,institution_id)
);
create index if not exists finance_accounts_type_idx on public.institution_finance_accounts(institution_id,account_type,active);

create table if not exists public.institution_finance_journals (
  id uuid primary key default gen_random_uuid(), institution_id uuid not null references public.institutions(id),
  period_id uuid not null, reference text not null check(length(trim(reference)) between 2 and 100),
  description text not null check(length(trim(description)) between 2 and 1000),
  status text not null default 'draft' check(status in ('draft','posted')),
  debit_total numeric(14,2) not null check(debit_total>=0), credit_total numeric(14,2) not null check(credit_total>=0),
  created_by uuid not null references auth.users(id), approved_by uuid references auth.users(id), posted_by uuid references auth.users(id),
  reverses_journal_id uuid, idempotency_key uuid not null,
  created_at timestamptz not null default now(), posted_at timestamptz,
  foreign key(period_id,institution_id) references public.institution_finance_periods(id,institution_id),
  foreign key(reverses_journal_id,institution_id) references public.institution_finance_journals(id,institution_id),
  unique(institution_id,idempotency_key), unique(reverses_journal_id), unique(id,institution_id),
  check((status='draft' and posted_by is null and posted_at is null) or (status='posted' and posted_by is not null and posted_at is not null)),
  check(status<>'posted' or debit_total=credit_total)
);
create index if not exists finance_journals_period_idx on public.institution_finance_journals(institution_id,period_id,posted_at desc) where status='posted';

create table if not exists public.institution_finance_journal_lines (
  id uuid primary key default gen_random_uuid(), institution_id uuid not null, journal_id uuid not null,
  account_id uuid not null, line_number smallint not null check(line_number>0), description text not null default '' check(length(description)<=500),
  debit numeric(14,2) not null default 0 check(debit>=0), credit numeric(14,2) not null default 0 check(credit>=0),
  check((debit>0 and credit=0) or (credit>0 and debit=0)),
  foreign key(journal_id,institution_id) references public.institution_finance_journals(id,institution_id),
  foreign key(account_id,institution_id) references public.institution_finance_accounts(id,institution_id),
  unique(journal_id,line_number)
);
create index if not exists finance_journal_lines_account_idx on public.institution_finance_journal_lines(institution_id,account_id,journal_id);

create table if not exists public.institution_finance_audit (
  id bigint generated always as identity primary key, institution_id uuid not null references public.institutions(id),
  actor_id uuid references auth.users(id), entity_type text not null, entity_id uuid not null,
  action text not null, before_record jsonb, after_record jsonb, created_at timestamptz not null default now()
);
create index if not exists finance_audit_scope_time_idx on public.institution_finance_audit(institution_id,created_at desc);
alter table public.institution_finance_audit enable row level security;
revoke all on public.institution_finance_audit from public,anon,authenticated;
grant select on public.institution_finance_audit to authenticated;
create policy finance_audit_read on public.institution_finance_audit for select to authenticated using(public.has_institution_finance_permission(institution_id,'view'));

create or replace function public.audit_institution_finance_change() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare current_record jsonb; previous_record jsonb; tenant uuid; entity uuid; entity_name text;
begin
  if tg_op='DELETE' then current_record:=to_jsonb(old); previous_record:=current_record;
  else current_record:=to_jsonb(new); if tg_op='UPDATE' then previous_record:=to_jsonb(old); end if; end if;
  tenant:=(current_record->>'institution_id')::uuid;
  entity_name:=tg_table_name;
  entity:=case when tg_table_name='institution_finance_journal_lines' then (current_record->>'journal_id')::uuid else (current_record->>'id')::uuid end;
  insert into public.institution_finance_audit(institution_id,actor_id,entity_type,entity_id,action,before_record,after_record)
    values(tenant,auth.uid(),entity_name,entity,lower(tg_op),previous_record,case when tg_op='DELETE' then null else current_record end);
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.audit_institution_finance_change() from public,anon,authenticated;
create trigger finance_account_audit after insert or update or delete on public.institution_finance_accounts for each row execute function public.audit_institution_finance_change();
create trigger finance_period_audit after insert or update or delete on public.institution_finance_periods for each row execute function public.audit_institution_finance_change();
create trigger finance_journal_audit after insert or update or delete on public.institution_finance_journals for each row execute function public.audit_institution_finance_change();
create trigger finance_journal_line_audit after insert or update or delete on public.institution_finance_journal_lines for each row execute function public.audit_institution_finance_change();

alter table public.institution_finance_periods enable row level security;
alter table public.institution_finance_accounts enable row level security;
alter table public.institution_finance_journals enable row level security;
alter table public.institution_finance_journal_lines enable row level security;
revoke all on public.institution_finance_periods,public.institution_finance_accounts,public.institution_finance_journals,public.institution_finance_journal_lines from public,anon,authenticated;
grant select on public.institution_finance_periods,public.institution_finance_accounts,public.institution_finance_journals,public.institution_finance_journal_lines to authenticated;
create policy finance_period_read on public.institution_finance_periods for select to authenticated using(public.has_institution_finance_permission(institution_id,'view'));
create policy finance_account_read on public.institution_finance_accounts for select to authenticated using(public.has_institution_finance_permission(institution_id,'view'));
create policy finance_journal_read on public.institution_finance_journals for select to authenticated using(public.has_institution_finance_permission(institution_id,'view'));
create policy finance_journal_line_read on public.institution_finance_journal_lines for select to authenticated using(public.has_institution_finance_permission(institution_id,'view'));

create or replace function public.create_institution_finance_period(p_institution_id uuid,p_name text,p_starts_on date,p_ends_on date)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare new_id uuid;
begin
  if not public.has_institution_finance_permission(p_institution_id,'record') then raise exception 'Finance record permission required'; end if;
  if p_ends_on<p_starts_on then raise exception 'Financial period end precedes its start'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_institution_id::text,0));
  if exists(select 1 from public.institution_finance_periods p where p.institution_id=p_institution_id and daterange(p.starts_on,p.ends_on,'[]') && daterange(p_starts_on,p_ends_on,'[]')) then raise exception 'Financial periods cannot overlap'; end if;
  insert into public.institution_finance_periods(institution_id,name,starts_on,ends_on,created_by) values(p_institution_id,left(trim(p_name),80),p_starts_on,p_ends_on,auth.uid()) returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.create_institution_finance_period(uuid,text,date,date) from public,anon;
grant execute on function public.create_institution_finance_period(uuid,text,date,date) to authenticated;

create or replace function public.close_institution_finance_period(p_period_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.institution_finance_periods%rowtype;
begin
  select * into p from public.institution_finance_periods where id=p_period_id for update;
  if not found or not public.has_institution_finance_permission(p.institution_id,'reconcile') then raise exception 'Finance reconciliation permission required'; end if;
  if exists(select 1 from public.institution_finance_journals j where j.period_id=p.id and j.status='draft') then raise exception 'Post or resolve every draft journal before closing this period'; end if;
  update public.institution_finance_periods set status='closed' where id=p.id and status='open';
end;
$$;
revoke all on function public.close_institution_finance_period(uuid) from public,anon;
grant execute on function public.close_institution_finance_period(uuid) to authenticated;

create or replace function public.create_institution_finance_account(p_institution_id uuid,p_code text,p_name text,p_type text,p_cash_equivalent boolean default false)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare new_id uuid;
begin
  if not public.has_institution_finance_permission(p_institution_id,'record') then raise exception 'Finance record permission required'; end if;
  if p_type not in ('asset','liability','equity','income','expense') then raise exception 'Invalid account type'; end if;
  if p_cash_equivalent and p_type<>'asset' then raise exception 'Only asset accounts can be cash equivalents'; end if;
  insert into public.institution_finance_accounts(institution_id,code,name,account_type,cash_equivalent,created_by) values(p_institution_id,left(trim(p_code),20),left(trim(p_name),120),p_type,p_cash_equivalent,auth.uid()) returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.create_institution_finance_account(uuid,text,text,text,boolean) from public,anon;
grant execute on function public.create_institution_finance_account(uuid,text,text,text,boolean) to authenticated;

create or replace function public.create_institution_finance_journal(p_institution_id uuid,p_period_id uuid,p_reference text,p_description text,p_lines jsonb,p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare new_id uuid; debit_sum numeric(14,2); credit_sum numeric(14,2); line_count integer;
begin
  if not public.has_institution_finance_permission(p_institution_id,'record') then raise exception 'Finance record permission required'; end if;
  if not exists(select 1 from public.institution_finance_periods where id=p_period_id and institution_id=p_institution_id and status='open') then raise exception 'Open financial period required'; end if;
  if jsonb_typeof(p_lines)<>'array' then raise exception 'Journal lines must be an array'; end if;
  select count(*),coalesce(sum((x.value->>'debit')::numeric),0),coalesce(sum((x.value->>'credit')::numeric),0)
    into line_count,debit_sum,credit_sum from jsonb_array_elements(p_lines) x(value);
  if line_count<2 or line_count>100 or debit_sum<=0 or debit_sum<>credit_sum then raise exception 'Journal must contain 2–100 balanced lines'; end if;
  if (select count(distinct x.value->>'account_id') from jsonb_array_elements(p_lines) x(value))<2 then raise exception 'Journal must affect at least two accounts'; end if;
  if exists(select 1 from jsonb_array_elements(p_lines) x(value) where jsonb_typeof(x.value)<>'object'
    or x.value->>'account_id' is null or x.value->>'debit' is null or x.value->>'credit' is null
    or ((x.value->>'debit')::numeric<0) or ((x.value->>'credit')::numeric<0)
    or ((x.value->>'debit')::numeric<>round((x.value->>'debit')::numeric,2))
    or ((x.value->>'credit')::numeric<>round((x.value->>'credit')::numeric,2))
    or (((x.value->>'debit')::numeric>0)=((x.value->>'credit')::numeric>0))) then raise exception 'Invalid debit/credit line'; end if;
  if exists(select 1 from jsonb_array_elements(p_lines) x(value) where not exists(select 1 from public.institution_finance_accounts a where a.id=(x.value->>'account_id')::uuid and a.institution_id=p_institution_id and a.active)) then raise exception 'Journal account is inactive or belongs to another institution'; end if;
  insert into public.institution_finance_journals(institution_id,period_id,reference,description,debit_total,credit_total,created_by,idempotency_key)
    values(p_institution_id,p_period_id,left(trim(p_reference),100),left(trim(p_description),1000),debit_sum,credit_sum,auth.uid(),p_idempotency_key) returning id into new_id;
  insert into public.institution_finance_journal_lines(institution_id,journal_id,account_id,line_number,description,debit,credit)
    select p_institution_id,new_id,(x.value->>'account_id')::uuid,x.ordinality::smallint,left(coalesce(x.value->>'description',''),500),coalesce((x.value->>'debit')::numeric,0),coalesce((x.value->>'credit')::numeric,0)
    from jsonb_array_elements(p_lines) with ordinality x(value,ordinality);
  return new_id;
end;
$$;
revoke all on function public.create_institution_finance_journal(uuid,uuid,text,text,jsonb,uuid) from public,anon;
grant execute on function public.create_institution_finance_journal(uuid,uuid,text,text,jsonb,uuid) to authenticated;

create or replace function public.approve_institution_finance_journal(p_journal_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare j public.institution_finance_journals%rowtype;
begin
  select * into j from public.institution_finance_journals where id=p_journal_id for update;
  if not found or not public.has_institution_finance_permission(j.institution_id,'approve') or j.created_by=auth.uid() or j.status<>'draft' then raise exception 'Independent finance approval required'; end if;
  update public.institution_finance_journals set approved_by=auth.uid() where id=j.id;
end;
$$;
revoke all on function public.approve_institution_finance_journal(uuid) from public,anon;
grant execute on function public.approve_institution_finance_journal(uuid) to authenticated;

create or replace function public.post_institution_finance_journal(p_journal_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare j public.institution_finance_journals%rowtype; d numeric(14,2); c numeric(14,2);
begin
  select * into j from public.institution_finance_journals where id=p_journal_id for update;
  if not found or not public.has_institution_finance_permission(j.institution_id,'post') or j.status<>'draft' or j.approved_by is null or j.approved_by=j.created_by then raise exception 'Approved draft and finance post permission required'; end if;
  if not exists(select 1 from public.institution_finance_periods where id=j.period_id and institution_id=j.institution_id and status='open') then raise exception 'Financial period is closed'; end if;
  select coalesce(sum(debit),0),coalesce(sum(credit),0) into d,c from public.institution_finance_journal_lines where journal_id=j.id;
  if d<=0 or d<>c or d<>j.debit_total or c<>j.credit_total then raise exception 'Journal is not balanced'; end if;
  update public.institution_finance_journals set status='posted',posted_by=auth.uid(),posted_at=now() where id=j.id;
end;
$$;
revoke all on function public.post_institution_finance_journal(uuid) from public,anon;
grant execute on function public.post_institution_finance_journal(uuid) to authenticated;

create or replace function public.reverse_institution_finance_journal(p_journal_id uuid,p_period_id uuid,p_reference text,p_reason text,p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare original public.institution_finance_journals%rowtype; reversal_id uuid;
begin
  select * into original from public.institution_finance_journals where id=p_journal_id for update;
  if not found or not public.has_institution_finance_permission(original.institution_id,'reverse') or original.status<>'posted' then raise exception 'Posted journal and finance reverse permission required'; end if;
  if not exists(select 1 from public.institution_finance_periods where id=p_period_id and institution_id=original.institution_id and status='open') then raise exception 'Open reversal period required'; end if;
  insert into public.institution_finance_journals(institution_id,period_id,reference,description,status,debit_total,credit_total,created_by,approved_by,posted_by,posted_at,reverses_journal_id,idempotency_key)
  values(original.institution_id,p_period_id,left(trim(p_reference),100),left(trim(p_reason),1000),'posted',original.credit_total,original.debit_total,auth.uid(),auth.uid(),auth.uid(),now(),original.id,p_idempotency_key) returning id into reversal_id;
  insert into public.institution_finance_journal_lines(institution_id,journal_id,account_id,line_number,description,debit,credit)
  select institution_id,reversal_id,account_id,line_number,'Reversal: '||description,credit,debit from public.institution_finance_journal_lines where journal_id=original.id;
  return reversal_id;
end;
$$;
revoke all on function public.reverse_institution_finance_journal(uuid,uuid,text,text,uuid) from public,anon;
grant execute on function public.reverse_institution_finance_journal(uuid,uuid,text,text,uuid) to authenticated;

create or replace function public.protect_posted_institution_finance_rows() returns trigger
language plpgsql set search_path=pg_catalog,public as $$
begin
  if tg_table_name='institution_finance_journals' then
    if old.status='posted' then raise exception 'Posted journal is immutable; post a reversal instead'; end if;
    if old.status='draft' and new.status='draft' and old.approved_by is null and new.approved_by is not null
       and (to_jsonb(old)-'approved_by')=(to_jsonb(new)-'approved_by') then return new; end if;
    if old.status='draft' and new.status='posted' and old.approved_by is not null
       and (to_jsonb(old)-array['status','posted_by','posted_at'])=(to_jsonb(new)-array['status','posted_by','posted_at']) then return new; end if;
    raise exception 'Finance journals are changed only through authorised workflow transitions';
  end if;
  if tg_table_name='institution_finance_journal_lines' and exists(select 1 from public.institution_finance_journals where id=old.journal_id and status='posted') then raise exception 'Posted journal lines are immutable'; end if;
  raise exception 'Finance records are changed only through authorised RPCs';
end;
$$;
revoke all on function public.protect_posted_institution_finance_rows() from public,anon,authenticated;
create trigger finance_journal_immutable before update or delete on public.institution_finance_journals for each row execute function public.protect_posted_institution_finance_rows();
create trigger finance_lines_immutable before update or delete on public.institution_finance_journal_lines for each row execute function public.protect_posted_institution_finance_rows();

create or replace function public.get_institution_finance_dashboard(p_institution_id uuid,p_period_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
  if not public.has_institution_finance_permission(p_institution_id,'view') then raise exception 'Institution finance view permission required'; end if;
  select jsonb_build_object(
    'income',coalesce(sum(case when a.account_type='income' then l.credit-l.debit else 0 end),0),
    'expenditure',coalesce(sum(case when a.account_type='expense' then l.debit-l.credit else 0 end),0),
    'cash_and_bank',coalesce(sum(case when a.account_type='asset' and a.cash_equivalent then l.debit-l.credit else 0 end),0),
    'posted_journals',count(distinct j.id)
  ) into result
  from public.institution_finance_journals j join public.institution_finance_journal_lines l on l.journal_id=j.id
  join public.institution_finance_accounts a on a.id=l.account_id and a.institution_id=j.institution_id
  where j.institution_id=p_institution_id and j.status='posted' and (p_period_id is null or j.period_id=p_period_id);
  return result;
end;
$$;
revoke all on function public.get_institution_finance_dashboard(uuid,uuid) from public,anon;
grant execute on function public.get_institution_finance_dashboard(uuid,uuid) to authenticated;
