import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Subscription = {
  id: string;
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
  return value ? new Date(value).toLocaleDateString() : 'Not recorded';
}

export default function StudentSubscriptionWorkspace() {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [subscriptionRows, paymentRows] = await Promise.all([
        client.from('student_platform_subscriptions')
          .select('id,plan_name,billing_period,amount_due,currency,status,starts_at,ends_at,subscription_reference,created_at')
          .order('created_at', { ascending: false }),
        client.from('student_platform_subscription_payments')
          .select('id,subscription_id,amount,currency,payment_method,payment_reference,status,receipt_number,paid_at,created_at')
          .order('created_at', { ascending: false }),
      ]);
      if (subscriptionRows.error) throw subscriptionRows.error;
      if (paymentRows.error) throw paymentRows.error;
      setSubscriptions((subscriptionRows.data ?? []) as Subscription[]);
      setPayments((paymentRows.data ?? []) as Payment[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your Nightingale subscription records could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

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
          <p className="muted">Your Nightingale learning subscription and payments to the platform. Institution school fees are shown separately in My Profile.</p>
        </div>
        <Button variant="secondary" onClick={() => void reload()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
      </div>

      {error && <p className="identity-error" role="alert">{error}</p>}

      {loading ? <Card><p role="status">Loading subscription records…</p></Card> : (
        <>
          <div className="stats">
            <div className="stat"><small>Active subscriptions</small><strong>{subscriptions.filter((item) => item.status === 'active').length}</strong></div>
            <div className="stat"><small>Pending subscriptions</small><strong>{subscriptions.filter((item) => item.status === 'pending').length}</strong></div>
            <div className="stat"><small>Verified payments</small><strong>{paidSummary || '—'}</strong></div>
          </div>

          <Card>
            <h2>Subscription records</h2>
            {subscriptions.length === 0 ? (
              <EmptyState title="No subscription records">A Nightingale subscription will appear here when one is issued to your account.</EmptyState>
            ) : subscriptions.map((item) => (
              <article className="list-row" key={item.id}>
                <div>
                  <strong>{item.plan_name}</strong>
                  <small>{item.billing_period.replaceAll('_', ' ')} · {money(Number(item.amount_due), item.currency)}</small>
                  <small>{item.status.replaceAll('_', ' ')} · {dateLabel(item.starts_at)} to {dateLabel(item.ends_at)}</small>
                  {item.subscription_reference && <small>Reference: {item.subscription_reference}</small>}
                </div>
              </article>
            ))}
          </Card>

          <Card>
            <h2>Payment history</h2>
            {payments.length === 0 ? (
              <EmptyState title="No subscription payments">Payments made to Nightingale's Hub will appear here once recorded.</EmptyState>
            ) : payments.map((item) => (
              <article className="list-row" key={item.id}>
                <div>
                  <strong>{money(Number(item.amount), item.currency)}</strong>
                  <small>{item.payment_method.replaceAll('_', ' ')} · {item.payment_reference}</small>
                  <small>{item.status.replaceAll('_', ' ')} · {dateLabel(item.paid_at || item.created_at)}</small>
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
