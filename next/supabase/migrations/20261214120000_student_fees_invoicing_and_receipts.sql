-- Student fees, invoices, receipts and ledger-linked payments.
alter table public.institution_finance_journals
  add column if not exists source_type text,
  add column if not exists source_id uuid;
create unique index if not exists finance_journal_source_once
  on public.institution_finance_journals(institution_id,source_type,source_id)
  where source_type is not null and source_id is not null;

create table if not exists public.institution_finance_settings (
  institution_id uuid primary key references public.institutions(id),
  receivables_account_id uuid not null,
  tuition_income_account_id uuid not null,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  foreign key(receivables_account_id,institution_id) references public.institution_finance_accounts(id,institution_id),
  foreign key(tuition_income_account_id,institution_id) references public.institution_finance_accounts(id,institution_id)
);
alter table public.institution_finance_settings enable row level security;
revoke all on public.institution_finance_settings from public,anon,authenticated;
grant select on public.institution_finance_settings to authenticated;
create policy finance_settings_read on public.institution_finance_settings for select to authenticated
  using(public.has_institution_finance_permission(institution_id,'view'));

create table if not exists public.institution_fee_structures (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  period_id uuid not null,
  programme_id uuid references public.programmes(id),
  learning_level_id uuid references public.learning_levels(id),
  code text not null check(length(trim(code)) between 2 and 40),
  name text not null check(length(trim(name)) between 2 and 160),
  amount numeric(14,2) not null check(amount>0),
  active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key(period_id,institution_id) references public.institution_finance_periods(id,institution_id),
  unique(institution_id,period_id,code),
  unique(id,institution_id)
);
create index if not exists fee_structures_lookup_idx
  on public.institution_fee_structures(institution_id,period_id,active,programme_id,learning_level_id);
alter table public.institution_fee_structures enable row level security;
revoke all on public.institution_fee_structures from public,anon,authenticated;
grant select on public.institution_fee_structures to authenticated;
create policy fee_structures_read on public.institution_fee_structures for select to authenticated
  using(public.has_institution_finance_permission(institution_id,'view'));

create table if not exists public.institution_fee_invoices (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  student_id uuid not null references auth.users(id),
  period_id uuid not null,
  invoice_number text not null check(length(trim(invoice_number)) between 2 and 80),
  description text not null check(length(trim(description)) between 2 and 500),
  issue_date date not null default current_date,
  due_date date not null,
  subtotal numeric(14,2) not null check(subtotal>0),
  amount_paid numeric(14,2) not null default 0 check(amount_paid>=0 and amount_paid<=subtotal),
  status text not null default 'draft' check(status in ('draft','awaiting_posting','issued','partially_paid','paid','void')),
  journal_id uuid,
  created_by uuid not null references auth.users(id),
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(period_id,institution_id) references public.institution_finance_periods(id,institution_id),
  foreign key(journal_id,institution_id) references public.institution_finance_journals(id,institution_id),
  unique(institution_id,invoice_number),
  unique(id,institution_id)
);
create index if not exists fee_invoices_student_idx
  on public.institution_fee_invoices(institution_id,student_id,issue_date desc);
create index if not exists fee_invoices_status_idx
  on public.institution_fee_invoices(institution_id,status,due_date);
create table if not exists public.institution_fee_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  invoice_id uuid not null,
  description text not null check(length(trim(description)) between 2 and 240),
  quantity numeric(10,2) not null default 1 check(quantity>0),
  unit_amount numeric(14,2) not null check(unit_amount>0),
  line_total numeric(14,2) generated always as (round(quantity*unit_amount,2)) stored,
  foreign key(invoice_id,institution_id) references public.institution_fee_invoices(id,institution_id) on delete cascade
);
create index if not exists fee_invoice_lines_invoice_idx on public.institution_fee_invoice_lines(invoice_id);
alter table public.institution_fee_invoices enable row level security;
alter table public.institution_fee_invoice_lines enable row level security;
revoke all on public.institution_fee_invoices,public.institution_fee_invoice_lines from public,anon,authenticated;
grant select on public.institution_fee_invoices,public.institution_fee_invoice_lines to authenticated;
create policy fee_invoices_read on public.institution_fee_invoices for select to authenticated
  using(public.has_institution_finance_permission(institution_id,'view') or student_id=auth.uid());
