import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { downloadReportCsv, downloadReportPdf } from '../../services/reports/download';

type Invoice = { id:string; institution_id:string; invoice_number:string; description:string; issue_date:string; due_date:string; subtotal:number; amount_paid:number; status:string; created_at:string };
type Payment = { id:string; institution_id:string; payment_reference:string; payment_method:string; amount:number; paid_at:string; status:string; receipt_number:string };
const kes=(amount:number)=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(amount||0));

export default function StudentFeeStatementWorkspace(){
  const [invoices,setInvoices]=useState<Invoice[]>([]);
  const [payments,setPayments]=useState<Payment[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const reload=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const client=requireSupabase();
      const {data:auth,error:authError}=await client.auth.getUser();
      if(authError)throw authError;if(!auth.user)throw new Error('Sign in to view your fee statement.');
      const [invoiceRows,paymentRows]=await Promise.all([
        client.from('institution_fee_invoices').select('id,institution_id,invoice_number,description,issue_date,due_date,subtotal,amount_paid,status,created_at').eq('student_id',auth.user.id).order('created_at',{ascending:false}),
        client.from('institution_fee_payments').select('id,institution_id,payment_reference,payment_method,amount,paid_at,status,receipt_number').eq('student_id',auth.user.id).order('paid_at',{ascending:false}),
      ]);
      if(invoiceRows.error)throw invoiceRows.error;if(paymentRows.error)throw paymentRows.error;
      setInvoices((invoiceRows.data??[]) as Invoice[]);setPayments((paymentRows.data??[]) as Payment[]);
    }catch(cause){setError(cause instanceof Error?cause.message:'Your fee statement could not be loaded.');}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void reload();},[reload]);
  const downloadStatement=()=>{
    const headers=['Record type','Reference','Description / method','Date','Amount (KES)','Paid (KES)','Balance (KES)','Status'];
    const rows=[
      ...invoices.map(i=>['Invoice',i.invoice_number,i.description,i.issue_date,String(i.subtotal),String(i.amount_paid),String(Number(i.subtotal)-Number(i.amount_paid)),i.status]),
      ...payments.map(p=>['Payment',p.receipt_number||p.payment_reference,p.payment_method,p.paid_at,String(p.amount),'','',''+p.status]),
    ];
    downloadReportPdf({title:'School fees statement',subtitle:'Student account statement and payment history',headers,rows,footer:'Only verified payments are included as confirmed payments. Contact your institution’s finance office if you identify a discrepancy.'});
  };
  const downloadStatementCsv=()=>{
    const headers=['Record type','Reference','Description / method','Date','Amount (KES)','Paid (KES)','Balance (KES)','Status'];
    const rows=[
      ...invoices.map(i=>['Invoice',i.invoice_number,i.description,i.issue_date,String(i.subtotal),String(i.amount_paid),String(Number(i.subtotal)-Number(i.amount_paid)),i.status]),
      ...payments.map(p=>['Payment',p.receipt_number||p.payment_reference,p.payment_method,p.paid_at,String(p.amount),'','',''+p.status]),
    ];
    downloadReportCsv('school-fees-statement.csv',headers,rows);
  };
  const outstanding=invoices.filter(i=>['issued','partially_paid'].includes(i.status)).reduce((sum,i)=>sum+Number(i.subtotal)-Number(i.amount_paid),0);
  return <div className="student-fee-statement">
    <div className="section-heading"><div><h2>My fee statement</h2><p className="muted">Invoices, balances and verified payment receipts issued by your institution.</p></div><div className="button-row"><Button variant="secondary" onClick={()=>void reload()} disabled={loading}>Refresh</Button><Button variant="secondary" onClick={downloadStatement} disabled={loading||(!invoices.length&&!payments.length)}>Download PDF</Button><Button variant="secondary" onClick={downloadStatementCsv} disabled={loading||(!invoices.length&&!payments.length)}>Export CSV</Button></div></div>
    {error&&<p role="alert" className="identity-error">{error}</p>}
    <div className="stats"><div className="stat"><small>Invoices</small><strong>{invoices.length}</strong></div><div className="stat"><small>Outstanding balance</small><strong>{kes(outstanding)}</strong></div><div className="stat"><small>Verified payments</small><strong>{kes(payments.filter(p=>p.status==='verified').reduce((sum,p)=>sum+Number(p.amount),0))}</strong></div></div>
    <Card><h3>Invoices</h3>{loading?<p role="status">Loading your fee statement…</p>:invoices.length===0?<EmptyState title="No institution invoices found">Your institution-issued invoices will appear here when they are available. Platform subscription charges are shown separately.</EmptyState>:<div className="table-scroll" role="region" aria-label="My fee statement table" tabIndex={0}><table><thead><tr><th>Invoice</th><th>Description</th><th>Issue date</th><th>Due date</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>{invoices.map(i=><tr key={i.id}><td>{i.invoice_number}</td><td>{i.description}</td><td>{i.issue_date}</td><td>{i.due_date}</td><td>{kes(Number(i.subtotal))}</td><td>{kes(Number(i.amount_paid))}</td><td>{kes(Number(i.subtotal)-Number(i.amount_paid))}</td><td>{i.status.replaceAll('_',' ')}</td></tr>)}</tbody></table></div>}</Card>
    <Card><h3>Payment history and receipts</h3>{payments.length===0?<EmptyState title="No payment records">Verified payments and their receipt references will appear here.</EmptyState>:<div className="table-scroll" role="region" aria-label="Payment history table" tabIndex={0}><table><thead><tr><th>Receipt</th><th>Payment reference</th><th>Method</th><th>Date</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>{payments.map(p=><tr key={p.id}><td>{p.receipt_number}</td><td>{p.payment_reference}</td><td>{p.payment_method.replaceAll('_',' ')}</td><td>{new Date(p.paid_at).toLocaleDateString()}</td><td>{kes(Number(p.amount))}</td><td>{p.status.replaceAll('_',' ')}</td><td>{p.status==='verified'&&<Button variant="secondary" onClick={()=>downloadReportPdf({title:'Official payment receipt',subtitle:`Receipt ${p.receipt_number||p.payment_reference}`,headers:['Field','Details'],rows:[['Payment reference',p.payment_reference],['Receipt number',p.receipt_number],['Payment method',p.payment_method.replaceAll('_',' ')],['Payment date',new Date(p.paid_at).toLocaleString()],['Amount',kes(Number(p.amount))],['Status',p.status]],footer:'This receipt is available for verified payments only. Contact your institution’s finance office for confirmation.'})}>Download receipt</Button>}</td></tr>)}</tbody></table></div>}</Card>
  </div>;
}
