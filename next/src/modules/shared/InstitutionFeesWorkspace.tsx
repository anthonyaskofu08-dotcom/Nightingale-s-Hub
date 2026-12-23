import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { downloadReportCsv, downloadReportPdf } from '../../services/reports/download';

type Student = { user_id: string; name: string };
type Account = { id: string; code: string; name: string; account_type: string; cash_equivalent: boolean; active: boolean };
type Period = { id: string; name: string; status: 'open'|'closed' };
type Invoice = { id: string; invoice_number: string; student_id: string; description: string; due_date: string; subtotal: number; amount_paid: number; status: string; journal_id: string|null; created_at: string };
type Payment = { id: string; student_id: string; payment_reference: string; payment_method: string; amount: number; paid_at: string; status: string; receipt_number: string; journal_id: string|null };
type FeeStructure = { id: string; code: string; name: string; amount: number; period_id: string; active: boolean };
type Settings = { receivables_account_id: string; tuition_income_account_id: string };
const kes = (amount: number) => new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(amount||0));

export default function InstitutionFeesWorkspace({ institutionId, accounts, periods, canRecord, canManage, onRefresh }: {
  institutionId: string; accounts: Account[]; periods: Period[]; canRecord: boolean; canManage: boolean; onRefresh?: () => Promise<void>;
}) {
  const [students,setStudents]=useState<Student[]>([]);
  const [invoices,setInvoices]=useState<Invoice[]>([]);
  const [payments,setPayments]=useState<Payment[]>([]);
  const [structures,setStructures]=useState<FeeStructure[]>([]);
  const [settings,setSettings]=useState<Settings|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [selectedInvoice,setSelectedInvoice]=useState('');
  const [invoiceDescription,setInvoiceDescription]=useState('');
  const [invoiceAmount,setInvoiceAmount]=useState('');

  const reload=useCallback(async()=>{
    if(!institutionId){setLoading(false);return;}
    setLoading(true);setError('');
    try{
      const client=requireSupabase();
      const [directory,invoiceRows,paymentRows,structureRows,settingRow]=await Promise.all([
        client.rpc('list_institution_finance_students',{p_institution_id:institutionId}),
        client.from('institution_fee_invoices').select('id,invoice_number,student_id,description,due_date,subtotal,amount_paid,status,journal_id,created_at').eq('institution_id',institutionId).order('created_at',{ascending:false}).limit(200),
        client.from('institution_fee_payments').select('id,student_id,payment_reference,payment_method,amount,paid_at,status,receipt_number,journal_id').eq('institution_id',institutionId).order('paid_at',{ascending:false}).limit(200),
        client.from('institution_fee_structures').select('id,code,name,amount,period_id,active').eq('institution_id',institutionId).order('created_at',{ascending:false}),
        client.from('institution_finance_settings').select('receivables_account_id,tuition_income_account_id').eq('institution_id',institutionId).maybeSingle(),
      ]);
      for(const result of [directory,invoiceRows,paymentRows,structureRows,settingRow]) if(result.error) throw result.error;
      const directoryRows = (directory.data ?? []) as Array<{ user_id: string; display_name: string | null }>;
      setStudents(directoryRows.map((row) => ({ user_id: row.user_id, name: String(row.display_name || row.user_id) })));
      setInvoices((invoiceRows.data??[]) as Invoice[]);
      setPayments((paymentRows.data??[]) as Payment[]);
      setStructures((structureRows.data??[]) as FeeStructure[]);
      setSettings((settingRow.data??null) as Settings|null);
    }catch(cause){setError(cause instanceof Error?cause.message:'Fee records could not be loaded.');}
    finally{setLoading(false);}
  },[institutionId]);
  useEffect(()=>{void reload();},[reload]);

  async function submit(event:FormEvent<HTMLFormElement>,action:()=>Promise<void>,success:string){
    event.preventDefault();const form=event.currentTarget;setBusy(true);setError('');setNotice('');
    try{await action();setNotice(success);form.reset();await reload();await onRefresh?.();}
    catch(cause){setError(cause instanceof Error?cause.message:'The finance operation failed.');}
    finally{setBusy(false);}
  }

  async function createStructure(event:FormEvent<HTMLFormElement>){
    const v=new FormData(event.currentTarget);
    await submit(event,async()=>{
      const {error:e}=await requireSupabase().rpc('create_institution_fee_structure',{
        p_institution_id:institutionId,p_period_id:String(v.get('period_id')),p_code:String(v.get('code')),
        p_name:String(v.get('name')),p_amount:Number(v.get('amount')),p_programme_id:null,p_learning_level_id:null,
      });if(e)throw e;
    },'Fee structure saved.');
  }

  async function configureAccounts(event:FormEvent<HTMLFormElement>){
    const v=new FormData(event.currentTarget);
    await submit(event,async()=>{
      const {error:e}=await requireSupabase().rpc('configure_institution_fee_accounts',{
        p_institution_id:institutionId,p_receivables_account_id:String(v.get('receivables')),
        p_tuition_income_account_id:String(v.get('income')),
      });if(e)throw e;
    },'Fee ledger accounts configured.');
  }

  async function createInvoice(event:FormEvent<HTMLFormElement>){
    const v=new FormData(event.currentTarget);
    await submit(event,async()=>{
      const amount=Number(v.get('amount'));
      if(!Number.isFinite(amount)||amount<=0)throw new Error('Enter a valid invoice amount.');
      const {error:e}=await requireSupabase().rpc('create_institution_fee_invoice',{
        p_institution_id:institutionId,p_student_id:String(v.get('student_id')),p_period_id:String(v.get('period_id')),
        p_invoice_number:String(v.get('invoice_number')),p_description:String(v.get('description')),
        p_due_date:String(v.get('due_date')),p_lines:[{description:String(v.get('description')),quantity:1,unit_amount:amount}],
      });if(e)throw e;
    },'Invoice draft created. Issue it to create the ledger journal.');
  }

  async function issueInvoice(id:string){
    setBusy(true);setError('');setNotice('');
    try{const {error:e}=await requireSupabase().rpc('issue_institution_fee_invoice',{p_invoice_id:id});if(e)throw e;setNotice('Invoice journal draft created. A different authorised finance user must approve and post it before the invoice is issued.');await reload();await onRefresh?.();}
    catch(cause){setError(cause instanceof Error?cause.message:'Invoice could not be issued.');}
    finally{setBusy(false);}
  }

  async function recordPayment(event:FormEvent<HTMLFormElement>){
    const v=new FormData(event.currentTarget);
    await submit(event,async()=>{
      const invoice=invoices.find(row=>row.id===String(v.get('invoice_id')));
      if(!invoice)throw new Error('Choose an outstanding invoice.');
      const amount=Number(v.get('amount'));
      if(!Number.isFinite(amount)||amount<=0||amount>Number(invoice.subtotal)-Number(invoice.amount_paid))throw new Error('Payment amount exceeds the outstanding invoice balance.');
      const {error:e}=await requireSupabase().rpc('create_institution_fee_payment',{
        p_institution_id:institutionId,p_student_id:invoice.student_id,p_payment_reference:String(v.get('reference')),
        p_payment_method:String(v.get('method')),p_amount:amount,p_paid_at:new Date().toISOString(),
        p_cash_account_id:String(v.get('cash_account')),
        p_allocations:[{invoice_id:invoice.id,amount}],p_notes:String(v.get('notes')??''),p_idempotency_key:crypto.randomUUID(),
      });if(e)throw e;
    },'Payment recorded as awaiting independent approval and ledger posting.');
  }

  const cashAccounts=accounts.filter(row=>row.active&&row.account_type==='asset'&&row.cash_equivalent);
  const receivables=accounts.filter(row=>row.active&&row.account_type==='asset');
  const incomeAccounts=accounts.filter(row=>row.active&&row.account_type==='income');
  const outstanding=invoices.filter(row=>['issued','partially_paid'].includes(row.status));
  const selected=outstanding.find(row=>row.id===selectedInvoice);

  return <div className="finance-fees-workspace">
    <div className="section-heading"><div><Eyebrow>STUDENT ACCOUNTS</Eyebrow><h2>Fees, invoices and receipts</h2></div><Button onClick={()=>void reload()} disabled={loading}>Refresh</Button></div>
    {error&&<p role="alert" className="identity-error">{error}</p>}{notice&&<p role="status" className="identity-success">{notice}</p>}
    <div className="stats"><div className="stat"><small>Invoices</small><strong>{invoices.length}</strong></div><div className="stat"><small>Outstanding</small><strong>{kes(outstanding.reduce((sum,row)=>sum+Number(row.subtotal)-Number(row.amount_paid),0))}</strong></div><div className="stat"><small>Verified payments</small><strong>{kes(payments.filter(row=>row.status==='verified').reduce((sum,row)=>sum+Number(row.amount),0))}</strong></div><div className="stat"><small>Awaiting posting</small><strong>{payments.filter(row=>row.status==='awaiting_posting').length}</strong></div></div>

    {canManage&&<Card><h3>Fee ledger account mapping</h3>{settings?<p className="muted">Receivables: {accounts.find(a=>a.id===settings.receivables_account_id)?.name??'Configured account'} · Fee income: {accounts.find(a=>a.id===settings.tuition_income_account_id)?.name??'Configured account'}</p>:<p className="muted">Choose the accounts used to post student invoices and fee payments.</p>}
      {canManage&&<form onSubmit={event=>void configureAccounts(event)}><div className="grid two"><label className="field-label">Accounts receivable<select name="receivables" required defaultValue={settings?.receivables_account_id??''}><option value="" disabled>Select account</option>{receivables.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label><label className="field-label">Tuition and fee income<select name="income" required defaultValue={settings?.tuition_income_account_id??''}><option value="" disabled>Select account</option>{incomeAccounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label></div><Button type="submit" disabled={busy||!receivables.length||!incomeAccounts.length}>Save account mapping</Button></form>}
    </Card>}

    {canRecord&&<Card><h3>Create a fee structure</h3><form onSubmit={event=>void createStructure(event)}><div className="grid two"><label className="field-label">Financial period<select name="period_id" required defaultValue=""><option value="" disabled>Select period</option>{periods.filter(p=>p.status==='open').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="field-label">Code<input name="code" required maxLength={40}/></label></div><div className="grid two"><label className="field-label">Fee name<input name="name" required maxLength={160}/></label><label className="field-label">Amount (KES)<input name="amount" type="number" min="0.01" step="0.01" required/></label></div><Button type="submit" disabled={busy}>Save fee structure</Button></form>{structures.length>0&&<ul>{structures.map(s=><li key={s.id}>{s.code} · {s.name} — {kes(Number(s.amount))}</li>)}</ul>}</Card>}

    {canRecord&&<Card><h3>Create student invoice</h3>{students.length===0?<EmptyState title="No active students found">Verified and enrolled institutional students will appear here.</EmptyState>:<form onSubmit={event=>void createInvoice(event)}><div className="grid two"><label className="field-label">Student<select name="student_id" required defaultValue=""><option value="" disabled>Select student</option>{students.map(s=><option key={s.user_id} value={s.user_id}>{s.name}</option>)}</select></label><label className="field-label">Financial period<select name="period_id" required defaultValue=""><option value="" disabled>Select period</option>{periods.filter(p=>p.status==='open').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div><label className="field-label">Apply fee structure (optional)<select name="fee_structure" defaultValue="" onChange={event=>{const structure=structures.find(row=>row.id===event.target.value);if(structure){setInvoiceDescription(structure.name);setInvoiceAmount(String(structure.amount));}}}><option value="">Enter a custom invoice</option>{structures.filter(row=>row.active).map(row=><option key={row.id} value={row.id}>{row.code} · {row.name} · {kes(Number(row.amount))}</option>)}</select></label><div className="grid two"><label className="field-label">Invoice number<input name="invoice_number" required maxLength={80}/></label><label className="field-label">Due date<input name="due_date" type="date" required/></label></div><div className="grid two"><label className="field-label">Description<input name="description" value={invoiceDescription} onChange={event=>setInvoiceDescription(event.target.value)} required maxLength={500}/></label><label className="field-label">Amount (KES)<input name="amount" value={invoiceAmount} onChange={event=>setInvoiceAmount(event.target.value)} type="number" min="0.01" step="0.01" required/></label></div><Button type="submit" disabled={busy||!periods.some(p=>p.status==='open')}>Create invoice draft</Button></form>}</Card>}

    {canRecord&&<Card><h3>Record student payment</h3>{outstanding.length===0?<EmptyState title="No outstanding invoices">Issued invoices with a remaining balance will appear here.</EmptyState>:<form onSubmit={event=>void recordPayment(event)}><label className="field-label">Outstanding invoice<select name="invoice_id" required value={selectedInvoice} onChange={event=>setSelectedInvoice(event.target.value)}><option value="">Select invoice</option>{outstanding.map(i=><option key={i.id} value={i.id}>{i.invoice_number} · {students.find(s=>s.user_id===i.student_id)?.name??i.student_id} · Balance {kes(Number(i.subtotal)-Number(i.amount_paid))}</option>)}</select></label>{selected&&<p className="muted">Outstanding balance: {kes(Number(selected.subtotal)-Number(selected.amount_paid))}</p>}<div className="grid two"><label className="field-label">Payment reference<input name="reference" required maxLength={120} placeholder="M-Pesa code / bank reference / receipt"/></label><label className="field-label">Amount (KES)<input name="amount" type="number" min="0.01" max={selected?Number(selected.subtotal)-Number(selected.amount_paid):undefined} step="0.01" required disabled={!selected}/></label></div><div className="grid two"><label className="field-label">Method<select name="method"><option value="mpesa">M-Pesa</option><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="card">Card</option><option value="cheque">Cheque</option><option value="other">Other</option></select></label><label className="field-label">Cash or bank account<select name="cash_account" required defaultValue=""><option value="" disabled>Select account</option>{cashAccounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label></div><label className="field-label">Notes<textarea name="notes" rows={2} maxLength={1000}/></label><Button type="submit" disabled={busy||!selected||!cashAccounts.length}>Record payment</Button></form>}</Card>}

    <Card><div className="section-heading"><h3>Student invoices</h3><div className="button-row"><Button variant="secondary" disabled={!invoices.length} onClick={()=>downloadReportPdf({title:'Institution student invoices',subtitle:'Student fee invoices and balances',headers:['Invoice','Student','Description','Due date','Total','Paid','Balance','Status'],rows:invoices.map(i=>[i.invoice_number,students.find(s=>s.user_id===i.student_id)?.name??i.student_id,i.description,i.due_date,kes(Number(i.subtotal)),kes(Number(i.amount_paid)),kes(Number(i.subtotal)-Number(i.amount_paid)),i.status])})}>Download PDF</Button><Button variant="secondary" disabled={!invoices.length} onClick={()=>downloadReportCsv('institution-student-invoices.csv',['Invoice','Student','Description','Due date','Total','Paid','Balance','Status'],invoices.map(i=>[i.invoice_number,students.find(s=>s.user_id===i.student_id)?.name??i.student_id,i.description,i.due_date,String(i.subtotal),String(i.amount_paid),String(Number(i.subtotal)-Number(i.amount_paid)),i.status]))}>Export CSV</Button></div></div>{loading?<p role="status">Loading fee records…</p>:invoices.length===0?<EmptyState title="No invoices yet">Student invoices will appear here after they are created.</EmptyState>:<div className="table-scroll" role="region" aria-label="Institution fee records table" tabIndex={0}><table><thead><tr><th>Invoice</th><th>Student</th><th>Due</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>{invoices.map(i=><tr key={i.id}><td>{i.invoice_number}</td><td>{students.find(s=>s.user_id===i.student_id)?.name??i.student_id}</td><td>{i.due_date}</td><td>{kes(Number(i.subtotal))}</td><td>{kes(Number(i.amount_paid))}</td><td>{kes(Number(i.subtotal)-Number(i.amount_paid))}</td><td>{i.status.replaceAll('_',' ')}</td><td>{i.status==='draft'&&canRecord?<Button disabled={busy} onClick={()=>void issueInvoice(i.id)}>Issue</Button>:i.journal_id?<small>Journal linked</small>:null}</td></tr>)}</tbody></table></div>}</Card>

    <Card><div className="section-heading"><h3>Payment records and receipts</h3><div className="button-row"><Button variant="secondary" disabled={!payments.length} onClick={()=>downloadReportPdf({title:'Institution payment report',subtitle:'Student payments and receipt references',headers:['Receipt','Student','Reference','Method','Amount','Date','Status'],rows:payments.map(p=>[p.receipt_number,students.find(s=>s.user_id===p.student_id)?.name??p.student_id,p.payment_reference,p.payment_method.replaceAll('_',' '),kes(Number(p.amount)),new Date(p.paid_at).toLocaleDateString(),p.status])})}>Download PDF</Button><Button variant="secondary" disabled={!payments.length} onClick={()=>downloadReportCsv('institution-payment-report.csv',['Receipt','Student','Reference','Method','Amount','Date','Status'],payments.map(p=>[p.receipt_number,students.find(s=>s.user_id===p.student_id)?.name??p.student_id,p.payment_reference,p.payment_method,String(p.amount),new Date(p.paid_at).toLocaleDateString(),p.status]))}>Export CSV</Button></div></div>{payments.length===0?<EmptyState title="No payments recorded">Recorded and verified payments will appear here.</EmptyState>:<div className="table-scroll" role="region" aria-label="Institution fee records table" tabIndex={0}><table><thead><tr><th>Receipt</th><th>Student</th><th>Reference</th><th>Method</th><th>Amount</th><th>Date</th><th>Status</th><th>Receipt</th></tr></thead><tbody>{payments.map(p=><tr key={p.id}><td>{p.receipt_number}</td><td>{students.find(s=>s.user_id===p.student_id)?.name??p.student_id}</td><td>{p.payment_reference}</td><td>{p.payment_method.replaceAll('_',' ')}</td><td>{kes(Number(p.amount))}</td><td>{new Date(p.paid_at).toLocaleDateString()}</td><td>{p.status.replaceAll('_',' ')}</td><td>{p.status==='verified'?<Button variant="secondary" onClick={()=>window.print()}>Print</Button>:p.journal_id?<small>Awaiting journal posting</small>:null}</td></tr>)}</tbody></table></div>}</Card>
  </div>;
}
