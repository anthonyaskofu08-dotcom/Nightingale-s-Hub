-- Bank reconciliation, financial reports and fee audit coverage.
create table if not exists public.institution_finance_bank_statements (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  account_id uuid not null,
  period_id uuid not null,
  statement_date date not null,
  opening_balance numeric(14,2) not null,
  closing_balance numeric(14,2) not null,
  status text not null default 'draft' check(status in ('draft','reconciled')),
  created_by uuid not null references auth.users(id),
  reconciled_by uuid references auth.users(id),
  reconciled_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key(account_id,institution_id) references public.institution_finance_accounts(id,institution_id),
  foreign key(period_id,institution_id) references public.institution_finance_periods(id,institution_id),
  unique(institution_id,account_id,period_id,statement_date),
  unique(id,institution_id)
);
create table if not exists public.institution_finance_bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  statement_id uuid not null,
  transaction_date date not null,
  reference text not null default '' check(length(reference)<=120),
  description text not null check(length(trim(description)) between 2 and 500),
  amount numeric(14,2) not null check(amount<>0),
  matched_journal_line_id uuid,
  matched_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key(statement_id,institution_id) references public.institution_finance_bank_statements(id,institution_id) on delete cascade,
  foreign key(matched_journal_line_id) references public.institution_finance_journal_lines(id),
  unique(matched_journal_line_id)
);
create index if not exists finance_bank_statements_scope_idx
  on public.institution_finance_bank_statements(institution_id,statement_date desc);
create index if not exists finance_bank_statement_lines_scope_idx
  on public.institution_finance_bank_statement_lines(statement_id,transaction_date);
alter table public.institution_finance_bank_statements enable row level security;
alter table public.institution_finance_bank_statement_lines enable row level security;
revoke all on public.institution_finance_bank_statements,public.institution_finance_bank_statement_lines from public,anon,authenticated;
grant select on public.institution_finance_bank_statements,public.institution_finance_bank_statement_lines to authenticated;
create policy finance_bank_statements_read on public.institution_finance_bank_statements for select to authenticated
  using(public.has_institution_finance_permission(institution_id,'view'));
create policy finance_bank_statement_lines_read on public.institution_finance_bank_statement_lines for select to authenticated
  using(exists(select 1 from public.institution_finance_bank_statements s where s.id=statement_id
    and public.has_institution_finance_permission(s.institution_id,'view')));

