-- Keep payment verification and subscription activation in one database transaction.

begin;

alter table public.platform_subscription_plans
  add column if not exists duration_days integer
  check (duration_days is null or duration_days between 1 and 730);

alter table public.student_platform_subscriptions
  add column if not exists duration_days integer
  check (duration_days is null or duration_days between 1 and 730);

create unique index if not exists student_platform_subscription_payments_one_pending_per_subscription
  on public.student_platform_subscription_payments(subscription_id)
  where status = 'pending';

create or replace function private.review_platform_subscription_payment(
  p_payment_id uuid,
  p_actor_id uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_payment public.student_platform_subscription_payments%rowtype;
  v_subscription public.student_platform_subscriptions%rowtype;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_receipt text;
begin
  if p_action not in ('verify', 'reject') then
    raise exception 'unsupported payment review action';
  end if;

  if not exists (
    select 1
    from public.role_assignments r
    where r.user_id = p_actor_id
      and r.role = 'global_admin'
      and r.status = 'active'
      and r.institution_id is null
  ) then
    raise exception 'global administrator access required';
  end if;

  select *
    into v_payment
  from public.student_platform_subscription_payments
  where id = p_payment_id
  for update;

  if not found or v_payment.status <> 'pending' then
    raise exception 'payment is missing or already reviewed';
  end if;

  select *
    into v_subscription
  from public.student_platform_subscriptions
  where id = v_payment.subscription_id
    and student_id = v_payment.student_id
  for update;

  if not found or v_subscription.status <> 'pending' then
    raise exception 'pending subscription not found';
  end if;

  if p_action = 'reject' then
    update public.student_platform_subscription_payments
    set status = 'rejected',
        verified_by = p_actor_id,
        verified_at = now()
    where id = v_payment.id;

    return jsonb_build_object('success', true, 'status', 'rejected');
  end if;

  v_starts_at := now();
  case v_subscription.billing_period
    when 'monthly' then v_ends_at := v_starts_at + interval '1 month';
    when 'annual' then v_ends_at := v_starts_at + interval '1 year';
    when 'term' then
      if v_subscription.duration_days is null or v_subscription.duration_days not between 1 and 730 then
        raise exception 'term subscription duration is not configured';
      end if;
      v_ends_at := v_starts_at + make_interval(days => v_subscription.duration_days);
    when 'one_time' then v_ends_at := null;
    else raise exception 'unsupported subscription billing period';
  end case;

  v_receipt := 'NGH-R-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

  update public.student_platform_subscription_payments
  set status = 'verified',
      receipt_number = v_receipt,
      verified_by = p_actor_id,
      verified_at = now()
  where id = v_payment.id;

  update public.student_platform_subscriptions
  set status = 'active',
      starts_at = v_starts_at,
      ends_at = v_ends_at,
      updated_by = p_actor_id
  where id = v_subscription.id
    and status = 'pending';

  if not found then
    raise exception 'subscription activation failed';
  end if;

  return jsonb_build_object(
    'success', true,
    'status', 'verified',
    'receipt_number', v_receipt
  );
end;
$$;

revoke all on function private.review_platform_subscription_payment(uuid, uuid, text)
  from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.review_platform_subscription_payment(uuid, uuid, text)
  to service_role;

-- PostgREST exposes public RPCs; this invoker wrapper remains service-role only.
create or replace function public.review_platform_subscription_payment(
  p_payment_id uuid,
  p_actor_id uuid,
  p_action text
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, private
as $
  select private.review_platform_subscription_payment(p_payment_id, p_actor_id, p_action);
$;

revoke all on function public.review_platform_subscription_payment(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.review_platform_subscription_payment(uuid, uuid, text)
  to service_role;

commit;
