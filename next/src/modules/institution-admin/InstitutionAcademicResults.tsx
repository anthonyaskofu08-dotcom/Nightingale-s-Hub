import { useCallback, useEffect, useState } from 'react';
import { Card, EmptyState } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { getInstitutionAdminInstitutions } from '../../services/identity/auth';

type HistoricalResult={id:string;student_id:string;unit_name:string;academic_year:string|null;semester:string|null;score:number|null;maximum_score:number|null;grade:string|null;recorded_at:string};
type Assessment={id:string;title:string;unit_name:string;academic_year:string|null;semester:string|null};
type Attempt={id:string;assessment_id:string;student_id:string;auto_score:number|null;manual_score:number|null;grade_label:string|null;grade_classification:string|null;result_status:string;result_published_at:string|null};
type Student={account_user_id:string;identifier:string;current_data:Record<string,unknown>};
type UnitResult={id:string;student_id:string;unit_offering_id:string;weighted_percentage:number;grade_label:string;classification:string;outcome:string;published_at:string;institution_unit_offerings:{class_name:string;year_of_study:number;academic_units:{code:string;name:string}}|null};
const fullName=(data:Record<string,unknown>,fallback:string)=>String(data.full_name||[data.first_name,data.middle_name,data.last_name].filter(Boolean).join(' ')||fallback);
const amount=(value:number|null)=>value===null?'—':Number(value).toLocaleString(undefined,{maximumFractionDigits:2});

