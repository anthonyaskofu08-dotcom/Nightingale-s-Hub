import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Account={id:string;code:string;name:string;account_type:string;cash_equivalent:boolean;active:boolean};
type Period={id:string;name:string;starts_on?:string;ends_on?:string};
type Statement={id:string;account_id:string;period_id:string;statement_date:string;opening_balance:number;closing_balance:number;status:string};
type StatementLine={id:string;transaction_date:string;reference:string;description:string;amount:number;matched_journal_line_id:string|null};
type LedgerLine={id:string;journal_id:string;debit:number;credit:number;description:string;reference:string;posted_at:string};
const kes=(amount:number)=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(amount||0));

export default function InstitutionBankReconciliation({institutionId,accounts,periods,canReconcile}:{institutionId:string;accounts:Account[];periods:Period[];canReconcile:boolean}){
  const [statements,setStatements]=useState<Statement[]>([]);
  const [lines,setLines]=useState<StatementLine[]>([]);
  const [ledgerLines,setLedgerLines]=useState<LedgerLine[]>([]);
  const [selectedId,setSelectedId]=useState('');
  const [selectedAccount,setSelectedAccount]=useState('');
  const [selectedPeriod,setSelectedPeriod]=useState('');
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const selected=statements.find(row=>row.id===selectedId);
  const load=useCallback(async()=>{
    if(!institutionId)return;
    setLoading(true);setError('');
    try{
      const client=requireSupabase();
      const {data,error:e}=await client.from('institution_finance_bank_statements')
        .select('id,account_id,period_id,statement_date,opening_balance,closing_balance,status')
        .eq('institution_id',institutionId).order('statement_date',{ascending:false});
      if(e)throw e;
      const rows=(data??[]) as Statement[];setStatements(rows);
      if(!selectedId&&rows.length)setSelectedId(rows[0].id);
      if(selectedId&&!rows.some(row=>row.id===selectedId))setSelectedId(rows[0]?.id??'');
    }catch(cause){setError(cause instanceof Error?cause.message:'Bank statements could not be loaded.');}
    finally{setLoading(false);}
  },[institutionId,selectedId]);
  useEffect(()=>{void load();},[load]);

  const loadDetails=useCallback(async()=>{
    if(!selected)return;
    setError('');
    try{
      const client=requireSupabase();
      const [statementLines,journals]=await Promise.all([
        client.from('institution_finance_bank_statement_lines').select('id,transaction_date,reference,description,amount,matched_journal_line_id').eq('statement_id',selected.id).order('transaction_date'),
        client.from('institution_finance_journals').select('id,reference,posted_at').eq('institution_id',institutionId).eq('period_id',selected.period_id).eq('status','posted').order('posted_at'),
      ]);
      if(statementLines.error)throw statementLines.error;if(journals.error)throw journals.error;
      setLines((statementLines.data??[]) as StatementLine[]);
      const journalRows=journals.data??[];
      const ids=journalRows.map(row=>row.id);
      if(ids.length){
        const {data,error:lineError}=await client.from('institution_finance_journal_lines')
          .select('id,journal_id,debit,credit,description').eq('institution_id',institutionId).eq('account_id',selected.account_id).in('journal_id',ids);
        if(lineError)throw lineError;
        const journalMap=new Map(journalRows.map(row=>[row.id,row]));
        setLedgerLines((lineError?[]:(data??[])).map(row=>({id:row.id,journal_id:row.journal_id,debit:Number(row.debit),credit:Number(row.credit),description:row.description,reference:String(journalMap.get(row.journal_id)?.reference??''),posted_at:String(journalMap.get(row.journal_id)?.posted_at??'')})));
      }else setLedgerLines([]);
    }catch(cause){setError(cause instanceof Error?cause.message:'Reconciliation details could not be loaded.');}
  },[selected,institutionId]);
  useEffect(()=>{void loadDetails();},[loadDetails]);

  async function createStatement(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const form=event.currentTarget;const v=new FormData(form);setBusy(true);setError('');setNotice('');
    try{
      const {data,error:e}=await requireSupabase().rpc('create_institution_bank_statement',{
        p_institution_id:institutionId,p_account_id:String(v.get('account_id')),p_period_id:String(v.get('period_id')),
        p_statement_date:String(v.get('statement_date')),p_opening_balance:Number(v.get('opening_balance')),p_closing_balance:Number(v.get('closing_balance')),
      });if(e)throw e;form.reset();setSelectedId(String(data));setNotice('Bank statement created. Add its statement lines and match them to posted ledger entries.');await load();
    }catch(cause){setError(cause instanceof Error?cause.message:'Bank statement could not be created.');}
    finally{setBusy(false);}
  }

  async function addLine(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!selected)return;const form=event.currentTarget;const v=new FormData(form);setBusy(true);setError('');setNotice('');
    try{
      const {error:e}=await requireSupabase().rpc('add_institution_bank_statement_line',{
        p_statement_id:selected.id,p_transaction_date:String(v.get('transaction_date')),p_reference:String(v.get('reference')),
        p_description:String(v.get('description')),p_amount:Number(v.get('amount')),
      });if(e)throw e;form.reset();setNotice('Statement line added.');await loadDetails();
    }catch(cause){setError(cause instanceof Error?cause.message:'Statement line could not be added.');}
    finally{setBusy(false);}
  }

  async function matchLine(lineId:string,journalLineId:string){
    setBusy(true);setError('');setNotice('');
    try{const {error:e}=await requireSupabase().rpc('match_institution_bank_statement_line',{p_line_id:lineId,p_journal_line_id:journalLineId});if(e)throw e;setNotice('Statement line matched.');await loadDetails();}
    catch(cause){setError(cause instanceof Error?cause.message:'Statement line could not be matched.');}
    finally{setBusy(false);}
  }

  async function finalize(){
    if(!selected)return;setBusy(true);setError('');setNotice('');
    try{const {error:e}=await requireSupabase().rpc('finalize_institution_bank_reconciliation',{p_statement_id:selected.id});if(e)throw e;setNotice('Bank statement reconciled and locked.');await load();await loadDetails();}
    catch(cause){setError(cause instanceof Error?cause.message:'The statement does not yet reconcile.');}
    finally{setBusy(false);}
  }

  const cashAccounts=accounts.filter(a=>a.active&&a.account_type==='asset'&&a.cash_equivalent);
  return <div className="bank-reconciliation-workspace">
    <div className="section-heading"><div><h2>Bank reconciliation</h2><p className="muted">Match bank statement transactions to posted cash and bank ledger entries.</p></div><Button variant="secondary" onClick={()=>void load()} disabled={loading}>Refresh</Button></div>
    {error&&<p role="alert" className="identity-error">{error}</p>}{notice&&<p role="status" className="identity-success">{notice}</p>}
    {canReconcile&&<Card><h3>Start a bank statement</h3><form onSubmit={event=>void createStatement(event)}><div className="grid two"><label className="field-label">Bank or cash account<select name="account_id" required defaultValue=""><option value="" disabled>Select account</option>{cashAccounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label><label className="field-label">Financial period<select name="period_id" required defaultValue=""><option value="" disabled>Select period</option>{periods.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div><div className="grid three"><label className="field-label">Statement date<input name="statement_date" type="date" required/></label><label className="field-label">Opening balance<input name="opening_balance" type="number" step="0.01" required/></label><label className="field-label">Closing balance<input name="closing_balance" type="number" step="0.01" required/></label></div><Button type="submit" disabled={busy||!cashAccounts.length}>Create statement</Button></form></Card>}
    <Card><h3>Bank statements</h3>{loading?<p role="status">Loading statements…</p>:statements.length===0?<EmptyState title="No bank statements">Create a statement to begin reconciliation.</EmptyState>:<label className="field-label">Select statement<select value={selectedId} onChange={event=>setSelectedId(event.target.value)}>{statements.map(s=><option key={s.id} value={s.id}>{s.statement_date} · {accounts.find(a=>a.id===s.account_id)?.name??s.account_id} · {s.status}</option>)}</select></label>}</Card>
    {selected&&<Card><div className="section-heading"><div><h3>Statement details</h3><p className="muted">Opening {kes(Number(selected.opening_balance))} · Closing {kes(Number(selected.closing_balance))} · {selected.status}</p></div>{selected.status==='draft'&&canReconcile&&<Button disabled={busy||lines.length===0||lines.some(l=>!l.matched_journal_line_id)} onClick={()=>void finalize()}>Complete reconciliation</Button>}</div>
      {selected.status==='draft'&&canReconcile&&<form onSubmit={event=>void addLine(event)}><div className="grid three"><label className="field-label">Transaction date<input name="transaction_date" type="date" required/></label><label className="field-label">Reference<input name="reference" maxLength={120}/></label><label className="field-label">Amount (KES)<input name="amount" type="number" step="0.01" required placeholder="Positive deposit; negative withdrawal"/></label></div><label className="field-label">Description<input name="description" required maxLength={500}/></label><Button type="submit" disabled={busy}>Add statement line</Button></form>}
      {lines.length===0?<EmptyState title="No statement lines">Add the transactions shown on the bank statement.</EmptyState>:<div className="table-scroll"><table><thead><tr><th>Date</th><th>Reference</th><th>Description</th><th>Amount</th><th>Ledger match</th></tr></thead><tbody>{lines.map(line=><tr key={line.id}><td>{line.transaction_date}</td><td>{line.reference}</td><td>{line.description}</td><td>{kes(Number(line.amount))}</td><td>{line.matched_journal_line_id?'Matched':selected.status==='draft'&&canReconcile?<select defaultValue="" disabled={busy} onChange={event=>{if(event.target.value)void matchLine(line.id,event.target.value);}}><option value="">Choose posted entry</option>{ledgerLines.filter(l=>Math.round((l.debit-l.credit)*100)===Math.round(Number(line.amount)*100)&&!lines.some(other=>other.matched_journal_line_id===l.id)).map(l=><option key={l.id} value={l.id}>{l.reference} · {l.description} · {kes(l.debit-l.credit)}</option>)}</select>:'Unmatched'}</td></tr>)}</tbody></table></div>}
    </Card>}
  </div>;
}
