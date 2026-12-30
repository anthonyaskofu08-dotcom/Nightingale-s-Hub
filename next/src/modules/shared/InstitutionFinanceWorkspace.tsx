import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { isBalancedJournal } from '../../services/finance/ledgerMath';
import InstitutionFeesWorkspace from './InstitutionFeesWorkspace';
import InstitutionFinanceReports from './InstitutionFinanceReports';
import InstitutionBankReconciliation from './InstitutionBankReconciliation';

type FinancePermission = { institution_id: string; user_id: string; permission: string; institutions: { id: string; name: string } };
type AdminTenant = { id:string; name:string };
type StaffChoice = { user_id:string; identifier:string; name:string };
type Account = { id: string; code: string; name: string; account_type: string; cash_equivalent: boolean; active: boolean };
type AccountBalance = { account_id: string; code: string; name: string; account_type: string; cash_equivalent: boolean; active: boolean; debit_total: number; credit_total: number; net_balance: number };
type Period = { id: string; name: string; starts_on: string; ends_on: string; status: 'open'|'closed' };
type Journal = { id: string; period_id: string; reference: string; description: string; status: 'draft'|'posted'; debit_total: number; credit_total: number; created_by: string; approved_by: string|null; posted_at: string|null; created_at: string };
type Dashboard = { income: number; expenditure: number; cash_and_bank: number; posted_journals: number };
type Tab = 'overview'|'accounts'|'periods'|'journals'|'fees'|'reports'|'reconciliation';

const accountTypes = ['asset','liability','equity','income','expense'] as const;
const money = (value: number) => new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(value || 0));