create or replace function public.create_institution_bank_statement(
  p_institution_id uuid,p_account_id uuid,p_period_id uuid,p_statement_date date,
  p_opening_balance numeric,p_closing_balance numeric
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare result_id uuid;
begin
  if not public.has_institution_finance_permission(p_institution_id,'reconcile') then raise exception 'Finance reconciliation permission required'; end if;
  if p_opening_balance is null or p_closing_balance is null or p_opening_balance<>round(p_opening_balance,2) or p_closing_balance<>round(p_closing_balance,2) then raise exception 'Enter valid statement balances'; end if;
  if not exists(select 1 from public.institution_finance_accounts where id=p_account_id and institution_id=p_institution_id and account_type='asset' and cash_equivalent and active) then raise exception 'Choose an active cash or bank account'; end if;
  if not exists(select 1 from public.institution_finance_periods where id=p_period_id and institution_id=p_institution_id and p_statement_date between starts_on and ends_on) then raise exception 'Statement date must fall within the selected financial period'; end if;
  insert into public.institution_finance_bank_statements(institution_id,account_id,period_id,statement_date,opening_balance,closing_balance,created_by)
    values(p_institution_id,p_account_id,p_period_id,p_statement_date,p_opening_balance,p_closing_balance,auth.uid())
    returning id into result_id;
  return result_id;
end;
$$;
revoke all on function public.create_institution_bank_statement(uuid,uuid,uuid,date,numeric,numeric) from public,anon;
grant execute on function public.create_institution_bank_statement(uuid,uuid,uuid,date,numeric,numeric) to authenticated;

create or replace function public.add_institution_bank_statement_line(
  p_statement_id uuid,p_transaction_date date,p_reference text,p_description text,p_amount numeric
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.institution_finance_bank_statements%rowtype; result_id uuid;
begin
  select * into s from public.institution_finance_bank_statements where id=p_statement_id for update;
  if not found or s.status<>'draft' or not public.has_institution_finance_permission(s.institution_id,'reconcile') then raise exception 'Draft bank statement and reconciliation permission required'; end if;
  if p_amount is null or p_amount=0 or p_amount<>round(p_amount,2) then raise exception 'Statement line amount must be non-zero and to two decimal places'; end if;
  if p_transaction_date>s.statement_date then raise exception 'Statement line date cannot be after the statement date'; end if;
  if p_transaction_date < (select starts_on from public.institution_finance_periods where id=s.period_id and institution_id=s.institution_id) then raise exception 'Statement line date cannot be before the financial period'; end if;
  insert into public.institution_finance_bank_statement_lines(institution_id,statement_id,transaction_date,reference,description,amount,created_by)
    values(s.institution_id,s.id,p_transaction_date,left(coalesce(p_reference,''),120),left(trim(p_description),500),p_amount,auth.uid())
    returning id into result_id;
  return result_id;
end;
$$;
revoke all on function public.add_institution_bank_statement_line(uuid,date,text,text,numeric) from public,anon;
grant execute on function public.add_institution_bank_statement_line(uuid,date,text,text,numeric) to authenticated;

create or replace function public.match_institution_bank_statement_line(p_line_id uuid,p_journal_line_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare line_row public.institution_finance_bank_statement_lines%rowtype;
  statement_row public.institution_finance_bank_statements%rowtype;
  ledger_line public.institution_finance_journal_lines%rowtype;
begin
  select * into line_row from public.institution_finance_bank_statement_lines where id=p_line_id for update;
  if not found then raise exception 'Bank statement line not found'; end if;
  select * into statement_row from public.institution_finance_bank_statements where id=line_row.statement_id for update;
  if statement_row.status<>'draft' or not public.has_institution_finance_permission(statement_row.institution_id,'reconcile') then raise exception 'Draft statement and reconciliation permission required'; end if;
  select l.* into ledger_line from public.institution_finance_journal_lines l
    join public.institution_finance_journals j on j.id=l.journal_id
    where l.id=p_journal_line_id and l.institution_id=statement_row.institution_id
      and l.account_id=statement_row.account_id and j.status='posted' and j.period_id=statement_row.period_id;
  if not found then raise exception 'Choose a posted ledger line from this bank account and financial period'; end if;
  if round(ledger_line.debit-ledger_line.credit,2)<>line_row.amount then raise exception 'Statement amount does not match the selected ledger line'; end if;
  update public.institution_finance_bank_statement_lines
    set matched_journal_line_id=p_journal_line_id,matched_at=now()
    where id=p_line_id;
end;
$$;
revoke all on function public.match_institution_bank_statement_line(uuid,uuid) from public,anon;
grant execute on function public.match_institution_bank_statement_line(uuid,uuid) to authenticated;

create or replace function public.finalize_institution_bank_reconciliation(p_statement_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.institution_finance_bank_statements%rowtype;
  p public.institution_finance_periods%rowtype;
  statement_delta numeric(14,2); opening_ledger numeric(14,2); closing_ledger numeric(14,2);
  outstanding_ledger numeric(14,2); unmatched_count integer;
begin
  select * into s from public.institution_finance_bank_statements where id=p_statement_id for update;
  if not found or s.status<>'draft' or not public.has_institution_finance_permission(s.institution_id,'reconcile') then raise exception 'Draft statement and reconciliation permission required'; end if;
  select * into p from public.institution_finance_periods where id=s.period_id and institution_id=s.institution_id;
  select count(*) filter(where matched_journal_line_id is null),coalesce(sum(amount),0)
    into unmatched_count,statement_delta from public.institution_finance_bank_statement_lines where statement_id=s.id;
  if unmatched_count>0 then raise exception 'Match every bank statement line before completing reconciliation'; end if;
  if round(s.opening_balance+statement_delta,2)<>s.closing_balance then raise exception 'Statement opening balance plus statement transactions does not equal closing balance'; end if;
  select coalesce(sum(l.debit-l.credit),0) into opening_ledger
    from public.institution_finance_journal_lines l join public.institution_finance_journals j on j.id=l.journal_id
    where l.institution_id=s.institution_id and l.account_id=s.account_id and j.status='posted'
      and j.posted_at < p.starts_on::timestamptz;
  if round(opening_ledger,2)<>s.opening_balance then raise exception 'Statement opening balance does not match the ledger opening balance'; end if;
  select coalesce(sum(l.debit-l.credit),0) into closing_ledger
    from public.institution_finance_journal_lines l join public.institution_finance_journals j on j.id=l.journal_id
    where l.institution_id=s.institution_id and l.account_id=s.account_id and j.status='posted'
      and j.posted_at < (s.statement_date+1)::timestamptz;
  select coalesce(sum(l.debit-l.credit),0) into outstanding_ledger
    from public.institution_finance_journal_lines l join public.institution_finance_journals j on j.id=l.journal_id
    where l.institution_id=s.institution_id and l.account_id=s.account_id and j.status='posted'
      and j.period_id=s.period_id and j.posted_at < (s.statement_date+1)::timestamptz
      and not exists(select 1 from public.institution_finance_bank_statement_lines b where b.matched_journal_line_id=l.id);
  if round(closing_ledger,2)<>round(s.closing_balance+outstanding_ledger,2) then raise exception 'Ledger closing balance does not reconcile to the statement and outstanding ledger entries'; end if;
  update public.institution_finance_bank_statements set status='reconciled',reconciled_by=auth.uid(),reconciled_at=now() where id=s.id;
end;
$$;
revoke all on function public.finalize_institution_bank_reconciliation(uuid) from public,anon;
grant execute on function public.finalize_institution_bank_reconciliation(uuid) to authenticated;

create or replace function public.get_institution_finance_trial_balance(p_institution_id uuid,p_period_id uuid)
returns table(account_id uuid,code text,name text,account_type text,debit_total numeric,credit_total numeric,net_balance numeric)
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if not public.has_institution_finance_permission(p_institution_id,'view') then raise exception 'Institution finance view permission required'; end if;
  return query
    select a.id,a.code,a.name,a.account_type,
      coalesce(sum(case when j.id is not null then l.debit else 0 end),0)::numeric,
      coalesce(sum(case when j.id is not null then l.credit else 0 end),0)::numeric,
      coalesce(sum(case when j.id is not null then l.debit-l.credit else 0 end),0)::numeric
    from public.institution_finance_accounts a
    left join public.institution_finance_journal_lines l on l.account_id=a.id and l.institution_id=a.institution_id
    left join public.institution_finance_journals j on j.id=l.journal_id and j.status='posted' and j.period_id=p_period_id
    where a.institution_id=p_institution_id and a.active
    group by a.id,a.code,a.name,a.account_type
    order by a.code;
end;
$$;
revoke all on function public.get_institution_finance_trial_balance(uuid,uuid) from public,anon;
grant execute on function public.get_institution_finance_trial_balance(uuid,uuid) to authenticated;

create or replace function public.get_institution_fee_aging(p_institution_id uuid)
returns table(invoice_id uuid,invoice_number text,student_id uuid,student_name text,due_date date,balance numeric,days_overdue integer,aging_bucket text)
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if not public.has_institution_finance_permission(p_institution_id,'view') then raise exception 'Institution finance view permission required'; end if;
  return query select i.id,i.invoice_number,i.student_id,
    coalesce(nullif(trim(p.display_name),''),i.student_id::text),i.due_date,(i.subtotal-i.amount_paid)::numeric,
    greatest(0,current_date-i.due_date),
    case when current_date<=i.due_date then 'current'
      when current_date-i.due_date<=30 then '1-30 days'
      when current_date-i.due_date<=60 then '31-60 days'
      when current_date-i.due_date<=90 then '61-90 days'
      else 'over 90 days' end
  from public.institution_fee_invoices i left join public.profiles p on p.id=i.student_id
  where i.institution_id=p_institution_id and i.status in ('issued','partially_paid')
  order by i.due_date;
end;
$$;
revoke all on function public.get_institution_fee_aging(uuid) from public,anon;
grant execute on function public.get_institution_fee_aging(uuid) to authenticated;

drop trigger if exists fee_structure_audit on public.institution_fee_structures;
create trigger fee_structure_audit after insert or update or delete on public.institution_fee_structures for each row execute function public.audit_institution_finance_change();
drop trigger if exists fee_invoice_audit on public.institution_fee_invoices;
create trigger fee_invoice_audit after insert or update or delete on public.institution_fee_invoices for each row execute function public.audit_institution_finance_change();
drop trigger if exists fee_invoice_line_audit on public.institution_fee_invoice_lines;
create trigger fee_invoice_line_audit after insert or update or delete on public.institution_fee_invoice_lines for each row execute function public.audit_institution_finance_change();
drop trigger if exists fee_payment_audit on public.institution_fee_payments;
create trigger fee_payment_audit after insert or update or delete on public.institution_fee_payments for each row execute function public.audit_institution_finance_change();
drop trigger if exists fee_payment_allocation_audit on public.institution_fee_payment_allocations;
create trigger fee_payment_allocation_audit after insert or update or delete on public.institution_fee_payment_allocations for each row execute function public.audit_institution_finance_change();

drop trigger if exists bank_statement_audit on public.institution_finance_bank_statements;
create trigger bank_statement_audit after insert or update or delete on public.institution_finance_bank_statements for each row execute function public.audit_institution_finance_change();
drop trigger if exists bank_statement_line_audit on public.institution_finance_bank_statement_lines;
create trigger bank_statement_line_audit after insert or update or delete on public.institution_finance_bank_statement_lines for each row execute function public.audit_institution_finance_change();
