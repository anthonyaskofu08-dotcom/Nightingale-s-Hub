import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Plan = {
  id: string;
  code: string;
  name: string;
  description: string;
  billing_period: 'monthly' | 'term' | 'annual' | 'one_time';
  amount: number;
  currency: string;
};

type Subscription = {
  id: string;
  plan_id: string | null;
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
  amount: number;
  currency: string;
  payment_method: string;
  payment_reference: string;
  status: 'pending' | 'verified' | 'rejected' | 'reversed';
  receipt_number: string | null;
  paid_at: string | null;
  created_at: string;
};

function money(amount: number, currency: string) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: /^[A-Z]{3}$/.test(currency) ? currency : 'KES',
  }).format(Number(amount || 0));
}

function dateLabel(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : 'No expiry';
}

function effectiveStatus(item: Subscription) {
  const now = Date.now();
  if (item.status === 'active' && item.starts_at && new Date(item.starts_at).getTime() > now) return 'scheduled';
  if (item.status === 'active' && item.ends_at && new Date(item.ends_at).getTime() <= now) return 'expired';
  return item.status;
}

export default function StudentSubscriptionWorkspace() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [termEndDate, setTermEndDate] = useState('');
  const [paymentFor, setPaymentFor] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('mpesa');
  const [paymentReference, setPaymentReference] = useState('');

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
      const [planRows, subscriptionRows, paymentRows] = await Promise.all([
        client.from('platform_subscription_plans')
          .select('id,code,name,description,billing_period,amount,currency')
          .eq('active', true)
          .order('amount'),
        client.from('student_platform_subscriptions')
          .select('id,plan_id,plan_name,billing_period,amount_due,currency,status,starts_at,ends_at,subscription_reference,created_at')
          .order('created_at', { ascending: false }),
        client.from('student_platform_subscription_payments')
          .select('id,subscription_id,amount,currency,payment_method,payment_reference,status,receipt_number,paid_at,created_at')
          .order('created_at', { ascending: false }),
      ]);
      if (planRows.error) throw planRows.error;
      if (subscriptionRows.error) throw subscriptionRows.error;
      if (paymentRows.error) throw paymentRows.error;
      setPlans((planRows.data ?? []) as Plan[]);
      setSubscriptions((subscriptionRows.data ?? []) as Subscription[]);
      setPayments((paymentRows.data ?? []) as Payment[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your subscription records could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  async function subscribe(plan: Plan) {
    setBusy(plan.id);
    setError('');
    setNotice('');
    try {
      const data = await invoke({
        action: 'subscribe',
        plan_id: plan.id,
        ends_at: plan.billing_period === 'term' && termEndDate
          ? new Date(termEndDate + 'T23:59:59').toISOString()
          : null,
      });
      setNotice(data?.subscription?.status === 'active'
        ? 'Your free subscription is active.'
        : 'Subscription created. Submit your payment reference for verification.');
      setTermEndDate('');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The subscription could not be created.');
    } finally {
      setBusy('');
    }
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>, subscription: Subscription) {
    event.preventDefault();
    setBusy(subscription.id);
    setError('');
    setNotice('');
    try {
      await invoke({
        action: 'submit_payment',
        subscription_id: subscription.id,
        payment_method: paymentMethod,
        payment_reference: paymentReference.trim(),
      });
      setNotice('Payment reference submitted. Your access will activate after verification.');
      setPaymentFor('');
      setPaymentReference('');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The payment reference could not be submitted.');
    } finally {
      setBusy('');
    }
  }

  const verifiedPayments = payments.filter((payment) => payment.status === 'verified');
  const paidByCurrency = verifiedPayments.reduce<Record<string, number>>((totals, payment) => {
    totals[payment.currency] = (totals[payment.currency] ?? 0) + Number(payment.amount);
    return totals;
  }, {});
  const paidSummary = Object.entries(paidByCurrency)
    .map(([currency, amount]) => money(amount, currency))
    .join(' + ');

  return (
    <div className="module-workspace">
      <Eyebrow>NIGHTINGALE ACCOUNT</Eyebrow>
      <div className="section-heading">
        <div>
          <h1>My Subscription</h1>
          <p className="muted">Manage your Nightingale learning subscription and platform payments. Institution school fees remain separate.</p>
        </div>
        <Button variant="secondary" onClick={() => void reload()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
      </div>

      {error && <p className="identity-error" role="alert">{error}</p>}
      {notice && <p className="identity-success" role="status">{notice}</p>}

      {loading ? <Card><p role="status">Loading subscription records…</p></Card> : (
        <>
          <Card>
            <h2>Available plans</h2>
            {plans.length === 0 ? (
              <EmptyState title="No plans are currently available">Subscription plans will appear here when Nightingale publishes them.</EmptyState>
            ) : (
              <div className="grid two">
                {plans.map((plan) => {
                  const alreadyHeld = subscriptions.some((item) =>
                    item.plan_id === plan.id && (item.status === 'pending' || effectiveStatus(item) === 'active' || effectiveStatus(item) === 'scheduled'),
                  );
                  return (
                    <article className="list-row" key={plan.id}>
                      <div>
                        <strong>{plan.name}</strong>
                        <small>{plan.billing_period.replaceAll('_', ' ')} · {money(Number(plan.amount), plan.currency)}</small>
                        {plan.description && <p className="muted">{plan.description}</p>}
                        {plan.billing_period === 'term' && (
                          <label className="field-label">
                            Term end date
                            <input type="date" min={new Date().toISOString().slice(0, 10)} value={termEndDate} onChange={(event) => setTermEndDate(event.target.value)} />
                          </label>
                        )}
                      </div>
                      <Button
                        variant="primary"
                        disabled={busy === plan.id || alreadyHeld || (plan.billing_period === 'term' && !termEndDate)}
                        onClick={() => void subscribe(plan)}
                      >
                        {busy === plan.id ? 'Processing…' : alreadyHeld ? 'Already subscribed' : 'Subscribe'}
                      </Button>
                    </article>
                  );
                })}
              </div>
            )}
          </Card>

          <div className="stats">
            <div className="stat"><small>Active subscriptions</small><strong>{subscriptions.filter((item) => effectiveStatus(item) === 'active').length}</strong></div>
            <div className="stat"><small>Pending subscriptions</small><strong>{subscriptions.filter((item) => item.status === 'pending').length}</strong></div>
            <div className="stat"><small>Verified payments</small><strong>{paidSummary || '—'}</strong></div>
          </div>

          <Card>
            <h2>Subscription records</h2>
            {subscriptions.length === 0 ? (
              <EmptyState title="No subscription records">Choose an available plan to get started.</EmptyState>
            ) : subscriptions.map((item) => {
              const pendingPayment = payments.find((payment) =>
                payment.subscription_id === item.id && payment.status === 'pending',
              );
              return (
                <article className="list-row" key={item.id}>
                  <div>
                    <strong>{item.plan_name}</strong>
                    <small>{item.billing_period.replaceAll('_', ' ')} · {money(Number(item.amount_due), item.currency)}</small>
                    <small>{effectiveStatus(item).replaceAll('_', ' ')} · {dateLabel(item.starts_at)} to {dateLabel(item.ends_at)}</small>
                    {item.subscription_reference && <small>Reference: {item.subscription_reference}</small>}
                    {pendingPayment && <small>Payment reference {pendingPayment.payment_reference} is awaiting verification.</small>}
                    {item.status === 'pending' && !pendingPayment && (
                      <div className="top-gap">
                        {paymentFor === item.id ? (
                          <form onSubmit={(event) => void submitPayment(event, item)}>
                            <label className="field-label">Payment method
                              <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
                                <option value="mpesa">M-Pesa</option>
                                <option value="bank_transfer">Bank transfer</option>
                                <option value="other">Other</option>
                              </select>
                            </label>
                            <label className="field-label">Payment / transaction reference
                              <input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} required minLength={2} maxLength={120} />
                            </label>
                            <div className="button-row">
                              <Button type="submit" variant="primary" disabled={busy === item.id}>Submit payment reference</Button>
                              <Button type="button" onClick={() => setPaymentFor('')}>Cancel</Button>
                            </div>
                          </form>
                        ) : (
                          <Button onClick={() => setPaymentFor(item.id)}>Submit payment reference</Button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </Card>

          <Card>
            <h2>Payment history</h2>
            {payments.length === 0 ? (
              <EmptyState title="No subscription payments">Your submitted and verified platform payments will appear here.</EmptyState>
            ) : payments.map((item) => (
              <article className="list-row" key={item.id}>
                <div>
                  <strong>{money(Number(item.amount), item.currency)}</strong>
                  <small>{item.payment_method.replaceAll('_', ' ')} · {item.payment_reference}</small>
                  <small>{item.status.replaceAll('_', ' ')} · {item.paid_at ? new Date(item.paid_at).toLocaleString() : new Date(item.created_at).toLocaleString()}</small>
                  {item.receipt_number && <small>Receipt: {item.receipt_number}</small>}
                </div>
              </article>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}
