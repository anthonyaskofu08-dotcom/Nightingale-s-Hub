import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { downloadReportPdf } from '../../services/reports/download';

type Period={id:string;name:string};
type TrialRow={account_id:string;code:string;name:string;account_type:string;debit_total:number;credit_total:number;net_balance:number};
type AgingRow={invoice_id:string;invoice_number:string;student_id:string;student_name:string;due_date:string;balance:number;days_overdue:number;aging_bucket:string};
const kes=(amount:number)=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(amount||0));

export default function InstitutionFinanceReports({institutionId,periods}:{institutionId:string;periods:Period[]}){
  const [periodId,setPeriodId]=useState('');
  const [trial,setTrial]=useState<TrialRow[]>([]);
  const [aging,setAging]=useState<AgingRow[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const load=useCallback(async()=>{
    if(!institutionId||!periodId)return;
    setLoading(true);setError('');
    try{
      const client=requireSupabase();
      const [t,a]=await Promise.all([
        client.rpc('get_institution_finance_trial_balance',{p_institution_id:institutionId,p_period_id:periodId}),
        client.rpc('get_institution_fee_aging',{p_institution_id:institutionId}),
      ]);
      if(t.error)throw t.error;if(a.error)throw a.error;
      const trialRows=(t.data??[]) as TrialRow[];const agingRows=(a.data??[]) as AgingRow[];
      setTrial(trialRows);setAging(agingRows);
    }catch(cause){setError(cause instanceof Error?cause.message:'Financial reports could not be loaded.');}
    finally{setLoading(false);}
  },[institutionId,periodId]);
  useEffect(()=>{if(!periodId&&periods.length)setPeriodId(periods.find(p=>p.name.toLowerCase().includes('current'))?.id??periods[0].id);},[periodId,periods]);
  useEffect(()=>{void load();},[load]);
  const exportCsv=(filename:string,rows:string[][])=>{
    const csv=rows.map(row=>row.map(value=>`"${String(value).replaceAll('"','""')}"`).join(',')).join('\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download=filename;link.click();URL.revokeObjectURL(url);
  };
  const debit=trial.reduce((sum,row)=>sum+Number(row.debit_total),0);
  const credit=trial.reduce((sum,row)=>sum+Number(row.credit_total),0);
  const bucketTotals=aging.reduce((totals,row)=>{totals[row.aging_bucket]=(totals[row.aging_bucket]??0)+Number(row.balance);return totals;},{} as Record<string,number>);
  return <div className="finance-reports-workspace">
    <div className="section-heading"><div><h2>Financial reports</h2><p className="muted">Institution-scoped reports based on posted ledger entries and outstanding invoices.</p></div><Button variant="secondary" onClick={()=>void load()} disabled={loading}>Refresh reports</Button></div>
    <label className="field-label">Financial period<select value={periodId} onChange={event=>setPeriodId(event.target.value)}><option value="">Select period</option>{periods.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    {error&&<p role="alert" className="identity-error">{error}</p>}
    <Card><div className="section-heading"><h3>Trial balance</h3><Button variant="secondary" disabled={!trial.length} onClick={()=>exportCsv('nightingale-trial-balance.csv',[['Code','Account','Type','Debit','Credit','Net balance'],...trial.map(r=>[r.code,r.name,r.account_type,String(r.debit_total),String(r.credit_total),String(r.net_balance)])])}>Export CSV</Button><Button variant="secondary" disabled={!trial.length} onClick={()=>downloadReportPdf({title:'Trial balance',subtitle:'Selected financial period',headers:['Code','Account','Type','Debit','Credit','Net balance'],rows:trial.map(r=>[r.code,r.name,r.account_type,kes(Number(r.debit_total)),kes(Number(r.credit_total)),kes(Number(r.net_balance))])})}>Download PDF</Button></div>
      {loading?<p role="status">Loading reports…</p>:!periodId?<EmptyState title="Choose a financial period">Select a period to generate its trial balance.</EmptyState>:trial.length===0?<EmptyState title="No account activity">No active accounts or posted transactions were found.</EmptyState>:<><div className="stats"><div className="stat"><small>Total debits</small><strong>{kes(debit)}</strong></div><div className="stat"><small>Total credits</small><strong>{kes(credit)}</strong></div><div className="stat"><small>Difference</small><strong>{kes(debit-credit)}</strong></div></div><div className="table-scroll" role="region" aria-label="Trial balance table" tabIndex={0}><table><thead><tr><th>Code</th><th>Account</th><th>Type</th><th>Debit</th><th>Credit</th><th>Balance</th></tr></thead><tbody>{trial.map(r=><tr key={r.account_id}><td>{r.code}</td><td>{r.name}</td><td>{r.account_type}</td><td>{kes(Number(r.debit_total))}</td><td>{kes(Number(r.credit_total))}</td><td>{kes(Number(r.net_balance))}</td></tr>)}</tbody></table></div></>}
    </Card>
    <Card><div className="section-heading"><h3>Outstanding fee ageing</h3><Button variant="secondary" disabled={!aging.length} onClick={()=>downloadReportPdf({title:'Outstanding fee ageing',subtitle:'Institution fee arrears report',headers:['Invoice','Student','Due date','Balance','Days overdue','Ageing'],rows:aging.map(r=>[r.invoice_number,r.student_name,r.due_date,kes(Number(r.balance)),String(r.days_overdue),r.aging_bucket])})}>Download PDF</Button><Button variant="secondary" disabled={!aging.length} onClick={()=>exportCsv('nightingale-fee-ageing.csv',[['Invoice','Student','Due date','Balance','Days overdue','Ageing'],...aging.map(r=>[r.invoice_number,r.student_name,r.due_date,String(r.balance),String(r.days_overdue),r.aging_bucket])])}>Export CSV</Button></div>
      {aging.length===0?<EmptyState title="No outstanding invoices">There are no issued invoices with an unpaid balance.</EmptyState>:<><div className="stats">{Object.entries(bucketTotals).map(([bucket,amount])=><div className="stat" key={bucket}><small>{bucket}</small><strong>{kes(amount)}</strong></div>)}</div><div className="table-scroll" role="region" aria-label="Outstanding fee ageing table" tabIndex={0}><table><thead><tr><th>Invoice</th><th>Student</th><th>Due date</th><th>Balance</th><th>Days overdue</th><th>Ageing</th></tr></thead><tbody>{aging.map(r=><tr key={r.invoice_id}><td>{r.invoice_number}</td><td>{r.student_name}</td><td>{r.due_date}</td><td>{kes(Number(r.balance))}</td><td>{r.days_overdue}</td><td>{r.aging_bucket}</td></tr>)}</tbody></table></div></>}
    </Card>
  </div>;
}
