import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Plan = {
  id: string;
  code: string;
  name: string;
  description: string;
  billing_period: 'monthly' | 'term' | 'annual' | 'one_time';
  duration_days: number | null;
  amount: number;
  currency: string;
  active: boolean;
};

type Subscription = {
  id: string;
  student_id: string;
  plan_name: string;
  billing_period: string;
  amount_due: number;
  currency: string;
  status: 'pending' | 'active' | 'deactivated';
  starts_at: string | null;
  ends_at: string | null;
  subscription_reference: string | null;
  created_at: string;
};

type Payment = {
  id: string;
  subscription_id: string;
  student_id: string;
  amount: number;
  currency: string;
  payment_method: string;
  payment_reference: string;
  status: 'pending' | 'verified' | 'rejected' | 'reversed';
  receipt_number: string | null;
  paid_at: string | null;
  created_at: string;
};

type Account = { id: string; email: string; display_name: string; roles: { role: string; status: string }[] };

type PlanDraft = {
  id: string;
  code: string;
  name: string;
  description: string;
  billing_period: Plan['billing_period'];
  amount: string;
  duration_days: string;
  currency: string;
  active: boolean;
};

const emptyDraft: PlanDraft = {
  id: '',
  code: '',
  name: '',
  description: '',
  billing_period: 'monthly',
  amount: '',
  duration_days: '',
  currency: 'KES',
  active: true,
};

function money(amount: number, currency: string) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: /^[A-Z]{3}$/.test(currency) ? currency : 'KES',
  }).format(Number(amount || 0));
}

