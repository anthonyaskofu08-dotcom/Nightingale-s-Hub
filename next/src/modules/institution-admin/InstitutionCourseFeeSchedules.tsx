import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Portal } from '../../data/models';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import '../../styles/institution-course-fee-schedules.css';

type Institution = { id: string; name: string };
type Offering = { id: string; programme_id: string; programmes: { name: string } | { name: string }[] | null };
type AcademicTerm = { id: string; academic_year: string; semester: string };
type Schedule = { id: string; institution_id: string; programme_offering_id: string; programme_id: string; title: string; status: 'draft'|'published'|'archived'; version: number; updated_at: string };
type Semester = { id: string; academic_term_id: string; year_of_study: number; display_order: number };
type FeeItem = { id: string; code: string; name: string; display_order: number };
type Amount = { semester_id: string; item_id: string; amount: number };
type DraftSemester = { academic_term_id: string; year_of_study: number; display_order: number };
type DraftItem = { code: string; name: string; display_order: number; amounts: Record<string, number> };
const money = (v:number) => new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(v||0));
const programmeName = (o:Offering|undefined) => { const p=o?.programmes; return (Array.isArray(p)?p[0]?.name:p?.name)??'Programme'; };

export default function InstitutionCourseFeeSchedules({portal,staffAccessProfiles=[]}:{portal:Portal;staffAccessProfiles?:string[]}) {
  const canManage=portal==='finance'||staffAccessProfiles.includes('finance_officer');
  const [institutions,setInstitutions]=useState<Institution[]>([]),[institutionId,setInstitutionId]=useState('');
  const [offerings,setOfferings]=useState<Offering[]>([]),[terms,setTerms]=useState<AcademicTerm[]>([]);
  const [schedules,setSchedules]=useState<Schedule[]>([]),[selectedId,setSelectedId]=useState('');
  const [title,setTitle]=useState(''),[offeringId,setOfferingId]=useState('');
  const [semesters,setSemesters]=useState<DraftSemester[]>([]),[items,setItems]=useState<DraftItem[]>([]);
  const [termToAdd,setTermToAdd]=useState(''),[yearToAdd,setYearToAdd]=useState(1);
  const [newCode,setNewCode]=useState(''),[newName,setNewName]=useState('');
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [audit,setAudit]=useState<{action:string;actor_id:string;created_at:string}[]>([]);
  const selected=schedules.find(s=>s.id===selectedId);
  const offeringMap=useMemo(()=>new Map(offerings.map(o=>[o.id,o])),[offerings]);
  const termMap=useMemo(()=>new Map(terms.map(t=>[t.id,t])),[terms]);
  const ordered=[...semesters].sort((a,b)=>a.year_of_study-b.year_of_study||(termMap.get(a.academic_term_id)?.academic_year??'').localeCompare(termMap.get(b.academic_term_id)?.academic_year??'')||(termMap.get(a.academic_term_id)?.semester??'').localeCompare(termMap.get(b.academic_term_id)?.semester??''));
  const termLabel=(id:string)=>{const t=termMap.get(id);return t?t.academic_year+' · '+t.semester:'Semester';};
  const amount=(item:DraftItem,id:string)=>Number(item.amounts[id]??0);
  const semesterTotal=(id:string)=>items.reduce((sum,item)=>sum+amount(item,id),0);
  const years=[...new Set(ordered.map(s=>s.year_of_study))].sort((a,b)=>a-b);
  const yearTotal=(year:number)=>ordered.filter(s=>s.year_of_study===year).reduce((sum,s)=>sum+semesterTotal(s.academic_term_id),0);
  const courseTotal=ordered.reduce((sum,s)=>sum+semesterTotal(s.academic_term_id),0);

  const loadDetail=useCallback(async(id:string)=>{
    if(!id){setSemesters([]);setItems([]);return;}
    const c=requireSupabase();
    const [s,i,a,h]=await Promise.all([
      c.from('institution_course_fee_semesters').select('id,academic_term_id,year_of_study,display_order').eq('schedule_id',id).order('year_of_study').order('display_order'),
      c.from('institution_course_fee_items').select('id,code,name,display_order').eq('schedule_id',id).order('display_order'),
      c.from('institution_course_fee_amounts').select('semester_id,item_id,amount').eq('schedule_id',id),
      c.from('institution_course_fee_audit').select('action,actor_id,created_at').eq('schedule_id',id).order('created_at',{ascending:false}).limit(20)
    ]);
    for(const r of [s,i,a,h])if(r.error)throw r.error;
    setAudit((h.data??[]) as {action:string;actor_id:string;created_at:string}[]);
    const ss=(s.data??[]) as Semester[],ii=(i.data??[]) as FeeItem[],aa=(a.data??[]) as Amount[];
    setSemesters(ss.map(({academic_term_id,year_of_study,display_order})=>({academic_term_id,year_of_study,display_order})));
    setItems(ii.map(item=>({code:item.code,name:item.name,display_order:item.display_order,amounts:Object.fromEntries(aa.filter(x=>x.item_id===item.id).map(x=>[ss.find(y=>y.id===x.semester_id)?.academic_term_id??'',Number(x.amount)]).filter(x=>Boolean(x[0])))})));
  },[]);

  const reload=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const c=requireSupabase(),{data:auth,error:ae}=await c.auth.getUser();if(ae)throw ae;if(!auth.user)throw new Error('Sign in to view school fee structures.');
      const {data:m,error:me}=await c.from('institution_memberships').select('institution_id,institutions(id,name)').eq('user_id',auth.user.id).eq('status','active');if(me)throw me;
      const list=(m??[]).map(row=>{const x=row.institutions as unknown as Institution|Institution[]|null;return Array.isArray(x)?x[0]:x;}).filter((x):x is Institution=>Boolean(x?.id));
      setInstitutions(list);
      const iid=institutionId&&list.some(x=>x.id===institutionId)?institutionId:list[0]?.id??'';
      if(iid!==institutionId)setInstitutionId(iid);
      if(!iid){setSchedules([]);setOfferings([]);setTerms([]);setSelectedId('');return;}
      const [o,t,f]=await Promise.all([
        c.from('institution_programme_offerings').select('id,programme_id,programmes(name)').eq('institution_id',iid).eq('status','active').order('created_at'),
        c.from('institution_academic_terms').select('id,academic_year,semester').eq('institution_id',iid).order('academic_year').order('semester'),
        c.from('institution_course_fee_schedules').select('id,institution_id,programme_offering_id,programme_id,title,status,version,updated_at').eq('institution_id',iid).order('updated_at',{ascending:false})
      ]);
      for(const r of [o,t,f])if(r.error)throw r.error;
      setOfferings((o.data??[]) as unknown as Offering[]);setTerms((t.data??[]) as AcademicTerm[]);
      const fs=(f.data??[]) as Schedule[];setSchedules(fs);
      const keep=fs[0]?.id??'';
      setSelectedId(keep);
    }catch(e){setError(e instanceof Error?e.message:'Fee structures could not be loaded.');}
    finally{setLoading(false);}
  },[institutionId]);
  useEffect(()=>{void reload();},[reload]);
  useEffect(()=>{
    const row=schedules.find(item=>item.id===selectedId);
    if(!row){if(!selectedId){setSemesters([]);setItems([]);}return;}
    setTitle(row.title);setOfferingId(row.programme_offering_id);
    void loadDetail(row.id).catch(cause=>setError(cause instanceof Error?cause.message:'Schedule details could not be loaded.'));
  },[selectedId,schedules,loadDetail]);

  const chooseSchedule=(id:string)=>{setSelectedId(id);setError('');setNotice('');};
  const startNew=()=>{
    setSelectedId('');setTitle('');setOfferingId(availableOfferings[0]?.id??'');setSemesters([]);setItems([]);setError('');setNotice('');
  };
  const addSemester=()=>{
    if(termToAdd&&!semesters.some(x=>x.academic_term_id===termToAdd)){
      setSemesters(current=>[...current,{academic_term_id:termToAdd,year_of_study:yearToAdd,display_order:current.length+1}]);setTermToAdd('');
    }
  };
  const removeSemester=(termId:string)=>{setSemesters(current=>current.filter(x=>x.academic_term_id!==termId));setItems(current=>current.map(item=>{const amounts={...item.amounts};delete amounts[termId];return {...item,amounts};}));};
  const updateItem=(index:number,key:'code'|'name',value:string)=>setItems(current=>current.map((item,i)=>i===index?{...item,[key]:key==='code'?value.toUpperCase():value}:item));
  const availableOfferings=offerings.filter(o=>selectedId||!schedules.some(s=>s.programme_offering_id===o.id));
  const addItem=()=>{
    if(newCode.trim().length<2||newName.trim().length<2)return;
    setItems(current=>[...current,{code:newCode.trim().toUpperCase(),name:newName.trim(),display_order:current.length+1,amounts:{}}]);setNewCode('');setNewName('');
  };
  const updateAmount=(index:number,termId:string,value:string)=>{
    const v=value===''?0:Number(value);
    setItems(current=>current.map((item,i)=>i===index?{...item,amounts:{...item.amounts,[termId]:v}}:item));
  };
  const save=async(publish:boolean)=>{
    setBusy(true);setError('');setNotice('');
    try{
      if(!institutionId||!offeringId||title.trim().length<2)throw new Error('Choose a programme and enter a fee structure title.');
      if(!semesters.length||!items.length)throw new Error('Add at least one semester and one fee item.');
      if(items.some(x=>!x.code.trim()||!x.name.trim()||Object.values(x.amounts).some(v=>!Number.isFinite(v)||v<0)))throw new Error('Check all fee item names, codes and amounts.');
      if(new Set(items.map(x=>x.code.trim().toUpperCase())).size!==items.length)throw new Error('Each fee item must have a unique code.');
      const {data,error:e}=await requireSupabase().rpc('save_institution_course_fee_schedule',{p_institution_id:institutionId,p_schedule_id:selectedId||null,p_programme_offering_id:offeringId,p_title:title,p_semesters:semesters,p_items:items,p_publish:publish});
      if(e)throw e;
      const id=String(data);setSelectedId(id);setNotice(publish?'Fee structure published.':'Fee structure saved as a draft.');
      const {data:fs,error:fe}=await requireSupabase().from('institution_course_fee_schedules').select('id,institution_id,programme_offering_id,programme_id,title,status,version,updated_at').eq('institution_id',institutionId).order('updated_at',{ascending:false});
      if(fe)throw fe;setSchedules((fs??[]) as Schedule[]);await loadDetail(id);
    }catch(e){setError(e instanceof Error?e.message:'Fee structure could not be saved.');}
    finally{setBusy(false);}
  };

  return <div className="module-workspace fee-schedule-print">
    <Eyebrow>INSTITUTIONAL ACADEMICS · FEES</Eyebrow>
    <div className="section-heading"><div><h1>School Fee Structure</h1><p className="muted">{institutions.find(x=>x.id===institutionId)?.name??'Institution'} · Programme fees by academic year and semester.</p></div><Button variant="secondary" onClick={()=>window.print()}>Print</Button></div>
    {error&&<p className="identity-error" role="alert">{error}</p>}{notice&&<p className="identity-success" role="status">{notice}</p>}
    {institutions.length>1&&<label className="field-label">Institution<select value={institutionId} onChange={e=>{setInstitutionId(e.target.value);setSelectedId('');}}>{institutions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
    {loading?<Card><p role="status">Loading fee structures…</p></Card>:!institutionId?<EmptyState title="Institution membership not found">Your institution must activate your account before fee schedules are available.</EmptyState>:<>
      <div className="section-heading"><h2>Available programmes</h2>{canManage&&availableOfferings.length>0&&<Button onClick={startNew}>New fee structure</Button>}</div>
      {schedules.length>0&&<label className="field-label">Fee structure<select value={selectedId} onChange={e=>void chooseSchedule(e.target.value)}>{schedules.map(s=><option key={s.id} value={s.id}>{programmeName(offeringMap.get(s.programme_offering_id))} · {s.title} · {s.status}</option>)}</select></label>}
      {!schedules.length&&!canManage&&<EmptyState title="No published fee structures">Published programme fee schedules will appear here.</EmptyState>}
      {canManage&&<div className="fee-schedule-editor"><Card>
        <div className="section-heading"><h2>{selectedId?'Maintain fee structure':'Create fee structure'}</h2>{selected&&<span>Version {selected.version}</span>}</div>
        <label className="field-label">Programme<select value={offeringId} disabled={Boolean(selectedId)} onChange={e=>setOfferingId(e.target.value)}><option value="">Choose programme</option>{availableOfferings.map(o=><option key={o.id} value={o.id}>{programmeName(o)}</option>)}</select></label>
        <label className="field-label">Fee structure title<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={160} placeholder="e.g. Diploma in Nursing fee structure"/></label>
        <h3>Academic semesters</h3>
        <div className="grid two"><label className="field-label">Academic term<select value={termToAdd} onChange={e=>setTermToAdd(e.target.value)}><option value="">Choose academic term</option>{terms.filter(t=>!semesters.some(s=>s.academic_term_id===t.id)).map(t=><option key={t.id} value={t.id}>{t.academic_year} · {t.semester}</option>)}</select></label><label className="field-label">Course year<select value={yearToAdd} onChange={e=>setYearToAdd(Number(e.target.value))}>{Array.from({length:10},(_,i)=>i+1).map(y=><option key={y} value={y}>Year {y}</option>)}</select></label></div>
        <Button variant="secondary" onClick={addSemester} disabled={!termToAdd}>Add semester</Button>
        {semesters.length>0&&<div className="list-row">{ordered.map(s=><span key={s.academic_term_id}>{termLabel(s.academic_term_id)} · Year {s.year_of_study} <button type="button" className="text-button" onClick={()=>removeSemester(s.academic_term_id)}>Remove</button></span>)}</div>}
        <h3>Fee items and semester amounts</h3>
        <div className="grid two"><label className="field-label">Fee code<input value={newCode} onChange={e=>setNewCode(e.target.value)} maxLength={40} placeholder="TUITION"/></label><label className="field-label">Fee item<input value={newName} onChange={e=>setNewName(e.target.value)} maxLength={160} placeholder="Tuition fees"/></label></div>
        <Button variant="secondary" onClick={addItem}>Add fee item</Button>
        {items.length>0&&<div className="table-scroll" role="region" aria-label="Editable course fee matrix" tabIndex={0}><table><thead><tr><th>Fee item</th>{ordered.map(s=><th key={s.academic_term_id}>{termLabel(s.academic_term_id)}<small>Year {s.year_of_study}</small></th>)}</tr></thead><tbody>{items.map((item,index)=><tr key={item.code}><td><label className="field-label">Code<input value={item.code} maxLength={40} onChange={e=>updateItem(index,'code',e.target.value)}/></label><label className="field-label">Fee item<input value={item.name} maxLength={160} onChange={e=>updateItem(index,'name',e.target.value)}/></label><button type="button" className="text-button" onClick={()=>setItems(current=>current.filter((_,i)=>i!==index))}>Remove</button></td>{ordered.map(s=><td key={s.academic_term_id}><input aria-label={item.name+' '+termLabel(s.academic_term_id)+' amount'} type="number" min="0" step="0.01" value={item.amounts[s.academic_term_id]??''} onChange={e=>updateAmount(index,s.academic_term_id,e.target.value)} placeholder="0.00"/></td>)}</tr>)}</tbody><tfoot><tr><th>Semester total</th>{ordered.map(s=><th key={s.academic_term_id}>{money(semesterTotal(s.academic_term_id))}</th>)}</tr></tfoot></table></div>}
        <div className="stats"><div className="stat"><small>Whole course total</small><strong>{money(courseTotal)}</strong></div>{years.map(y=><div className="stat" key={y}><small>Year {y} total</small><strong>{money(yearTotal(y))}</strong></div>)}</div>
        <div className="button-row"><Button variant="secondary" disabled={busy} onClick={()=>void save(false)}>{busy?'Saving…':'Save draft'}</Button><Button variant="primary" disabled={busy} onClick={()=>void save(true)}>{busy?'Saving…':'Publish fee structure'}</Button></div>
      </Card></div>}
      {selected&&<Card><div className="section-heading"><div><h2>{selected.title}</h2><p className="muted">{institutions.find(x=>x.id===institutionId)?.name??'Institution'} · {programmeName(offeringMap.get(selected.programme_offering_id))} · Version {selected.version}</p></div><span>{selected.status==='published'?'Published':'Draft preview'}</span></div>
        <div className="table-scroll" role="region" aria-label="Published course fee structure" tabIndex={0}><table><thead><tr><th>Fee item</th>{ordered.map(s=><th key={s.academic_term_id}>{termLabel(s.academic_term_id)}<small>Year {s.year_of_study}</small></th>)}</tr></thead><tbody>{items.map(item=><tr key={item.code}><td>{item.name}</td>{ordered.map(s=><td key={s.academic_term_id}>{money(amount(item,s.academic_term_id))}</td>)}</tr>)}</tbody><tfoot><tr><th>Semester total</th>{ordered.map(s=><th key={s.academic_term_id}>{money(semesterTotal(s.academic_term_id))}</th>)}</tr><tr><th colSpan={ordered.length+1}>Academic year totals</th></tr>{years.map(y=><tr key={y}><th colSpan={ordered.length+1}>Year {y}: {money(yearTotal(y))}</th></tr>)}<tr><th colSpan={ordered.length}>Whole course total</th><th>{money(courseTotal)}</th></tr></tfoot></table></div>
      </Card>}
      {canManage&&selected&&<Card><h2>Change history</h2>{audit.length===0?<p className="muted">No schedule changes recorded.</p>:audit.map((entry,index)=><div className="list-row" key={entry.created_at+index}><div><strong>{entry.action.replace('_',' ')}</strong><small>{new Date(entry.created_at).toLocaleString()} · {entry.actor_id}</small></div></div>)}</Card>}
      {canManage&&selected&&<Card><h2>Publication status</h2><p>{selected.status==='published'?'Published. Saving changes creates a new draft version until republished.':selected.status==='draft'?'Draft. Students and authorised staff cannot see it until published.':'Archived fee schedule.'}</p></Card>}
    </>}
  </div>;
}
