-- Student-facing Nightingale platform subscriptions are separate from
-- institution-issued school fees and finance ledgers.

create table if not exists public.platform_subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) between 2 and 40),
  name text not null check (length(trim(name)) between 2 and 120),
  description text not null default '' check (length(description) <= 2000),
  billing_period text not null check (billing_period in ('monthly','term','annual','one_time')),
  amount numeric(14,2) not null check (amount >= 0),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  active boolean not null default true,
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.platform_subscription_plans enable row level security;
revoke all on public.platform_subscription_plans from public,anon,authenticated;
grant select on public.platform_subscription_plans to authenticated;
create policy platform_subscription_plans_read on public.platform_subscription_plans
  for select to authenticated using (active or public.is_global_admin());

create table if not exists public.student_platform_subscriptions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid references public.platform_subscription_plans(id),
  plan_name text not null check (length(trim(plan_name)) between 2 and 120),
  billing_period text not null check (billing_period in ('monthly','term','annual','one_time')),
  amount_due numeric(14,2) not null check (amount_due >= 0),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'pending' check (status in ('pending','active','deactivated')),
  starts_at timestamptz,
  ends_at timestamptz,
  subscription_reference text,
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,student_id),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index if not exists student_platform_subscriptions_owner_idx
  on public.student_platform_subscriptions(student_id,created_at desc);
alter table public.student_platform_subscriptions enable row level security;
revoke all on public.student_platform_subscriptions from public,anon,authenticated;
grant select on public.student_platform_subscriptions to authenticated;
create policy student_platform_subscriptions_owner_read
  on public.student_platform_subscriptions for select to authenticated
  using (student_id=auth.uid() or public.is_global_admin());

create table if not exists public.student_platform_subscription_payments (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null,
  student_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  payment_method text not null check (length(trim(payment_method)) between 2 and 40),
  payment_reference text not null check (length(trim(payment_reference)) between 2 and 120),
  status text not null default 'pending' check (status in ('pending','verified','rejected','reversed')),
  receipt_number text,
  paid_at timestamptz,
  recorded_by uuid references auth.users(id),
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key(subscription_id,student_id)
    references public.student_platform_subscriptions(id,student_id) on delete cascade,
  unique(student_id,payment_reference),
  unique(receipt_number)
);
create index if not exists student_platform_subscription_payments_owner_idx
  on public.student_platform_subscription_payments(student_id,paid_at desc);
alter table public.student_platform_subscription_payments enable row level security;
revoke all on public.student_platform_subscription_payments from public,anon,authenticated;
grant select on public.student_platform_subscription_payments to authenticated;
create policy student_platform_subscription_payments_owner_read
  on public.student_platform_subscription_payments for select to authenticated
  using (student_id=auth.uid() or public.is_global_admin());

create or replace function public.touch_platform_subscription_updated_at()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.touch_platform_subscription_updated_at() from public,anon,authenticated;
drop trigger if exists touch_platform_subscription_plan_updated_at on public.platform_subscription_plans;
create trigger touch_platform_subscription_plan_updated_at
  before update on public.platform_subscription_plans
  for each row execute function public.touch_platform_subscription_updated_at();
drop trigger if exists touch_student_platform_subscription_updated_at on public.student_platform_subscriptions;
create trigger touch_student_platform_subscription_updated_at
  before update on public.student_platform_subscriptions
  for each row execute function public.touch_platform_subscription_updated_at();

alter table public.user_notifications
  drop constraint if exists user_notifications_event_type_check;
alter table public.user_notifications
  add constraint user_notifications_event_type_check
  check (event_type in (
    'assignment_published','assignment_updated','assignment_submitted','assignment_feedback',
    'assessment_published','assessment_updated','assessment_submitted','assessment_results',
    'class_scheduled','class_cancelled','class_updated','institution_announcement',
    'academic_record_updated','student_record_updated','unit_enrolment_changed',
    'fee_invoice_issued','fee_payment_verified',
    'subscription_status_changed','subscription_payment_verified'
  ));

create or replace function public.notify_student_platform_subscription_change()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='INSERT' or old.status is distinct from new.status then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    values (
      new.student_id,
      'platform-subscription:'||new.id||':'||new.status||':'||to_char(coalesce(new.updated_at,now()),'YYYYMMDDHH24MISSUS'),
      'subscription_status_changed',
      'Nightingale subscription updated',
      'Your Nightingale subscription is now '||replace(new.status,'_',' ')||'. Review your subscription details and payment history.',
      'subscription',
      new.id
    )
    on conflict(event_key) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.notify_student_platform_subscription_change() from public,anon,authenticated;
drop trigger if exists student_platform_subscription_notifications on public.student_platform_subscriptions;
create trigger student_platform_subscription_notifications
  after insert or update of status on public.student_platform_subscriptions
  for each row execute function public.notify_student_platform_subscription_change();

create or replace function public.notify_student_platform_subscription_payment()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if new.status='verified' and (tg_op='INSERT' or old.status is distinct from 'verified') then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    values (
      new.student_id,
      'platform-subscription-payment:'||new.id||':verified',
      'subscription_payment_verified',
      'Nightingale subscription payment confirmed',
      'Your subscription payment has been verified and added to your payment history.',
      'subscription',
      new.subscription_id
    )
    on conflict(event_key) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.notify_student_platform_subscription_payment() from public,anon,authenticated;
drop trigger if exists student_platform_subscription_payment_notifications on public.student_platform_subscription_payments;
create trigger student_platform_subscription_payment_notifications
  after insert or update of status on public.student_platform_subscription_payments
  for each row execute function public.notify_student_platform_subscription_payment();