create policy fee_invoice_lines_read on public.institution_fee_invoice_lines for select to authenticated
  using(exists(select 1 from public.institution_fee_invoices i where i.id=invoice_id
    and (public.has_institution_finance_permission(i.institution_id,'view') or i.student_id=auth.uid())));

create table if not exists public.institution_fee_payments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  student_id uuid not null references auth.users(id),
  payment_reference text not null check(length(trim(payment_reference)) between 2 and 120),
  payment_method text not null check(payment_method in ('mpesa','bank_transfer','cash','card','cheque','other')),
  amount numeric(14,2) not null check(amount>0),
  paid_at timestamptz not null default now(),
  cash_account_id uuid not null,
  status text not null default 'awaiting_posting' check(status in ('awaiting_posting','verified','rejected','reversed')),
  receipt_number text not null,
  journal_id uuid,
  notes text not null default '' check(length(notes)<=1000),
  recorded_by uuid not null references auth.users(id),
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  foreign key(cash_account_id,institution_id) references public.institution_finance_accounts(id,institution_id),
  foreign key(journal_id,institution_id) references public.institution_finance_journals(id,institution_id),
  unique(institution_id,payment_reference),
  unique(institution_id,idempotency_key),
  unique(institution_id,receipt_number),
  unique(id,institution_id)
);
create index if not exists fee_payments_student_idx
  on public.institution_fee_payments(institution_id,student_id,paid_at desc);
create table if not exists public.institution_fee_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  payment_id uuid not null,
  invoice_id uuid not null,
  amount numeric(14,2) not null check(amount>0),
  foreign key(payment_id,institution_id) references public.institution_fee_payments(id,institution_id) on delete cascade,
  foreign key(invoice_id,institution_id) references public.institution_fee_invoices(id,institution_id),
  unique(payment_id,invoice_id)
);
create index if not exists fee_payment_allocations_invoice_idx
  on public.institution_fee_payment_allocations(invoice_id);
alter table public.institution_fee_payments enable row level security;
alter table public.institution_fee_payment_allocations enable row level security;
revoke all on public.institution_fee_payments,public.institution_fee_payment_allocations from public,anon,authenticated;
grant select on public.institution_fee_payments,public.institution_fee_payment_allocations to authenticated;
create policy fee_payments_read on public.institution_fee_payments for select to authenticated
  using(public.has_institution_finance_permission(institution_id,'view') or student_id=auth.uid());
create policy fee_allocations_read on public.institution_fee_payment_allocations for select to authenticated
  using(exists(select 1 from public.institution_fee_payments p where p.id=payment_id
    and (public.has_institution_finance_permission(p.institution_id,'view') or p.student_id=auth.uid())));

create or replace function public.configure_institution_fee_accounts(
  p_institution_id uuid,p_receivables_account_id uuid,p_tuition_income_account_id uuid
) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if not public.has_institution_finance_permission(p_institution_id,'manage_access') then
    raise exception 'Finance account configuration permission required';
  end if;
  if not exists(select 1 from public.institution_finance_accounts where id=p_receivables_account_id and institution_id=p_institution_id and account_type='asset' and active) then
    raise exception 'Choose an active accounts-receivable asset account';
  end if;
  if not exists(select 1 from public.institution_finance_accounts where id=p_tuition_income_account_id and institution_id=p_institution_id and account_type='income' and active) then
    raise exception 'Choose an active tuition income account';
  end if;
  insert into public.institution_finance_settings(institution_id,receivables_account_id,tuition_income_account_id,updated_by)
    values(p_institution_id,p_receivables_account_id,p_tuition_income_account_id,auth.uid())
    on conflict(institution_id) do update set receivables_account_id=excluded.receivables_account_id,
      tuition_income_account_id=excluded.tuition_income_account_id,updated_by=auth.uid(),updated_at=now();
  insert into public.institution_finance_audit(institution_id,actor_id,entity_type,entity_id,action,after_record)
    values(p_institution_id,auth.uid(),'institution_finance_settings',p_institution_id,'accounts_configured',
      jsonb_build_object('receivables_account_id',p_receivables_account_id,'tuition_income_account_id',p_tuition_income_account_id));
end;
$$;
revoke all on function public.configure_institution_fee_accounts(uuid,uuid,uuid) from public,anon;
grant execute on function public.configure_institution_fee_accounts(uuid,uuid,uuid) to authenticated;

