import { useEffect, useState } from 'react';
import type { ScreenId } from '../../data/models';
import { Card } from '../../components/ui/Primitives';
import LecturerTeachingMaterials from './LecturerTeachingMaterials';
import { requireSupabase } from '../../services/supabase/client';
import { listAllocatedStudents, listMyTeachingUnits, type AllocatedStudent, type MyTeachingUnit } from '../../services/supabase/institutionAcademic';

type Authorization = { id:string; subject_name:string; programme_id:string|null; status:string; institutions:{name:string}[] };
type UnitSnapshot = {id:string;student_id:string;weighted_percentage:number;grade_label:string;classification:string;outcome:string;published_at:string;institution_unit_offerings:{class_name:string;year_of_study:number;academic_units:{code:string;name:string}}|null};
type HistoryRecord = {id:string;student_id:string;unit_name:string;academic_year:string;semester:string;score:number|null;maximum_score:number|null;grade:string|null;recorded_at:string};
type AssessmentResult = {id:string;student_id:string;auto_score:number|null;manual_score:number|null;grade_label:string|null;grade_classification:string|null;result_status:string;assessments:{title:string;unit_name:string;academic_year:string;semester:string}|null};
const numberText=(value:number|null)=>value===null?'—':Number(value).toLocaleString(undefined,{maximumFractionDigits:2});