export default function InstitutionFinanceWorkspace({role}:{role:'student'|'lecturer'|'admin'|'finance'|'global_admin'}) {
  const [permissions,setPermissions]=useState<FinancePermission[]>([]); const [institutionId,setInstitutionId]=useState(''); const [userId,setUserId]=useState('');
  const [adminTenants,setAdminTenants]=useState<AdminTenant[]>([]);const [staffChoices,setStaffChoices]=useState<StaffChoice[]>([]);const [financeGrants,setFinanceGrants]=useState<FinancePermission[]>([]);const [newPermissions,setNewPermissions]=useState<string[]>(['view']);
  const [accounts,setAccounts]=useState<Account[]>([]); const [accountBalances,setAccountBalances]=useState<AccountBalance[]>([]); const [periods,setPeriods]=useState<Period[]>([]); const [journals,setJournals]=useState<Journal[]>([]); const [dashboard,setDashboard]=useState<Dashboard|null>(null);
  const [tab,setTab]=useState<Tab>('overview'); const [loading,setLoading]=useState(true); const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const [notice,setNotice]=useState('');
  const permissionSet=useMemo(()=>new Set(permissions.filter((row)=>row.institution_id===institutionId).map((row)=>row.permission)),[permissions,institutionId]);
  const has=(name:string)=>permissionSet.has(name);

  const reload=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const client=requireSupabase();const {data:auth,error:authError}=await client.auth.getUser();if(authError)throw authError;if(!auth.user)throw new Error('Sign in to access institutional finance.');setUserId(auth.user.id);
      const {data:rows,error:permissionError}=await client.from('institution_finance_permissions').select('institution_id,user_id,permission,institutions(id,name)').eq('user_id',auth.user.id).is('revoked_at',null);if(permissionError)throw permissionError;
      const grants=(rows??[]) as unknown as FinancePermission[];setPermissions(grants);
      const institutions=[...new Map(grants.filter((row)=>row.permission==='view').map((row)=>[row.institution_id,row.institutions])).values()];
      let adminScopes:AdminTenant[]=[];
      if(role==='admin'){const {data:roles,error:roleError}=await client.from('role_assignments').select('institution_id').eq('user_id',auth.user.id).eq('role','institution_admin').eq('status','active').not('institution_id','is',null);if(roleError)throw roleError;const ids=[...new Set((roles??[]).map((row)=>row.institution_id as string))];if(ids.length){const {data:tenants,error:tenantError}=await client.from('institutions').select('id,name').in('id',ids).order('name');if(tenantError)throw tenantError;adminScopes=(tenants??[]) as AdminTenant[];}}setAdminTenants(adminScopes);
      const scopes=institutions.length?institutions:adminScopes;if(!institutionId&&scopes.length)setInstitutionId(scopes[0].id);
      if(institutionId&&!scopes.some((row)=>row.id===institutionId)){setInstitutionId(scopes[0]?.id??'');setAccounts([]);setAccountBalances([]);setPeriods([]);setJournals([]);setDashboard(null);}
    }catch(cause){setError(cause instanceof Error?cause.message:'Finance access could not be loaded.');}
    finally{setLoading(false);}
  },[institutionId,role]);
  useEffect(()=>{void reload();},[reload]);

  const loadInstitution=useCallback(async()=>{
    if(!institutionId||!permissions.some((row)=>row.institution_id===institutionId&&row.permission==='view'))return;const client=requireSupabase();setError('');
    try{
      const [a,p,j,d,b]=await Promise.all([
        client.from('institution_finance_accounts').select('id,code,name,account_type,cash_equivalent,active').eq('institution_id',institutionId).order('code'),
        client.from('institution_finance_periods').select('id,name,starts_on,ends_on,status').eq('institution_id',institutionId).order('starts_on',{ascending:false}),
        client.from('institution_finance_journals').select('id,period_id,reference,description,status,debit_total,credit_total,created_by,approved_by,posted_at,created_at').eq('institution_id',institutionId).order('created_at',{ascending:false}).limit(100),
        client.rpc('get_institution_finance_dashboard',{p_institution_id:institutionId,p_period_id:null}),
        client.rpc('get_institution_finance_account_balances',{p_institution_id:institutionId,p_period_id:null}),
      ]);
      for(const result of [a,p,j,d])if(result.error)throw result.error;
      setAccounts((a.data??[]) as Account[]);setPeriods((p.data??[]) as Period[]);setJournals((j.data??[]) as Journal[]);setDashboard((d.data??null) as Dashboard|null);
      if(b.error){
        if(!['PGRST202','42883'].includes(b.error.code??''))throw b.error;
        const {data:lines,error:lineError}=await client.from('institution_finance_journal_lines')
          .select('account_id,debit,credit,institution_finance_journals!inner(status)')
          .eq('institution_id',institutionId).eq('institution_finance_journals.status','posted');
        if(lineError)throw lineError;
        const totals=new Map<string,{debit:number;credit:number}>();
        for(const line of (lines??[]) as unknown as {account_id:string;debit:number;credit:number}[]){
          const total=totals.get(line.account_id)??{debit:0,credit:0};
          total.debit+=Number(line.debit);total.credit+=Number(line.credit);totals.set(line.account_id,total);
        }
        setAccountBalances(((a.data??[]) as Account[]).map(account=>{
          const total=totals.get(account.id)??{debit:0,credit:0};
          const net=['asset','expense'].includes(account.account_type)?total.debit-total.credit:total.credit-total.debit;
          return {account_id:account.id,code:account.code,name:account.name,account_type:account.account_type,cash_equivalent:account.cash_equivalent,active:account.active,debit_total:total.debit,credit_total:total.credit,net_balance:net};
        }));
      }else setAccountBalances((b.data??[]) as AccountBalance[]);
    }catch(cause){setError(cause instanceof Error?cause.message:'Finance records could not be loaded.');}
  },[institutionId,permissions]);
  useEffect(()=>{void loadInstitution();},[loadInstitution]);

  async function submitAction(event:FormEvent<HTMLFormElement>,action:()=>Promise<void>,success:string){event.preventDefault();const form=event.currentTarget;setBusy(true);setError('');setNotice('');try{await action();setNotice(success);form.reset();await loadInstitution();}catch(cause){setError(cause instanceof Error?cause.message:'Finance operation failed.');}finally{setBusy(false);}}
  async function createAccount(event:FormEvent<HTMLFormElement>){const v=new FormData(event.currentTarget);const kind=String(v.get('type'));await submitAction(event,async()=>{const {error:e}=await requireSupabase().rpc('create_institution_finance_account',{p_institution_id:institutionId,p_code:String(v.get('code')),p_name:String(v.get('name')),p_type:kind,p_cash_equivalent:v.get('cashEquivalent')==='on'});if(e)throw e;},'Chart-of-accounts entry created.');}
  async function createPeriod(event:FormEvent<HTMLFormElement>){const v=new FormData(event.currentTarget);await submitAction(event,async()=>{const {error:e}=await requireSupabase().rpc('create_institution_finance_period',{p_institution_id:institutionId,p_name:String(v.get('name')),p_starts_on:String(v.get('startsOn')),p_ends_on:String(v.get('endsOn'))});if(e)throw e;},'Financial period created.');}
  async function createJournal(event:FormEvent<HTMLFormElement>){const v=new FormData(event.currentTarget);const amount=Number(v.get('amount'));const lines=[{account_id:String(v.get('debitAccount')),debit:amount,credit:0,description:String(v.get('debitDescription')||'Debit')},{account_id:String(v.get('creditAccount')),debit:0,credit:amount,description:String(v.get('creditDescription')||'Credit')}];await submitAction(event,async()=>{if(!isBalancedJournal(lines))throw new Error('Enter a positive, balanced debit and credit.');if(lines[0].account_id===lines[1].account_id)throw new Error('Choose two different accounts.');const {error:e}=await requireSupabase().rpc('create_institution_finance_journal',{p_institution_id:institutionId,p_period_id:String(v.get('periodId')),p_reference:String(v.get('reference')),p_description:String(v.get('description')),p_lines:lines,p_idempotency_key:crypto.randomUUID()});if(e)throw e;},'Balanced journal draft created. It requires approval by a different authorised user before posting.');}
  async function runJournalRpc(id:string,rpc:'approve_institution_finance_journal'|'post_institution_finance_journal'){setBusy(true);setError('');setNotice('');try{const {error:e}=await requireSupabase().rpc(rpc,{p_journal_id:id});if(e)throw e;setNotice(rpc.startsWith('approve')?'Journal approved.':'Journal posted to the ledger.');await loadInstitution();}catch(cause){setError(cause instanceof Error?cause.message:'Journal workflow failed.');}finally{setBusy(false);}}
  async function closePeriod(id:string){setBusy(true);setError('');setNotice('');try{const {error:e}=await requireSupabase().rpc('close_institution_finance_period',{p_period_id:id});if(e)throw e;setNotice('Financial period closed.');await loadInstitution();}catch(cause){setError(cause instanceof Error?cause.message:'Financial period could not be closed.');}finally{setBusy(false);}}
  const tabs: [Tab,string][]=[['overview','Finance Overview'],['fees','Student Fees'],['accounts','Chart of Accounts'],['periods','Financial Periods'],['journals','Journal Entries'],['reconciliation','Bank Reconciliation'],['reports','Financial Reports']];
  return <div className="module-workspace"><Eyebrow>INSTITUTIONAL FINANCE</Eyebrow><div className="section-heading"><div><h1>Finance and Accounting</h1><p className="muted">Institution-scoped double-entry ledger. Platform subscriptions are managed separately.</p></div><Button onClick={()=>void reload()} disabled={loading}>Refresh</Button></div>
    {error&&<p role="alert" className="identity-error">{error}</p>}{notice&&<p role="status" className="identity-success">{notice}</p>}
    {(permissions.some((row)=>row.permission==='view')||adminTenants.length>0)&&<label className="field-label">Institution<select value={institutionId} onChange={(event)=>setInstitutionId(event.target.value)}>{[...new Map([...permissions.filter((row)=>row.permission==='view').map((row)=>[row.institution_id,row.institutions] as const),...adminTenants.map((tenant)=>[tenant.id,tenant] as const)]).values()].map((institution)=><option key={institution.id} value={institution.id}>{institution.name}</option>)}</select></label>}
    {role==='admin'&&adminTenants.some((row)=>row.id===institutionId)&&<Card><h2>Accountant appointments</h2><p>Assign or remove the Accountant appointment in Staff Directory and Responsibilities. School Administrators do not view or change institutional accounts or transactions.</p></Card>}
    {loading?<Card><p role="status">Loading finance permissions…</p></Card>:!permissions.some((row)=>row.permission==='view')?<>{role!=='admin'&&<EmptyState title="Finance access is not assigned">An institution administrator must grant your finance permissions. Global administrator status alone does not grant access.</EmptyState>}</>:<>
      <nav className="button-row" aria-label="Finance sections">{tabs.map(([id,label])=><Button key={id} variant={tab===id?'primary':'secondary'} onClick={()=>setTab(id)}>{label}</Button>)}</nav>
      {tab==='fees'&&<InstitutionFeesWorkspace institutionId={institutionId} accounts={accounts} periods={periods} canRecord={has('record')} canManage={has('manage_access')} onRefresh={loadInstitution}/>}
       {tab==='reconciliation'&&<InstitutionBankReconciliation institutionId={institutionId} accounts={accounts} periods={periods} canReconcile={has('reconcile')}/>}
       {tab==='reports'&&<InstitutionFinanceReports institutionId={institutionId} periods={periods}/>}
       {tab==='overview'&&<><div className="stats"><div className="stat"><small>Ledger income</small><strong>{money(Number(dashboard?.income))}</strong></div><div className="stat"><small>Ledger expenditure</small><strong>{money(Number(dashboard?.expenditure))}</strong></div><div className="stat"><small>Cash and bank accounts</small><strong>{money(Number(dashboard?.cash_and_bank))}</strong></div><div className="stat"><small>Posted journals</small><strong>{dashboard?.posted_journals??0}</strong></div></div><Card><h2>Recent posted transactions</h2>{journals.filter((j)=>j.status==='posted').slice(0,8).length===0?<EmptyState title="No posted ledger activity">Posted account balances will appear after an approved journal is posted.</EmptyState>:journals.filter((j)=>j.status==='posted').slice(0,8).map((j)=><div className="list-row" key={j.id}><div><strong>{j.reference} · {j.description}</strong><small>{new Date(j.posted_at??j.created_at).toLocaleString()}</small></div><strong>{money(Number(j.debit_total))}</strong></div>)}</Card></>}
      {tab==='accounts'&&<><Card><h2>Chart of accounts and balances</h2>{accountBalances.length===0?<EmptyState title="No accounts configured">Institution accounts and their posted balances will appear here.</EmptyState>:<div className="table-scroll" role="region" aria-label="Chart of accounts and balances" tabIndex={0}><table><thead><tr><th>Code</th><th>Account</th><th>Type</th><th>Debit</th><th>Credit</th><th>Balance</th><th>Status</th></tr></thead><tbody>{accountBalances.map((account)=><tr key={account.account_id}><td>{account.code}</td><td>{account.name}{account.cash_equivalent?' · Cash / bank':''}</td><td>{account.account_type}</td><td>{money(Number(account.debit_total))}</td><td>{money(Number(account.credit_total))}</td><td>{money(Number(account.net_balance))}</td><td>{account.active?'Active':'Inactive'}</td></tr>)}</tbody></table></div>}</Card>{has('record')&&<Card><h2>Add account</h2><form onSubmit={(event)=>void createAccount(event)}><div className="grid two"><label className="field-label">Code<input name="code" required maxLength={20}/></label><label className="field-label">Name<input name="name" required maxLength={120}/></label></div><label className="field-label">Type<select name="type">{accountTypes.map((type)=><option key={type}>{type}</option>)}</select></label><label className="list-row"><input type="checkbox" name="cashEquivalent"/>Cash or bank asset</label><Button type="submit" variant="primary" disabled={busy}>Create account</Button></form></Card>}</>}
      {tab==='periods'&&<><Card><h2>Financial periods</h2>{periods.length===0?<EmptyState title="No periods configured">Create a financial period before recording ledger transactions.</EmptyState>:periods.map((period)=><div className="list-row" key={period.id}><div><strong>{period.name}</strong><small>{period.starts_on} — {period.ends_on}</small></div><span>{period.status}</span>{period.status==='open'&&has('reconcile')&&<Button disabled={busy} onClick={()=>void closePeriod(period.id)}>Close period</Button>}</div>)}</Card>{has('record')&&<Card><h2>Create financial period</h2><form onSubmit={(event)=>void createPeriod(event)}><label className="field-label">Period name<input name="name" required maxLength={80} placeholder="FY 2026"/></label><div className="grid two"><label className="field-label">Starts<input name="startsOn" type="date" required/></label><label className="field-label">Ends<input name="endsOn" type="date" required/></label></div><Button type="submit" variant="primary" disabled={busy}>Create period</Button></form></Card>}</>}
      {tab==='journals'&&<>{has('record')&&<Card><h2>Create balanced journal draft</h2>{accounts.filter((a)=>a.active).length<2||periods.filter((p)=>p.status==='open').length===0?<p className="muted">An open financial period and two active accounts are required.</p>:<form onSubmit={(event)=>void createJournal(event)}><div className="grid two"><label className="field-label">Open period<select name="periodId" required>{periods.filter((p)=>p.status==='open').map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="field-label">Reference<input name="reference" required maxLength={100}/></label></div><label className="field-label">Description<input name="description" required maxLength={1000}/></label><label className="field-label">Amount<input name="amount" type="number" required min="0.01" step="0.01"/></label><div className="grid two"><label className="field-label">Debit account<select name="debitAccount">{accounts.filter((a)=>a.active).map((a)=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label><label className="field-label">Credit account<select name="creditAccount">{accounts.filter((a)=>a.active).map((a)=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label></div><div className="grid two"><label className="field-label">Debit line note<input name="debitDescription" maxLength={500}/></label><label className="field-label">Credit line note<input name="creditDescription" maxLength={500}/></label></div><Button type="submit" variant="primary" disabled={busy}>Save draft</Button></form>}</Card>}<Card><h2>Journal register and approvals</h2>{journals.length===0?<EmptyState title="No journal entries">Finance users with record permission can draft balanced entries.</EmptyState>:journals.map((journal)=><div className="list-row" key={journal.id}><div><strong>{journal.reference} · {journal.description}</strong><small>{journal.status} · Debit {money(Number(journal.debit_total))} / Credit {money(Number(journal.credit_total))}</small></div>{journal.status==='draft'&&has('approve')&&journal.created_by!==userId&&!journal.approved_by&&<Button disabled={busy} onClick={()=>void runJournalRpc(journal.id,'approve_institution_finance_journal')}>Approve</Button>}{journal.status==='draft'&&journal.approved_by&&has('post')&&<Button variant="primary" disabled={busy} onClick={()=>void runJournalRpc(journal.id,'post_institution_finance_journal')}>Post</Button>}<span>{journal.status==='posted'?new Date(journal.posted_at??'').toLocaleDateString():journal.approved_by?'Approved':'Approval pending'}</span></div>)}</Card></>}
    </>}
  </div>;
}