create or replace function public.create_institution_fee_structure(
  p_institution_id uuid,p_period_id uuid,p_code text,p_name text,p_amount numeric,
  p_programme_id uuid default null,p_learning_level_id uuid default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare result_id uuid;
begin
  if not public.has_institution_finance_permission(p_institution_id,'record') then raise exception 'Finance record permission required'; end if;
  if p_amount<=0 or p_amount<>round(p_amount,2) then raise exception 'Enter a valid fee amount'; end if;
  if not exists(select 1 from public.institution_finance_periods where id=p_period_id and institution_id=p_institution_id and status='open') then raise exception 'Open financial period required'; end if;
  insert into public.institution_fee_structures(institution_id,period_id,code,name,amount,programme_id,learning_level_id,created_by)
    values(p_institution_id,p_period_id,left(trim(p_code),40),left(trim(p_name),160),p_amount,p_programme_id,p_learning_level_id,auth.uid())
    returning id into result_id;
  return result_id;
end;
$$;
revoke all on function public.create_institution_fee_structure(uuid,uuid,text,text,numeric,uuid,uuid) from public,anon;
grant execute on function public.create_institution_fee_structure(uuid,uuid,text,text,numeric,uuid,uuid) to authenticated;

create or replace function public.create_institution_fee_invoice(
  p_institution_id uuid,p_student_id uuid,p_period_id uuid,p_invoice_number text,
  p_description text,p_due_date date,p_lines jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare result_id uuid; total numeric(14,2); line_count integer;
begin
  if not public.has_institution_finance_permission(p_institution_id,'record') then raise exception 'Finance record permission required'; end if;
  if not exists(select 1 from public.institution_memberships m join public.role_assignments r
    on r.user_id=m.user_id and r.institution_id=m.institution_id and r.role='institutional_student' and r.status='active'
    where m.institution_id=p_institution_id and m.user_id=p_student_id and m.status='active') then
    raise exception 'Invoice recipient must be an active student at this institution';
  end if;
  if not exists(select 1 from public.institution_finance_periods where id=p_period_id and institution_id=p_institution_id and status='open') then raise exception 'Open financial period required'; end if;
  if jsonb_typeof(p_lines)<>'array' then raise exception 'Invoice lines must be an array'; end if;
  select count(*),coalesce(sum(round((x.value->>'quantity')::numeric*(x.value->>'unit_amount')::numeric,2)),0)
    into line_count,total from jsonb_array_elements(p_lines) x(value);
  if line_count<1 or line_count>40 or total<=0 or total<>round(total,2) then raise exception 'Invoice must contain 1–40 valid lines'; end if;
  if exists(select 1 from jsonb_array_elements(p_lines) x(value)
    where jsonb_typeof(x.value)<>'object' or coalesce(length(trim(x.value->>'description')),0)<2
      or coalesce((x.value->>'quantity')::numeric,0)<=0 or coalesce((x.value->>'unit_amount')::numeric,0)<=0
      or (x.value->>'quantity') is null or (x.value->>'unit_amount') is null) then raise exception 'Invalid invoice line'; end if;
  insert into public.institution_fee_invoices(institution_id,student_id,period_id,invoice_number,description,due_date,subtotal,created_by)
    values(p_institution_id,p_student_id,p_period_id,left(trim(p_invoice_number),80),left(trim(p_description),500),p_due_date,total,auth.uid())
    returning id into result_id;
  insert into public.institution_fee_invoice_lines(institution_id,invoice_id,description,quantity,unit_amount)
    select p_institution_id,result_id,left(trim(x.value->>'description'),240),(x.value->>'quantity')::numeric,(x.value->>'unit_amount')::numeric
    from jsonb_array_elements(p_lines) x(value);
  return result_id;
end;
$$;
revoke all on function public.create_institution_fee_invoice(uuid,uuid,uuid,text,text,date,jsonb) from public,anon;
grant execute on function public.create_institution_fee_invoice(uuid,uuid,uuid,text,text,date,jsonb) to authenticated;

create or replace function public.issue_institution_fee_invoice(p_invoice_id uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare i public.institution_fee_invoices%rowtype; cfg public.institution_finance_settings%rowtype;
  period_row public.institution_finance_periods%rowtype; v_journal_id uuid; line_count integer;
begin
  select * into i from public.institution_fee_invoices where id=p_invoice_id for update;
  if not found or not public.has_institution_finance_permission(i.institution_id,'record') or i.status<>'draft' then raise exception 'Draft invoice and finance record permission required'; end if;
  select * into cfg from public.institution_finance_settings where institution_id=i.institution_id;
  if not found then raise exception 'Configure receivables and tuition income accounts first'; end if;
  select * into period_row from public.institution_finance_periods where id=i.period_id and institution_id=i.institution_id and status='open';
  if not found then raise exception 'Invoice financial period is closed'; end if;
  select count(*) into line_count from public.institution_fee_invoice_lines where invoice_id=i.id;
  if line_count=0 then raise exception 'Invoice requires at least one line'; end if;
  insert into public.institution_finance_journals(institution_id,period_id,reference,description,debit_total,credit_total,created_by,idempotency_key,source_type,source_id)
    values(i.institution_id,i.period_id,'INV-'||i.invoice_number,'Invoice issued: '||i.description,i.subtotal,i.subtotal,auth.uid(),i.id,'fee_invoice',i.id)
    returning id into v_journal_id;
  insert into public.institution_finance_journal_lines(institution_id,journal_id,account_id,line_number,description,debit,credit)
    values(i.institution_id,v_journal_id,cfg.receivables_account_id,1,'Student accounts receivable',i.subtotal,0),
      (i.institution_id,v_journal_id,cfg.tuition_income_account_id,2,'Tuition and student fees',0,i.subtotal);
  update public.institution_fee_invoices set status='awaiting_posting',journal_id=v_journal_id,updated_at=now() where id=i.id;
  return v_journal_id;
end;
$$;
revoke all on function public.issue_institution_fee_invoice(uuid) from public,anon;
grant execute on function public.issue_institution_fee_invoice(uuid) to authenticated;

create or replace function public.create_institution_fee_payment(
  p_institution_id uuid,p_student_id uuid,p_payment_reference text,p_payment_method text,
  p_amount numeric,p_paid_at timestamptz,p_cash_account_id uuid,p_allocations jsonb,
  p_notes text,p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare result_id uuid; v_journal_id uuid; cfg public.institution_finance_settings%rowtype;
  period_row public.institution_finance_periods%rowtype; allocation_total numeric(14,2); allocation_count integer;
  receipt text; first_invoice public.institution_fee_invoices%rowtype;
begin
  if not public.has_institution_finance_permission(p_institution_id,'record') then raise exception 'Finance record permission required'; end if;
  if p_amount<=0 or p_amount<>round(p_amount,2) then raise exception 'Enter a valid payment amount'; end if;
  if p_payment_method not in ('mpesa','bank_transfer','cash','card','cheque','other') then raise exception 'Invalid payment method'; end if;
  if not exists(select 1 from public.institution_finance_accounts where id=p_cash_account_id and institution_id=p_institution_id and account_type='asset' and cash_equivalent and active) then raise exception 'Choose an active cash or bank account'; end if;
  if not exists(select 1 from public.institution_memberships m join public.role_assignments r
    on r.user_id=m.user_id and r.institution_id=m.institution_id and r.role='institutional_student' and r.status='active'
    where m.institution_id=p_institution_id and m.user_id=p_student_id and m.status='active') then raise exception 'Payment student must be an active institution member'; end if;
  select count(*),coalesce(sum((x.value->>'amount')::numeric),0)
    into allocation_count,allocation_total from jsonb_array_elements(p_allocations) x(value);
  if allocation_count<1 or allocation_count>30 or allocation_total<>p_amount then raise exception 'Allocate the full payment amount to one or more invoices'; end if;
  if exists(select 1 from jsonb_array_elements(p_allocations) x(value)
    where x.value->>'invoice_id' is null or coalesce((x.value->>'amount')::numeric,0)<=0 or (x.value->>'amount')::numeric<>round((x.value->>'amount')::numeric,2)) then raise exception 'Invalid payment allocation'; end if;
  perform i.id from public.institution_fee_invoices i
    join jsonb_array_elements(p_allocations) x(value) on i.id=(x.value->>'invoice_id')::uuid
    where i.institution_id=p_institution_id and i.student_id=p_student_id for update;
  if exists(select 1 from jsonb_array_elements(p_allocations) x(value)
    join public.institution_fee_invoices i on i.id=(x.value->>'invoice_id')::uuid
    where i.institution_id<>p_institution_id or i.student_id<>p_student_id or i.status not in ('issued','partially_paid')
      or (x.value->>'amount')::numeric > i.subtotal-i.amount_paid) then raise exception 'Payment allocation exceeds an eligible invoice balance'; end if;
  if (select count(*) from jsonb_array_elements(p_allocations) x(value) join public.institution_fee_invoices i on i.id=(x.value->>'invoice_id')::uuid) <> (select count(distinct (x.value->>'invoice_id')) from jsonb_array_elements(p_allocations) x(value)) then raise exception 'Allocate each invoice only once per payment'; end if;
  if (select count(distinct i.period_id) from public.institution_fee_invoices i
      join jsonb_array_elements(p_allocations) x(value) on i.id=(x.value->>'invoice_id')::uuid)<>1 then
    raise exception 'A single payment must be allocated within one financial period';
  end if;
  select i.* into first_invoice from public.institution_fee_invoices i
    join jsonb_array_elements(p_allocations) x(value) on i.id=(x.value->>'invoice_id')::uuid
    order by i.due_date limit 1;
  select * into period_row from public.institution_finance_periods where id=first_invoice.period_id and institution_id=p_institution_id and status='open';
  if not found then raise exception 'An open financial period is required to record this payment'; end if;
  select * into cfg from public.institution_finance_settings where institution_id=p_institution_id;
  if not found then raise exception 'Configure the accounts-receivable account first'; end if;
  receipt:='RCPT-'||to_char(coalesce(p_paid_at,now()) at time zone 'UTC','YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.institution_fee_payments(institution_id,student_id,payment_reference,payment_method,amount,paid_at,cash_account_id,receipt_number,notes,recorded_by,idempotency_key)
    values(p_institution_id,p_student_id,left(trim(p_payment_reference),120),p_payment_method,p_amount,coalesce(p_paid_at,now()),p_cash_account_id,receipt,left(coalesce(p_notes,''),1000),auth.uid(),p_idempotency_key)
    returning id into result_id;
  insert into public.institution_fee_payment_allocations(institution_id,payment_id,invoice_id,amount)
    select p_institution_id,result_id,(x.value->>'invoice_id')::uuid,(x.value->>'amount')::numeric from jsonb_array_elements(p_allocations) x(value);
  insert into public.institution_finance_journals(institution_id,period_id,reference,description,debit_total,credit_total,created_by,idempotency_key,source_type,source_id)
    values(p_institution_id,period_row.id,'PAY-'||receipt,'Student fee payment '||left(trim(p_payment_reference),120),p_amount,p_amount,auth.uid(),p_idempotency_key,'fee_payment',result_id)
    returning id into v_journal_id;
  insert into public.institution_finance_journal_lines(institution_id,journal_id,account_id,line_number,description,debit,credit)
    values(p_institution_id,v_journal_id,p_cash_account_id,1,'Cash or bank received',p_amount,0),
      (p_institution_id,v_journal_id,cfg.receivables_account_id,2,'Reduce student receivable',0,p_amount);
  update public.institution_fee_payments set journal_id=v_journal_id where id=result_id;
  return result_id;
end;
$$;
revoke all on function public.create_institution_fee_payment(uuid,uuid,text,text,numeric,timestamptz,uuid,jsonb,text,uuid) from public,anon;
grant execute on function public.create_institution_fee_payment(uuid,uuid,text,text,numeric,timestamptz,uuid,jsonb,text,uuid) to authenticated;

create or replace function public.apply_institution_fee_journal_posting()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare original public.institution_finance_journals%rowtype;
begin
  if new.status<>'posted' or old.status='posted' then return new; end if;
  if new.source_type='fee_invoice' then
    update public.institution_fee_invoices set status='issued',issued_at=now(),updated_at=now()
      where id=new.source_id and status='awaiting_posting';
  elsif new.source_type='fee_payment' then
    update public.institution_fee_payments set status='verified',verified_by=new.posted_by,verified_at=now()
      where id=new.source_id and status='awaiting_posting';
    update public.institution_fee_invoices i set
      amount_paid=coalesce((select sum(a.amount) from public.institution_fee_payment_allocations a
        join public.institution_fee_payments p on p.id=a.payment_id and p.status='verified'
        where a.invoice_id=i.id),0),
      status=case
        when coalesce((select sum(a.amount) from public.institution_fee_payment_allocations a
          join public.institution_fee_payments p on p.id=a.payment_id and p.status='verified'
          where a.invoice_id=i.id),0)>=i.subtotal then 'paid'
        when coalesce((select sum(a.amount) from public.institution_fee_payment_allocations a
          join public.institution_fee_payments p on p.id=a.payment_id and p.status='verified'
          where a.invoice_id=i.id),0)>0 then 'partially_paid'
        else 'issued' end,
      updated_at=now()
      where i.id in(select invoice_id from public.institution_fee_payment_allocations where payment_id=new.source_id);
  elsif new.reverses_journal_id is not null then
    select * into original from public.institution_finance_journals where id=new.reverses_journal_id;
    if original.source_type='fee_payment' then
      update public.institution_fee_payments set status='reversed' where id=original.source_id;
      update public.institution_fee_invoices i set
        amount_paid=coalesce((select sum(a.amount) from public.institution_fee_payment_allocations a
          join public.institution_fee_payments p on p.id=a.payment_id and p.status='verified'
          where a.invoice_id=i.id),0),
        status=case
          when coalesce((select sum(a.amount) from public.institution_fee_payment_allocations a
            join public.institution_fee_payments p on p.id=a.payment_id and p.status='verified'
            where a.invoice_id=i.id),0)>=i.subtotal then 'paid'
          when coalesce((select sum(a.amount) from public.institution_fee_payment_allocations a
            join public.institution_fee_payments p on p.id=a.payment_id and p.status='verified'
            where a.invoice_id=i.id),0)>0 then 'partially_paid'
          else 'issued' end,
        updated_at=now()
        where i.id in(select invoice_id from public.institution_fee_payment_allocations where payment_id=original.source_id);
    elsif original.source_type='fee_invoice' then
      if exists(select 1 from public.institution_fee_invoices where id=original.source_id and amount_paid>0) then
        raise exception 'An invoice with payments cannot be reversed';
      end if;
      update public.institution_fee_invoices set status='void',updated_at=now() where id=original.source_id;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.apply_institution_fee_journal_posting() from public,anon,authenticated;
drop trigger if exists apply_fee_journal_posting on public.institution_finance_journals;
create trigger apply_fee_journal_posting after insert or update of status on public.institution_finance_journals
for each row execute function public.apply_institution_fee_journal_posting();

create or replace function public.get_institution_fee_dashboard(p_institution_id uuid,p_period_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
  if not public.has_institution_finance_permission(p_institution_id,'view') then raise exception 'Institution finance view permission required'; end if;
  select jsonb_build_object(
    'invoiced',coalesce(sum(i.subtotal) filter(where i.status in ('issued','partially_paid','paid')),0),
    'collected',coalesce(sum(i.amount_paid),0),
    'outstanding',coalesce(sum(i.subtotal-i.amount_paid) filter(where i.status in ('issued','partially_paid')),0),
    'overdue',coalesce(sum(i.subtotal-i.amount_paid) filter(where i.status in ('issued','partially_paid') and i.due_date<current_date),0),
    'invoice_count',count(*) filter(where i.status<>'void')
  ) into result
  from public.institution_fee_invoices i
  where i.institution_id=p_institution_id and (p_period_id is null or i.period_id=p_period_id);
  return result;
end;
$$;
revoke all on function public.get_institution_fee_dashboard(uuid,uuid) from public,anon;
grant execute on function public.get_institution_fee_dashboard(uuid,uuid) to authenticated;


create or replace function public.list_institution_finance_students(p_institution_id uuid)
returns table(user_id uuid,display_name text)
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if not (public.has_institution_finance_permission(p_institution_id,'view')
      or public.has_institution_finance_permission(p_institution_id,'record')) then
    raise exception 'Institution finance student directory access required';
  end if;
  return query
    select r.user_id,coalesce(nullif(trim(p.display_name),''),r.user_id::text)
    from public.role_assignments r
    join public.institution_memberships m on m.user_id=r.user_id and m.institution_id=r.institution_id and m.status='active'
    left join public.profiles p on p.id=r.user_id
    where r.institution_id=p_institution_id and r.role='institutional_student' and r.status='active'
    order by coalesce(nullif(trim(p.display_name),''),r.user_id::text);
end;
$$;
revoke all on function public.list_institution_finance_students(uuid) from public,anon;
grant execute on function public.list_institution_finance_students(uuid) to authenticated;
