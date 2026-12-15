import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type PendingAssessment={assessment_id:string;title:string;unit_name:string;assessment_type:string;delivery_mode:string;programme_id:string;programme_name:string;academic_year:string|null;semester:string|null;total_marks:number;student_count:number;submitted_at:string|null};
export default function HeadOfDepartmentResults({institutionId}:{institutionId:string}){
 const [items,setItems]=useState<PendingAssessment[]>([]);const [loading,setLoading]=useState(false);const [busyId,setBusyId]=useState('');const [error,setError]=useState('');const [notice,setNotice]=useState('');
 const reload=useCallback(async()=>{if(!institutionId){setItems([]);return;}setLoading(true);setError('');try{const {data,error:queryError}=await requireSupabase().rpc('list_hod_pending_assessments',{p_institution_id:institutionId});if(queryError)throw queryError;setItems((data??[]) as PendingAssessment[]);}catch(cause){setError(cause instanceof Error?cause.message:'The HOD results queue could not be loaded.');}finally{setLoading(false);}},[institutionId]);
 useEffect(()=>{void reload();},[reload]);
 const publish=async(item:PendingAssessment)=>{setBusyId(item.assessment_id);setError('');setNotice('');try{const {error:callError}=await requireSupabase().rpc('publish_assessment_results',{p_assessment_id:item.assessment_id});if(callError)throw callError;setNotice(`Results for ${item.title} were published. Students can now see their own grades in Progress Centre → Results.`);await reload();}catch(cause){setError(cause instanceof Error?cause.message:'Results could not be published.');}finally{setBusyId('');}};
 return <Card><div className="section-heading"><div><h2>Head of Department · Results approval</h2><p className="muted">Review completed mark sheets for programmes assigned to your HOD responsibility. Publishing applies the school's effective grading scheme.</p></div><Button type="button" onClick={()=>void reload()} disabled={loading}>{loading?'Refreshing…':'Refresh queue'}</Button></div>
 {error&&<p role="alert" className="identity-error">{error}</p>}{notice&&<p role="status" className="identity-success">{notice}</p>}
 {loading?<p role="status">Loading pending results…</p>:items.length===0?<EmptyState title="No results awaiting approval">Completed tutor submissions for your assigned programmes will appear here.</EmptyState>:items.map((item)=><article className="panel" key={item.assessment_id}>
  <div className="section-heading"><div><h3>{item.title}</h3><p className="muted">{item.unit_name} · {item.programme_name}</p></div><span className="status-chip">Awaiting HOD approval</span></div>
  <p>{item.assessment_type.toUpperCase()} · {item.delivery_mode==='physical'?'Physical mark sheet':'Online assessment'} · {item.student_count} students · Maximum {item.total_marks} marks</p>
  <p className="muted">{item.academic_year??'Academic year not recorded'} · {item.semester??'Semester not recorded'}</p>
  <Button type="button" variant="primary" disabled={Boolean(busyId)} onClick={()=>void publish(item)}>{busyId===item.assessment_id?'Publishing…':'Approve and publish results'}</Button>
 </article>)}
 </Card>;
}
