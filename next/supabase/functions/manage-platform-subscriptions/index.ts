import { preflight, readJson, respond, serviceClient, userClient } from '../_shared/core.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BILLING_PERIODS = new Set(['monthly', 'term', 'annual', 'one_time']);
const PAYMENT_METHODS = new Set(['mpesa', 'bank_transfer', 'other']);
const SUBSCRIBER_ROLES = new Set([
  'independent_student',
  'institutional_student',
  'lecturer',
  'tutor',
  'independent_lecturer',
]);

function expiryFor(period: string, startsAt: Date, durationDays: number | null): string | null {
  if (period === 'one_time') return null;
  if (period === 'term') {
    if (!durationDays || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 730) {
      throw new Error('The term duration has not been configured by Global Admin.');
    }
    return new Date(startsAt.getTime() + durationDays * 24 * 60 * 60 * 1000).toISOString();
  }
  const end = new Date(startsAt);
  if (period === 'monthly') end.setUTCMonth(end.getUTCMonth() + 1);
  else if (period === 'annual') end.setUTCFullYear(end.getUTCFullYear() + 1);
  else throw new Error('Unsupported billing period.');
  return end.toISOString();
}

Deno.serve(async (request) => {
  const early = preflight(request);
  if (early) return early;
  if (request.method !== 'POST') return respond({ error: 'Use POST.' }, 405);

  let body: Record<string, unknown>;
  try {
    body = await readJson(request, 16 * 1024);
  } catch {
    return respond({ error: 'The request body is invalid or too large.' }, 400);
  }

  try {
    const caller = userClient(request);
    const { data: auth, error: authError } = await caller.auth.getUser();
    if (authError || !auth.user) return respond({ error: 'Sign in to continue.' }, 401);

    const admin = serviceClient();
    const { data: roleRows, error: roleError } = await admin
      .from('role_assignments')
      .select('role')
      .eq('user_id', auth.user.id)
      .eq('status', 'active');
    if (roleError) throw new Error('Account permissions could not be checked.');

    const roles = new Set((roleRows ?? []).map((row) => String(row.role)));
    const isGlobalAdmin = roles.has('global_admin');
    const isSubscriber = [...SUBSCRIBER_ROLES].some((role) => roles.has(role));
    const action = String(body.action ?? '');

    if (action === 'subscribe' || action === 'submit_payment') {
      if (!isSubscriber) return respond({ error: 'An active student, lecturer or tutor account is required.' }, 403);

      if (action === 'subscribe') {
        const planId = String(body.plan_id ?? '');
        if (!UUID.test(planId)) return respond({ error: 'Choose a valid subscription plan.' }, 400);
        const { data: plan, error: planError } = await admin
          .from('platform_subscription_plans')
          .select('id,code,name,billing_period,duration_days,amount,currency,active')
          .eq('id', planId)
          .eq('active', true)
          .maybeSingle();
        if (planError || !plan) return respond({ error: 'This subscription plan is unavailable.' }, 404);

        const { data: existingRows, error: existingError } = await admin
          .from('student_platform_subscriptions')
          .select('id,status,starts_at,ends_at')
          .eq('student_id', auth.user.id)
          .eq('plan_id', plan.id)
          .in('status', ['pending', 'active']);
        if (existingError) throw new Error('Existing subscription status could not be checked.');
        const now = Date.now();
        const alreadyHeld = (existingRows ?? []).some((item) =>
          item.status === 'pending' ||
          (item.status === 'active' &&
            (!item.starts_at || new Date(item.starts_at).getTime() <= now) &&
            (!item.ends_at || new Date(item.ends_at).getTime() > now))
        );
        if (alreadyHeld) return respond({ error: 'You already have a pending or active subscription for this plan.' }, 409);

        const startsAt = new Date();
        const isFree = Number(plan.amount) === 0;
        const durationDays = plan.duration_days == null ? null : Number(plan.duration_days);
        if (plan.billing_period === 'term' && (!durationDays || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 730)) {
          return respond({ error: 'This term plan is not fully configured by Global Admin.' }, 409);
        }
        let endsAt: string | null = null;
        if (isFree) {
          try {
            endsAt = expiryFor(plan.billing_period, startsAt, durationDays);
          } catch (error) {
            return respond({ error: error instanceof Error ? error.message : 'The subscription period is invalid.' }, 400);
          }
        }
        const reference = 'NGH-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
        const { data: subscription, error: insertError } = await admin
          .from('student_platform_subscriptions')
          .insert({
            student_id: auth.user.id,
            plan_id: plan.id,
            plan_name: plan.name,
            billing_period: plan.billing_period,
            duration_days: plan.billing_period === 'term' ? durationDays : null,
            amount_due: plan.amount,
            currency: plan.currency,
            status: isFree ? 'active' : 'pending',
            starts_at: isFree ? startsAt.toISOString() : null,
            ends_at: endsAt,
            subscription_reference: reference,
            created_by: auth.user.id,
            updated_by: auth.user.id,
          })
          .select('id,plan_name,billing_period,amount_due,currency,status,starts_at,ends_at,subscription_reference')
          .single();
        if (insertError || !subscription) throw new Error('The subscription could not be created.');
        return respond({ success: true, subscription });
      }

      const subscriptionId = String(body.subscription_id ?? '');
      const paymentMethod = String(body.payment_method ?? '').toLowerCase();
      const paymentReference = String(body.payment_reference ?? '').trim();
      if (!UUID.test(subscriptionId) || !PAYMENT_METHODS.has(paymentMethod) || paymentReference.length < 2 || paymentReference.length > 120) {
        return respond({ error: 'Enter a valid payment method and transaction reference.' }, 400);
      }
      const { data: subscription, error: subscriptionError } = await admin
        .from('student_platform_subscriptions')
        .select('id,amount_due,currency,status')
        .eq('id', subscriptionId)
        .eq('student_id', auth.user.id)
        .maybeSingle();
      if (subscriptionError || !subscription) return respond({ error: 'Subscription not found.' }, 404);
      if (subscription.status !== 'pending') return respond({ error: 'Only pending subscriptions can receive a payment submission.' }, 409);

      const { data: payment, error: paymentError } = await admin
        .from('student_platform_subscription_payments')
        .insert({
          subscription_id: subscription.id,
          student_id: auth.user.id,
          amount: subscription.amount_due,
          currency: subscription.currency,
          payment_method: paymentMethod,
          payment_reference: paymentReference,
          status: 'pending',
          paid_at: new Date().toISOString(),
        })
        .select('id,subscription_id,amount,currency,payment_method,payment_reference,status,receipt_number,paid_at,created_at')
        .single();
      if (paymentError || !payment) {
        if (paymentError?.code === '23505') return respond({ error: 'A payment reference for this subscription is already awaiting review, or that reference was already used.' }, 409);
        throw new Error('The payment reference could not be submitted.');
      }
      return respond({ success: true, payment, message: 'Payment reference submitted. Access will activate after verification.' });
    }

    if (!isGlobalAdmin) return respond({ error: 'Global Administrator access is required.' }, 403);

    if (action === 'save_plan') {
      const planId = typeof body.plan_id === 'string' ? body.plan_id : '';
      const code = String(body.code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-').slice(0, 40);
      const name = String(body.name ?? '').trim();
      const description = String(body.description ?? '').trim();
      const billingPeriod = String(body.billing_period ?? '');
      const amount = Number(body.amount);
      const currency = String(body.currency ?? 'KES').trim().toUpperCase();
      const durationDays = billingPeriod === 'term' ? Number(body.duration_days) : null;
      const active = body.active !== false;
      if (!code || code.length < 2 || name.length < 2 || name.length > 120 || description.length > 2000 ||
          !BILLING_PERIODS.has(billingPeriod) || !Number.isFinite(amount) || amount < 0 ||
          !/^[A-Z]{3}$/.test(currency) || (billingPeriod === 'term' && (!durationDays || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 730)) || (planId && !UUID.test(planId))) {
        return respond({ error: 'Check the plan name, code, billing period, amount and currency.' }, 400);
      }
      const values = { code, name, description, billing_period: billingPeriod, duration_days: durationDays, amount, currency, active, updated_by: auth.user.id };
      const result = planId
        ? await admin.from('platform_subscription_plans').update(values).eq('id', planId).select('id,code,name,description,billing_period,duration_days,amount,currency,active').maybeSingle()
        : await admin.from('platform_subscription_plans').insert({ ...values, created_by: auth.user.id }).select('id,code,name,description,billing_period,duration_days,amount,currency,active').single();
      if (result.error || !result.data) {
        if (result.error?.code === '23505') return respond({ error: 'A plan with that code already exists.' }, 409);
        throw new Error('The subscription plan could not be saved.');
      }
      return respond({ success: true, plan: result.data });
    }

    if (action === 'verify_payment' || action === 'reject_payment') {
      const paymentId = String(body.payment_id ?? '');
      if (!UUID.test(paymentId)) return respond({ error: 'A valid payment record is required.' }, 400);
      const { data: review, error: reviewError } = await admin.rpc('review_platform_subscription_payment', {
        p_payment_id: paymentId,
        p_actor_id: auth.user.id,
        p_action: action === 'verify_payment' ? 'verify' : 'reject',
      });
      if (reviewError) {
        const message = String(reviewError.message ?? '').toLowerCase();
        if (message.includes('already reviewed') || message.includes('pending subscription not found')) {
          return respond({ error: 'This payment or subscription has already been reviewed.' }, 409);
        }
        if (message.includes('term subscription duration is not configured')) {
          return respond({ error: 'The term duration is not configured. Update the subscription plan before verifying payment.' }, 409);
        }
        throw new Error('The payment review could not be completed.');
      }
      return respond(review ?? { success: true });
    }

    if (action === 'deactivate_subscription') {
      const subscriptionId = String(body.subscription_id ?? '');
      if (!UUID.test(subscriptionId)) return respond({ error: 'A valid subscription is required.' }, 400);
      const { error: updateError } = await admin
        .from('student_platform_subscriptions')
        .update({ status: 'deactivated', updated_by: auth.user.id })
        .eq('id', subscriptionId);
      if (updateError) throw new Error('The subscription could not be deactivated.');
      return respond({ success: true });
    }

    return respond({ error: 'Unsupported subscription action.' }, 400);
  } catch (error) {
    console.error('Platform subscription action failed:', error instanceof Error ? error.message : 'unknown error');
    return respond({ error: 'The subscription request could not be completed. Please try again or contact support.' }, 500);
  }
});