export default function InstitutionAcademicResults(){
 const [institutions,setInstitutions]=useState<{id:string;name:string}[]>([]);const [institutionId,setInstitutionId]=useState('');
 const [historical,setHistorical]=useState<HistoricalResult[]>([]);const [unitResults,setUnitResults]=useState<UnitResult[]>([]);const [assessments,setAssessments]=useState<Assessment[]>([]);const [attempts,setAttempts]=useState<Attempt[]>([]);const [students,setStudents]=useState<Record<string,Student>>({});
 const [error,setError]=useState('');const [loading,setLoading]=useState(false);
 useEffect(()=>{void getInstitutionAdminInstitutions().then(items=>{setInstitutions(items);if(items.length)setInstitutionId(items[0].id);}).catch(cause=>setError(cause instanceof Error?cause.message:'Institution access could not be loaded.'));},[]);
 const reload=useCallback(async()=>{
  if(!institutionId)return;setLoading(true);setError('');
  try{
   const client=requireSupabase();
   const [history,assessmentRows,unitResultRows]=await Promise.all([
    client.from('historical_academic_results').select('id,student_id,unit_name,academic_year,semester,score,maximum_score,grade,recorded_at').eq('institution_id',institutionId).order('recorded_at',{ascending:false}).limit(500),
    client.from('assessments').select('id,title,unit_name,academic_year,semester').eq('institution_id',institutionId).not('results_published_at','is',null).order('created_at',{ascending:false}).limit(100),
    client.from('student_unit_result_snapshots').select('id,student_id,unit_offering_id,weighted_percentage,grade_label,classification,outcome,published_at,institution_unit_offerings(class_name,year_of_study,academic_units(code,name))').eq('institution_id',institutionId).order('published_at',{ascending:false}).limit(500),
   ]);
   if(history.error)throw history.error;if(assessmentRows.error)throw assessmentRows.error;if(unitResultRows.error)throw unitResultRows.error;
   const ids=(assessmentRows.data??[]).map(row=>row.id);
   const attemptsResult=ids.length?await client.from('assessment_attempts').select('id,assessment_id,student_id,auto_score,manual_score,grade_label,grade_classification,result_status,result_published_at').in('assessment_id',ids).not('result_published_at','is',null).limit(1000):{data:[],error:null};
   if(attemptsResult.error)throw attemptsResult.error;
   const studentIds=[...new Set([...(history.data??[]).map(row=>row.student_id),...(attemptsResult.data??[]).map(row=>row.student_id),...(unitResultRows.data??[]).map(row=>row.student_id)])];
   const studentRows=studentIds.length?await client.from('institutional_records').select('account_user_id,identifier,current_data').eq('institution_id',institutionId).eq('account_type','student').in('account_user_id',studentIds):{data:[],error:null};
   if(studentRows.error)throw studentRows.error;
   setHistorical((history.data??[]) as HistoricalResult[]);setUnitResults((unitResultRows.data??[]) as unknown as UnitResult[]);setAssessments((assessmentRows.data??[]) as Assessment[]);setAttempts((attemptsResult.data??[]) as Attempt[]);
   setStudents(Object.fromEntries((studentRows.data??[]).map(row=>[row.account_user_id as string,row as unknown as Student])));
  }catch(cause){setError(cause instanceof Error?cause.message:'Academic results could not be loaded.');}
  finally{setLoading(false);}
 },[institutionId]);
 useEffect(()=>{void reload();},[reload]);
 const assessmentMap=Object.fromEntries(assessments.map(row=>[row.id,row]));
 const resultRows=attempts.map(row=>({row,assessment:assessmentMap[row.assessment_id],student:students[row.student_id]})).filter(item=>item.assessment);
 return <div className="module-workspace"><div className="section-heading"><div><h1>Institutional Academic Results</h1><p className="muted">Read-only institutional results overview.</p></div></div>
  {institutions.length>1&&<label className="field-label">Institution<select value={institutionId} onChange={event=>setInstitutionId(event.target.value)}>{institutions.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
  {error&&<p role="alert" className="identity-error">{error}</p>}
  <Card><div className="section-heading"><h2>Published assessment results</h2><span>{resultRows.length} records</span></div>{loading?<p>Loading results…</p>:resultRows.length===0?<EmptyState title="No published assessment results">Published assessment results will appear here.</EmptyState>:<div className="table-wrap"><table><thead><tr><th>Student</th><th>Admission no.</th><th>Assessment</th><th>Unit</th><th>Mark</th><th>Grade</th></tr></thead><tbody>{resultRows.map(({row,assessment,student})=><tr key={row.id}><td>{student?fullName(student.current_data,student.identifier):row.student_id}</td><td>{student?.identifier??'—'}</td><td>{assessment?.title}</td><td>{assessment?.unit_name}</td><td>{amount(Number(row.auto_score??0)+Number(row.manual_score??0))}</td><td>{row.grade_label??row.grade_classification??row.result_status}</td></tr>)}</tbody></table></div>}</Card>
  <Card><div className="section-heading"><h2>Published final unit results</h2><span>{unitResults.length} records</span></div>{unitResults.length===0?<EmptyState title="No final unit results published">Final unit results will appear here after publication.</EmptyState>:<div className="table-wrap"><table><thead><tr><th>Student</th><th>Admission no.</th><th>Unit</th><th>Class</th><th>Year</th><th>Mark</th><th>Grade</th></tr></thead><tbody>{unitResults.map(row=>{const student=students[row.student_id];const offering=row.institution_unit_offerings;const unit=Array.isArray(offering?.academic_units)?offering.academic_units[0]:offering?.academic_units;return <tr key={row.id}><td>{student?fullName(student.current_data,student.identifier):row.student_id}</td><td>{student?.identifier??'—'}</td><td>{unit?.code?unit.code+' · ':''}{unit?.name??'Unit'}</td><td>{offering?.class_name??'—'}</td><td>{offering?.year_of_study??'—'}</td><td>{amount(row.weighted_percentage)}%</td><td>{row.grade_label??row.classification}</td></tr>;})}</tbody></table></div>}</Card>
  <Card><div className="section-heading"><h2>Historical academic results</h2><span>{historical.length} records</span></div>{historical.length===0?<EmptyState title="No historical results recorded">Historical academic results will appear here when available.</EmptyState>:<div className="table-wrap"><table><thead><tr><th>Student</th><th>Admission no.</th><th>Unit</th><th>Academic year</th><th>Semester</th><th>Score</th><th>Grade</th></tr></thead><tbody>{historical.map(row=>{const student=students[row.student_id];return <tr key={row.id}><td>{student?fullName(student.current_data,student.identifier):row.student_id}</td><td>{student?.identifier??'—'}</td><td>{row.unit_name}</td><td>{row.academic_year??'—'}</td><td>{row.semester??'—'}</td><td>{amount(row.score)} / {amount(row.maximum_score)}</td><td>{row.grade??'—'}</td></tr>;})}</tbody></table></div>}</Card>
 </div>;
}