export default function LecturerAccountScreens({screen,displayName}:{screen:ScreenId;displayName:string;notify:(message:string)=>void}) {
  const [authorizations,setAuthorizations]=useState<Authorization[]>([]);
  const [teachingUnits,setTeachingUnits]=useState<MyTeachingUnit[]>([]);
  const [selectedOffering,setSelectedOffering]=useState('');
  const [roster,setRoster]=useState<AllocatedStudent[]>([]);
  const [unitResults,setUnitResults]=useState<UnitSnapshot[]>([]);
  const [historicalResults,setHistoricalResults]=useState<HistoryRecord[]>([]);
  const [assessmentResults,setAssessmentResults]=useState<AssessmentResult[]>([]);
  const [rosterLoading,setRosterLoading]=useState(false);
  const [error,setError]=useState('');
  const [academicStructureUnavailable,setAcademicStructureUnavailable]=useState(false);

  useEffect(()=>{
    let active=true;
    void Promise.allSettled([
      requireSupabase().from('tutor_authorizations').select('id,subject_name,programme_id,status,institutions(name)').eq('status','active').order('subject_name'),
      listMyTeachingUnits(),
    ]).then(([authorizationResult,unitResult])=>{
      if(!active)return;
      if(authorizationResult.status==='fulfilled'){
        if(authorizationResult.value.error)setError(authorizationResult.value.error.message);
        else setAuthorizations(authorizationResult.value.data??[]);
      }else setError(authorizationResult.reason instanceof Error?authorizationResult.reason.message:'Subject authorisations could not be loaded.');
      if(unitResult.status==='fulfilled'){
        setTeachingUnits(unitResult.value);
        setSelectedOffering(current=>current||unitResult.value[0]?.unit_offering_id||'');
      }else{
        const failure=unitResult.reason as {code?:string;message?:string};
        if(failure?.code==='PGRST205'||failure?.code==='42P01')setAcademicStructureUnavailable(true);
        else setError(failure?.message??'Teaching allocations could not be loaded.');
      }
    });
    return()=>{active=false;};
  },[]);

  useEffect(()=>{
    if(!['students-activity','student-records'].includes(screen)||!selectedOffering){setRoster([]);setUnitResults([]);setHistoricalResults([]);setAssessmentResults([]);return;}
    let active=true;setRosterLoading(true);
    if(screen==='student-records'){setUnitResults([]);setHistoricalResults([]);setAssessmentResults([]);}
    void listAllocatedStudents(selectedOffering).then(async rows=>{
      if(!active)return;setRoster(rows);
      if(screen==='student-records'&&rows.length){
        const studentIds=rows.map(row=>row.student_user_id);
        const client=requireSupabase();
        const [snapshots,history,attempts]=await Promise.all([
          client.from('student_unit_result_snapshots').select('id,student_id,weighted_percentage,grade_label,classification,outcome,published_at,institution_unit_offerings(class_name,year_of_study,academic_units(code,name))').in('student_id',studentIds).order('published_at',{ascending:false}),
          client.from('historical_academic_results').select('id,student_id,unit_name,academic_year,semester,score,maximum_score,grade,recorded_at').in('student_id',studentIds).order('recorded_at',{ascending:false}),
          client.from('assessment_attempts').select('id,student_id,auto_score,manual_score,grade_label,grade_classification,result_status,assessments(title,unit_name,academic_year,semester)').in('student_id',studentIds).not('result_published_at','is',null).order('result_published_at',{ascending:false}),
        ]);
        if(snapshots.error)throw snapshots.error;if(history.error)throw history.error;if(attempts.error)throw attempts.error;
        if(active){setUnitResults((snapshots.data??[]) as unknown as UnitSnapshot[]);setHistoricalResults((history.data??[]) as HistoryRecord[]);setAssessmentResults((attempts.data??[]) as unknown as AssessmentResult[]);}
      }
    }).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Class records could not be loaded.');})
      .finally(()=>{if(active)setRosterLoading(false);});
    return()=>{active=false;};
  },[screen,selectedOffering]);

  if(screen==='resources'||screen==='upload')return <LecturerTeachingMaterials />;

  const title=screen==='overview'?'Teaching dashboard':screen==='subjects'?'My authorised subjects':screen==='profile'?'My profile':screen==='students-activity'?'Student activity':screen==='student-records'?'Student academic records':'Teaching materials';
  return <>
    <h1>{title}</h1>
    {error&&<div className="identity-error" role="alert">{error}</div>}
    {screen==='overview'&&<>
      <Card><h2>Teaching account</h2><h3>{displayName}</h3><p className="muted">Your access follows your active institution and subject or class assignments.</p></Card>
      <Card><h2>Authorised subjects</h2><p className="lecturer-count">{authorizations.length}</p><p className="muted">Active subject assignments</p></Card>
    </>}
    {screen==='subjects'&&<>
      <Card><h2>Active subject permissions</h2>{authorizations.length===0?<p className="muted">No active subject assignments are recorded.</p>:authorizations.map(item=><div className="list-row" key={item.id}><div><b>{item.subject_name}</b><small>{item.institutions[0]?.name??'Assigned institution'}</small></div><span className="status-chip">Authorised</span></div>)}</Card>
      <Card><h2>Allocated unit offerings</h2>{academicStructureUnavailable?<p className="muted">Unit-level class allocations will appear here when your institution's academic structure is connected.</p>:teachingUnits.length===0?<p className="muted">No unit offerings are allocated to your account.</p>:teachingUnits.map(allocation=>{const unit=allocation.institution_unit_offerings;return <div className="list-row" key={allocation.id}><div><b>{unit.academic_units.code} · {unit.academic_units.name}</b><small>{unit.institution_academic_terms.academic_year} · {unit.institution_academic_terms.semester} · {unit.programmes.name}, Year {unit.year_of_study}{unit.class_name?' · '+unit.class_name:''}</small></div><span className="status-chip">Assigned</span></div>;})}</Card>
    </>}
    {screen==='profile'&&<Card><h2>{displayName}</h2><p className="muted">Your institution manages staff details and subject access.</p></Card>}
    {['students-activity','student-records'].includes(screen)&&<Card>
      <h2>{screen==='student-records'?'Assigned students and academic results':'Allocated class roster'}</h2>
      {teachingUnits.length===0?<p className="muted">{academicStructureUnavailable?'Unit-level class allocations are not available.':'No active unit offerings are allocated to your account.'}</p>:<label className="field-label">Assigned class<select value={selectedOffering} onChange={event=>setSelectedOffering(event.target.value)}>{teachingUnits.map(allocation=>{const unit=allocation.institution_unit_offerings;return <option key={allocation.id} value={allocation.unit_offering_id}>{unit.academic_units.code} · {unit.academic_units.name} · {unit.institution_academic_terms.semester} · Year {unit.year_of_study}</option>;})}</select></label>}
      {rosterLoading?<p role="status">Loading authorised class records…</p>:roster.length===0?<p className="muted">No enrolled students are currently assigned to this class.</p>:screen==='students-activity'?roster.map(student=><div className="list-row" key={student.student_user_id}><div><b>{student.display_name}</b><small>Admission number: {student.admission_number}</small></div><span className="status-chip">{student.enrolment_status}</span></div>):roster.map(student=>{
        const snapshots=unitResults.filter(row=>row.student_id===student.student_user_id);
        const history=historicalResults.filter(row=>row.student_id===student.student_user_id);
        const assessments=assessmentResults.filter(row=>row.student_id===student.student_user_id);
        return <article className="panel" key={student.student_user_id}>
          <h3>{student.display_name}</h3><p className="muted">Admission number: {student.admission_number}</p>
          <h4>Published unit results</h4>{snapshots.length?snapshots.map(row=>{const offering=row.institution_unit_offerings;return <div className="list-row" key={row.id}><div><b>{offering?.academic_units.code} · {offering?.academic_units.name}</b><small>{offering?.class_name} · Year {offering?.year_of_study}</small></div><span>{numberText(row.weighted_percentage)}% · {row.grade_label??row.classification}</span></div>;}):<p className="muted">No final unit results.</p>}
          <h4>Published assessments</h4>{assessments.length?assessments.map(row=>{const assessment=Array.isArray(row.assessments)?row.assessments[0]:row.assessments;return <div className="list-row" key={row.id}><div><b>{assessment?.title??'Assessment'}</b><small>{assessment?.unit_name??''} · {assessment?.academic_year??''} · {assessment?.semester??''}</small></div><span>{numberText(Number(row.auto_score??0)+Number(row.manual_score??0))} · {row.grade_label??row.grade_classification??row.result_status}</span></div>;}):<p className="muted">No published assessment results.</p>}
          <h4>Historical academic results</h4>{history.length?history.map(row=><div className="list-row" key={row.id}><div><b>{row.unit_name}</b><small>{row.academic_year} · {row.semester}</small></div><span>{numberText(row.score)} / {numberText(row.maximum_score)} · {row.grade??'—'}</span></div>):<p className="muted">No historical results.</p>}
        </article>;
      })}
      {screen==='student-records'&&<p className="muted">These records are read-only. Published-result corrections must follow the institution's authorised review process.</p>}
    </Card>}
  </>;
}
