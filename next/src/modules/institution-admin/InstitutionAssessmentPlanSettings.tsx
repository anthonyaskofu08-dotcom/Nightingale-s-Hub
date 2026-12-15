import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Offering = {
  id: string;
  academic_unit_id: string;
  programmes: { name: string } | { name: string }[] | null;
  academic_units: { code: string; name: string } | { code: string; name: string }[] | null;
  institution_academic_terms: { academic_year: string; semester: string } | { academic_year: string; semester: string }[] | null;
  year_of_study: number;
  class_name: string | null;
};
type ComponentDraft = { component_name: string; component_type: 'cat'|'practical'|'examination'|'other'; weighting_percentage: string; maximum_marks: string; is_required: boolean };
const blank = (): ComponentDraft => ({ component_name: '', component_type: 'cat', weighting_percentage: '', maximum_marks: '100', is_required: true });
const one = <T,>(value: T | T[] | null): T | null => Array.isArray(value) ? value[0] ?? null : value;

export default function InstitutionAssessmentPlanSettings({ institutionId }: { institutionId: string }) {
  const [offerings,setOfferings]=useState<Offering[]>([]);
  const [offeringId,setOfferingId]=useState('');
  const [components,setComponents]=useState<ComponentDraft[]>([{...blank(),component_name:'CAT 1',weighting_percentage:'15'},{...blank(),component_name:'CAT 2',weighting_percentage:'15'},{...blank(),component_name:'Main examination',component_type:'examination',weighting_percentage:'70'}]);
  const [version,setVersion]=useState<number|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const total=components.reduce((sum,item)=>sum+(Number(item.weighting_percentage)||0),0);
  const reload=useCallback(async()=>{
    if(!institutionId){setLoading(false);return;}
    setLoading(true);setError('');
    try{
      const {data,error:queryError}=await requireSupabase().from('institution_unit_offerings')
        .select('id,academic_unit_id,year_of_study,class_name,programmes(name),academic_units(code,name),institution_academic_terms(academic_year,semester)')
        .eq('institution_id',institutionId).eq('status','active').order('created_at',{ascending:false});
      if(queryError)throw queryError;
      setOfferings((data??[]) as unknown as Offering[]);
    }catch(cause){setError(cause instanceof Error?cause.message:'Unit offerings could not be loaded.');}
    finally{setLoading(false);}
  },[institutionId]);
  useEffect(()=>{void reload();},[reload]);
  const loadPlan=async(id:string)=>{
    setOfferingId(id);setVersion(null);setMessage('');setError('');
    if(!id)return;
    try{
      const {data,error:queryError}=await requireSupabase().from('institution_unit_assessment_plans')
        .select('id,version,institution_unit_assessment_components(component_name,component_type,weighting_percentage,maximum_marks,is_required,sort_order)')
        .eq('unit_offering_id',id).eq('status','active').maybeSingle();
      if(queryError)throw queryError;
      if(data){
        setVersion(data.version);
        const rows=[...(data.institution_unit_assessment_components??[])].sort((a,b)=>a.sort_order-b.sort_order);
        setComponents(rows.map(row=>({component_name:row.component_name,component_type:row.component_type,weighting_percentage:String(row.weighting_percentage),maximum_marks:String(row.maximum_marks),is_required:row.is_required})));
      }else{
        setComponents([{...blank(),component_name:'CAT 1',weighting_percentage:'15'},{...blank(),component_name:'CAT 2',weighting_percentage:'15'},{...blank(),component_name:'Main examination',component_type:'examination',weighting_percentage:'70'}]);
      }
    }catch(cause){setError(cause instanceof Error?cause.message:'Assessment plan could not be loaded.');}
  };
  const update=(index:number,field:keyof ComponentDraft,value:string|boolean)=>{
    setComponents(current=>current.map((row,i)=>i===index?({...row,[field]:value} as ComponentDraft):row));
  };
  const save=async()=>{
    setBusy(true);setError('');setMessage('');
    try{
      if(!offeringId)throw new Error('Choose a unit and class first.');
      if(!components.length)throw new Error('Add at least one assessment component.');
      if(Math.abs(total-100)>0.001)throw new Error('Assessment weightings must total exactly 100%.');
      const payload=components.map((row,index)=>({...row,weighting_percentage:Number(row.weighting_percentage),maximum_marks:Number(row.maximum_marks),sort_order:index}));
      if(payload.some(row=>!row.component_name.trim()||!Number.isFinite(row.weighting_percentage)||row.weighting_percentage<=0||!Number.isFinite(row.maximum_marks)||row.maximum_marks<=0))throw new Error('Complete every component with a name, positive weighting and maximum marks.');
      const {data,error:callError}=await requireSupabase().rpc('save_unit_assessment_plan',{p_institution_id:institutionId,p_unit_offering_id:offeringId,p_components:payload});
      if(callError)throw callError;
      setVersion(current=>(current??0)+1);setMessage('Assessment weighting plan saved. New marksheets can now be assigned to these components.');
    }catch(cause){setError(cause instanceof Error?cause.message:'Assessment plan could not be saved.');}
    finally{setBusy(false);}
  };
  const totalDisplay=Number(total.toFixed(2));
  return <section className="institution-assessment-plan-settings">
    <Eyebrow>INSTITUTION ACADEMIC SETTINGS</Eyebrow>
    <div className="section-heading"><div><h2>Unit assessment weighting</h2><p className="muted">Set how CATs, practicals and the main examination combine into the final unit mark. Each unit offering can follow its own plan.</p></div></div>
    {error&&<p className="identity-error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    <Card>
      <label className="field-label">Unit and class<select value={offeringId} onChange={event=>void loadPlan(event.target.value)}><option value="">Choose unit offering</option>{offerings.map(item=>{const unit=one(item.academic_units),programme=one(item.programmes),term=one(item.institution_academic_terms);return <option key={item.id} value={item.id}>{unit?.code} · {unit?.name} — {programme?.name}, Year {item.year_of_study}, {term?.semester} · {item.class_name||'General class'}</option>;})}</select></label>
      {loading?<p>Loading unit offerings…</p>:null}
      {offeringId&&<><div className="section-heading"><h3>Assessment components</h3><Button type="button" onClick={()=>setComponents(current=>[...current,blank()])} disabled={busy}>Add component</Button></div>
        {components.map((row,index)=><div className="panel" key={index}>
          <div className="grid two">
            <label className="field-label">Component name<input value={row.component_name} onChange={event=>update(index,'component_name',event.target.value)} maxLength={100} required placeholder="e.g. CAT 1"/></label>
            <label className="field-label">Component type<select value={row.component_type} onChange={event=>update(index,'component_type',event.target.value)}><option value="cat">CAT</option><option value="practical">Practical</option><option value="examination">Main examination</option><option value="other">Other</option></select></label>
            <label className="field-label">Weighting (%)<input type="number" min="0.01" max="100" step="0.01" value={row.weighting_percentage} onChange={event=>update(index,'weighting_percentage',event.target.value)} required/></label>
            <label className="field-label">Maximum marks<input type="number" min="0.01" step="0.01" value={row.maximum_marks} onChange={event=>update(index,'maximum_marks',event.target.value)} required/></label>
          </div>
          <label className="field-label"><input type="checkbox" checked={row.is_required} onChange={event=>update(index,'is_required',event.target.checked)}/> Required for final unit result</label>
          <Button type="button" disabled={busy||components.length===1} onClick={()=>setComponents(current=>current.filter((_,i)=>i!==index))}>Remove component</Button>
        </div>)}
        <div className="section-heading"><strong>Total weighting</strong><strong style={{color:Math.abs(totalDisplay-100)<0.001?'var(--success)':'var(--danger)'}}>{totalDisplay.toFixed(2)}%</strong></div>
        <p className="muted">A common starting point is CAT 1 15%, CAT 2 15%, and the main examination 70%. Change it to match the institution's approved policy.</p>
        <Button variant="primary" onClick={()=>void save()} disabled={busy||Math.abs(totalDisplay-100)>0.001}>{busy?'Saving…':'Save assessment plan'}</Button>
        {version!==null&&<p className="muted">Saved plan version {version}. Saving changes creates a new version and preserves earlier published results.</p>}
      </>}
    </Card>
  </section>;
}
