import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Student = { user_id: string; display_name: string };
type Invoice = { id: string; invoice_number: string; description: string; due_date: string; subtotal: number; amount_paid: number; status: string; created_at: string };
type Payment = { id: string; payment_reference: string; payment_method: string; amount: number; paid_at: string; status: string; receipt_number: string };

const kes = (value: number) => new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' }).format(Number(value || 0));

export default function RegistrarFeeStatements({ institutionId }: { institutionId: string }) {
  const [students, setStudents] = useState<Student[]>([]);
  const [studentId, setStudentId] = useState('');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    if (!institutionId) { setStudents([]); setInvoices([]); setPayments([]); setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const client = requireSupabase();
      const { data, error: directoryError } = await client.rpc('list_institution_finance_students', { p_institution_id: institutionId });
      if (directoryError) throw directoryError;
      const rows = (data ?? []) as Array<{ user_id: string; display_name: string | null }>;
      const nextStudents = rows.map(row => ({ user_id: row.user_id, display_name: row.display_name || row.user_id }));
      setStudents(nextStudents);
      if (!nextStudents.some(row => row.user_id === studentId)) setStudentId(nextStudents[0]?.user_id ?? '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Student fee statements could not be loaded.');
    } finally { setLoading(false); }
  }, [institutionId, studentId]);

  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    let active = true;
    const loadStatement = async () => {
      if (!institutionId || !studentId) { setInvoices([]); setPayments([]); return; }
      setError('');
      const client = requireSupabase();
      const [invoiceRows, paymentRows] = await Promise.all([
        client.from('institution_fee_invoices').select('id,invoice_number,description,due_date,subtotal,amount_paid,status,created_at').eq('institution_id', institutionId).eq('student_id', studentId).order('created_at', { ascending: false }),
        client.from('institution_fee_payments').select('id,payment_reference,payment_method,amount,paid_at,status,receipt_number').eq('institution_id', institutionId).eq('student_id', studentId).order('paid_at', { ascending: false }),
      ]);
      if (invoiceRows.error) throw invoiceRows.error;
      if (paymentRows.error) throw paymentRows.error;
      if (active) {
        setInvoices((invoiceRows.data ?? []) as Invoice[]);
        setPayments((paymentRows.data ?? []) as Payment[]);
      }
    };
    void loadStatement().catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'The selected fee statement could not be loaded.'); });
    return () => { active = false; };
  }, [institutionId, studentId]);

  const invoiced = invoices.filter(row => row.status !== 'draft').reduce((sum, row) => sum + Number(row.subtotal), 0);
  const paid = payments.filter(row => row.status === 'verified').reduce((sum, row) => sum + Number(row.amount), 0);
  const balance = invoices.filter(row => row.status !== 'draft').reduce((sum, row) => sum + Number(row.subtotal) - Number(row.amount_paid), 0);
  const studentName = students.find(row => row.user_id === studentId)?.display_name ?? '';

  return <section className="module-workspace">
    <div className="section-heading"><div><Eyebrow>STUDENT RECORDS</Eyebrow><h2>Fee statements</h2></div><Button variant="secondary" onClick={() => void reload()} disabled={loading}>Refresh</Button></div>
    {error && <p role="alert" className="identity-error">{error}</p>}
    <label className="field-label">Student<select value={studentId} onChange={event => setStudentId(event.target.value)} disabled={loading || !students.length}><option value="">Select student</option>{students.map(row => <option key={row.user_id} value={row.user_id}>{row.display_name}</option>)}</select></label>
    {loading ? <p role="status">Loading student records…</p> : !students.length ? <EmptyState title="No active students found">Student fee statements will appear when student records are active.</EmptyState> : studentId && <>
      <h3>{studentName}</h3>
      <div className="stats"><div className="stat"><small>Total invoiced</small><strong>{kes(invoiced)}</strong></div><div className="stat"><small>Verified payments</small><strong>{kes(paid)}</strong></div><div className="stat"><small>Outstanding balance</small><strong>{kes(balance)}</strong></div></div>
      <Card><h3>Invoices</h3>{invoices.length === 0 ? <EmptyState title="No invoices">No invoices are recorded for this student.</EmptyState> : <div className="table-scroll"><table><thead><tr><th>Invoice</th><th>Description</th><th>Due date</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>{invoices.map(row => <tr key={row.id}><td>{row.invoice_number}</td><td>{row.description}</td><td>{row.due_date}</td><td>{kes(Number(row.subtotal))}</td><td>{kes(Number(row.amount_paid))}</td><td>{kes(Number(row.subtotal) - Number(row.amount_paid))}</td><td>{row.status.replaceAll('_', ' ')}</td></tr>)}</tbody></table></div>}</Card>
      <Card><h3>Payments and receipts</h3>{payments.length === 0 ? <EmptyState title="No payments recorded">Payments will appear here when recorded against this student.</EmptyState> : <div className="table-scroll"><table><thead><tr><th>Receipt</th><th>Reference</th><th>Method</th><th>Amount</th><th>Date</th><th>Status</th></tr></thead><tbody>{payments.map(row => <tr key={row.id}><td>{row.receipt_number}</td><td>{row.payment_reference}</td><td>{row.payment_method.replaceAll('_', ' ')}</td><td>{kes(Number(row.amount))}</td><td>{new Date(row.paid_at).toLocaleDateString()}</td><td>{row.status.replaceAll('_', ' ')}</td></tr>)}</tbody></table></div>}</Card>
    </>}
  </section>;
}