export default function PlatformSubscriptionWorkspace() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [draft, setDraft] = useState<PlanDraft>(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const invoke = useCallback(async (body: Record<string, unknown>) => {
    const { data, error: invokeError } = await requireSupabase()
      .functions.invoke('manage-platform-subscriptions', { body });
    if (invokeError) throw invokeError;
    if (data?.error) throw new Error(String(data.error));
    return data;
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [planRows, subscriptionRows, paymentRows, accountResult] = await Promise.all([
        client.from('platform_subscription_plans')
          .select('id,code,name,description,billing_period,duration_days,amount,currency,active')
          .order('created_at', { ascending: false }),
        client.from('student_platform_subscriptions')
          .select('id,student_id,plan_name,billing_period,amount_due,currency,status,starts_at,ends_at,subscription_reference,created_at')
          .order('created_at', { ascending: false })
          .limit(500),
        client.from('student_platform_subscription_payments')
          .select('id,subscription_id,student_id,amount,currency,payment_method,payment_reference,status,receipt_number,paid_at,created_at')
          .order('created_at', { ascending: false })
          .limit(500),
        client.functions.invoke('manage-global-accounts', { body: { action: 'list' } }),
      ]);
      if (planRows.error) throw planRows.error;
      if (subscriptionRows.error) throw subscriptionRows.error;
      if (paymentRows.error) throw paymentRows.error;
      if (accountResult.error) throw accountResult.error;
      if (accountResult.data?.error) throw new Error(String(accountResult.data.error));
      setPlans((planRows.data ?? []) as Plan[]);
      setSubscriptions((subscriptionRows.data ?? []) as Subscription[]);
      setPayments((paymentRows.data ?? []) as Payment[]);
      setAccounts(Array.isArray(accountResult.data?.accounts) ? accountResult.data.accounts as Account[] : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Platform subscription records could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const accountById = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);
  const pendingPayments = payments.filter((payment) => payment.status === 'pending');

  function editPlan(plan: Plan) {
    setDraft({
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      billing_period: plan.billing_period,
      amount: String(plan.amount),
      duration_days: plan.duration_days == null ? '' : String(plan.duration_days),
      currency: plan.currency,
      active: plan.active,
    });
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy('plan');
    setError('');
    setNotice('');
    try {
      await invoke({
        action: 'save_plan',
        plan_id: draft.id || null,
        code: draft.code,
        name: draft.name,
        description: draft.description,
        billing_period: draft.billing_period,
        amount: Number(draft.amount),
        duration_days: draft.billing_period === 'term' ? Number(draft.duration_days) : null,
        currency: draft.currency,
        active: draft.active,
      });
      setNotice(draft.id ? 'Subscription plan updated.' : 'Subscription plan created.');
      setDraft(emptyDraft);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Subscription plan could not be saved.');
    } finally {
      setBusy('');
    }
  }

  async function reviewPayment(payment: Payment, action: 'verify_payment' | 'reject_payment') {
    if (action === 'reject_payment' && !window.confirm('Reject this payment reference?')) return;
    setBusy(payment.id);
    setError('');
    setNotice('');
    try {
      const result = await invoke({ action, payment_id: payment.id });
      setNotice(action === 'verify_payment'
        ? 'Payment verified and subscription activated. Receipt: ' + String(result?.receipt_number ?? 'issued')
        : 'Payment reference rejected.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Payment review could not be completed.');
    } finally {
      setBusy('');
    }
  }

  async function deactivate(subscription: Subscription) {
    if (!window.confirm('Deactivate the subscription for ' + (accountById.get(subscription.student_id)?.email || subscription.student_id) + '?')) return;
    setBusy(subscription.id);
    setError('');
    setNotice('');
    try {
      await invoke({ action: 'deactivate_subscription', subscription_id: subscription.id });
      setNotice('Subscription deactivated.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Subscription could not be deactivated.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="module-workspace">
      <Eyebrow>GLOBAL ADMINISTRATION</Eyebrow>
      <div className="section-heading">
        <div>
          <h1>Platform Subscriptions</h1>
          <p className="muted">Configure Nightingale plans and verify platform payments. School fees remain in institution finance.</p>
        </div>
        <Button variant="secondary" onClick={() => void reload()} disabled={loading}>Refresh</Button>
      </div>
      {error && <p className="identity-error" role="alert">{error}</p>}
      {notice && <p className="identity-success" role="status">{notice}</p>}

      <Card>
        <h2>{draft.id ? 'Edit subscription plan' : 'Create subscription plan'}</h2>
        <form onSubmit={(event) => void savePlan(event)}>
          <div className="grid two">
            <label className="field-label">Plan code
              <input value={draft.code} onChange={(event) => setDraft((current) => ({ ...current, code: event.target.value }))} required maxLength={40} placeholder="STUDENT-MONTHLY" />
            </label>
            <label className="field-label">Plan name
              <input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} required maxLength={120} placeholder="Monthly learning access" />
            </label>
          </div>
          <label className="field-label">Description
            <textarea value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} rows={2} maxLength={2000} />
          </label>
          <div className="grid two">
            <label className="field-label">Billing period
              <select value={draft.billing_period} onChange={(event) => setDraft((current) => ({ ...current, billing_period: event.target.value as PlanDraft['billing_period'] }))}>
                <option value="monthly">Monthly</option>
                <option value="term">Academic term</option>
                <option value="annual">Annual</option>
                <option value="one_time">One time</option>
              </select>
            </label>
            <label className="field-label">Amount
              <input type="number" min="0" step="0.01" value={draft.amount} onChange={(event) => setDraft((current) => ({ ...current, amount: event.target.value }))} required />
            </label>
            {draft.billing_period === 'term' && (
              <label className="field-label">Term duration (days)
                <input type="number" min="1" max="730" step="1" value={draft.duration_days} onChange={(event) => setDraft((current) => ({ ...current, duration_days: event.target.value }))} required />
              </label>
            )}
            <label className="field-label">Currency
              <input value={draft.currency} onChange={(event) => setDraft((current) => ({ ...current, currency: event.target.value.toUpperCase() }))} required minLength={3} maxLength={3} />
            </label>
            <label className="list-row"><input type="checkbox" checked={draft.active} onChange={(event) => setDraft((current) => ({ ...current, active: event.target.checked }))} /> Plan available for subscription</label>
          </div>
          <div className="button-row">
            <Button type="submit" variant="primary" disabled={busy === 'plan'}>{busy === 'plan' ? 'Saving…' : draft.id ? 'Save changes' : 'Create plan'}</Button>
            {draft.id && <Button type="button" onClick={() => setDraft(emptyDraft)}>Cancel edit</Button>}
          </div>
        </form>
      </Card>

      <Card>
        <h2>Subscription plans</h2>
        {loading ? <p role="status">Loading plans…</p> : plans.length === 0 ? <EmptyState title="No plans configured">Create a plan above to make it available to students and lecturers.</EmptyState> : plans.map((plan) => (
          <article className="list-row" key={plan.id}>
            <div>
              <strong>{plan.name}</strong>
              <small>{plan.code} · {plan.billing_period.replaceAll('_', ' ')}{plan.duration_days ? ' · ' + plan.duration_days + ' days' : ''} · {money(Number(plan.amount), plan.currency)} · {plan.active ? 'Active' : 'Inactive'}</small>
              {plan.description && <p className="muted">{plan.description}</p>}
            </div>
            <Button onClick={() => editPlan(plan)}>Edit</Button>
          </article>
        ))}
      </Card>

      <Card>
        <h2>Payments awaiting verification ({pendingPayments.length})</h2>
        {loading ? <p role="status">Loading payment records…</p> : pendingPayments.length === 0 ? <EmptyState title="No pending payments">Submitted payment references will appear here for verification.</EmptyState> : pendingPayments.map((payment) => {
          const account = accountById.get(payment.student_id);
          const subscription = subscriptions.find((item) => item.id === payment.subscription_id);
          return (
            <article className="list-row" key={payment.id}>
              <div>
                <strong>{account?.display_name || account?.email || payment.student_id}</strong>
                <small>{subscription?.plan_name || 'Subscription'} · {money(Number(payment.amount), payment.currency)}</small>
                <small>{payment.payment_method.replaceAll('_', ' ')} · {payment.payment_reference}</small>
                <small>{payment.paid_at ? new Date(payment.paid_at).toLocaleString() : new Date(payment.created_at).toLocaleString()}</small>
              </div>
              <div className="button-row">
                <Button variant="primary" disabled={busy === payment.id} onClick={() => void reviewPayment(payment, 'verify_payment')}>Verify</Button>
                <Button variant="secondary" disabled={busy === payment.id} onClick={() => void reviewPayment(payment, 'reject_payment')}>Reject</Button>
              </div>
            </article>
          );
        })}
      </Card>

      <Card>
        <h2>Subscription records</h2>
        {subscriptions.length === 0 ? <EmptyState title="No subscriptions yet">Student and lecturer subscriptions will appear here after a plan is selected.</EmptyState> : subscriptions.map((item) => {
          const account = accountById.get(item.student_id);
          return (
            <article className="list-row" key={item.id}>
              <div>
                <strong>{account?.display_name || account?.email || item.student_id}</strong>
                <small>{item.plan_name} · {money(Number(item.amount_due), item.currency)} · {item.status}</small>
                <small>{account?.email || item.student_id} · {item.subscription_reference || item.id}</small>
                <small>{item.starts_at ? new Date(item.starts_at).toLocaleDateString() : 'Not started'} to {item.ends_at ? new Date(item.ends_at).toLocaleDateString() : 'No expiry'}</small>
              </div>
              {item.status !== 'deactivated' && <Button variant="secondary" disabled={busy === item.id} onClick={() => void deactivate(item)}>Deactivate</Button>}
            </article>
          );
        })}
      </Card>
    </div>
  );
}
