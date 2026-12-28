import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import readXlsxFile from 'read-excel-file/browser';
import { Button, Card } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { listAllocatedStudents, listMyTeachingUnits, type AllocatedStudent, type MyTeachingUnit } from '../../services/supabase/institutionAcademic';

type ResultStatus = 'present'|'absent'|'exempt'|'incomplete';
type PhysicalAssessmentMark = {student_id:string;manual_score:number|null;result_status:ResultStatus;feedback:string|null};
type MarkRow = { student_user_id:string; admission_number:string; display_name:string; marks:string; result_status:ResultStatus; feedback:string };
type PhysicalAssessment = { id:string; title:string; unit_name:string; assessment_type:'cat'|'examination'; total_marks:number; unit_offering_id:string; assessment_component_id:string|null; results_published_at:string|null; results_review_status:'not_submitted'|'submitted'|'returned'|'published' };
type AssessmentComponent = {id:string;component_name:string;component_type:'cat'|'examination';weighting_percentage:number;maximum_marks:number};
const inputStyle:React.CSSProperties={width:'100%',padding:9,border:'1px solid var(--border)',borderRadius:8};
const blankRows=(students:AllocatedStudent[]):MarkRow[]=>students.map((student)=>({...student,marks:'',result_status:'incomplete',feedback:''}));
function parseCsv(text:string):unknown[][]{
  const rows:unknown[][]=[];let row:unknown[]=[];let value='';let quoted=false;
  for(let i=0;i<text.length;i++){const char=text[i];if(char==='"'&&quoted&&text[i+1]==='"'){value+='"';i++;}else if(char==='"'){quoted=!quoted;}else if(char===','&&!quoted){row.push(value);value='';}else if((char==='\n'||char==='\r')&&!quoted){if(char==='\r'&&text[i+1]==='\n')i++;row.push(value);if(row.some((cell)=>String(cell).trim()))rows.push(row);row=[];value='';}else value+=char;}
  row.push(value);if(row.some((cell)=>String(cell).trim()))rows.push(row);return rows;
}
const normalise=(value:unknown)=>String(value??'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'');
function findHeader(headers:unknown[],names:string[]){return headers.findIndex((item)=>names.includes(normalise(item)));}
export default function PhysicalMarksWorkspace(){
  const [units,setUnits]=useState<MyTeachingUnit[]>([]);const [offeringId,setOfferingId]=useState('');
  const [roster,setRoster]=useState<AllocatedStudent[]>([]);const [rows,setRows]=useState<MarkRow[]>([]);
  const [assessments,setAssessments]=useState<PhysicalAssessment[]>([]);const [assessmentId,setAssessmentId]=useState('');const [assessmentComponents,setAssessmentComponents]=useState<AssessmentComponent[]>([]);const [componentId,setComponentId]=useState('');
  const [title,setTitle]=useState('');const [kind,setKind]=useState<'cat'|'examination'>('cat');
  const [maximum,setMaximum]=useState('100');
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [notice,setNotice]=useState('');const [returnReason,setReturnReason]=useState('');
  const selectedUnit=units.find((item)=>item.unit_offering_id===offeringId)?.institution_unit_offerings;
  const selectedAssessment=assessments.find((item)=>item.id===assessmentId);
  const reload=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const client=requireSupabase();const [unitRows,user]=await Promise.all([listMyTeachingUnits(),client.auth.getUser()]);
      setUnits(unitRows);if(!offeringId&&unitRows[0]){setOfferingId(unitRows[0].unit_offering_id);const students=await listAllocatedStudents(unitRows[0].unit_offering_id);const {data:plan,error:planError}=await client.from('institution_unit_assessment_plans').select('id,institution_unit_assessment_components(id,component_name,component_type,weighting_percentage,maximum_marks)').eq('unit_offering_id',unitRows[0].unit_offering_id).eq('status','active').maybeSingle();if(planError)throw planError;setAssessmentComponents((plan?.institution_unit_assessment_components??[]) as AssessmentComponent[]);setRoster(students);setRows(blankRows(students));}
      if(user.data.user){const {data,error:queryError}=await client.from('assessments').select('id,title,unit_name,assessment_type,total_marks,unit_offering_id,assessment_component_id,results_published_at,results_review_status').eq('created_by',user.data.user.id).eq('delivery_mode','physical').order('created_at',{ascending:false});if(queryError)throw queryError;setAssessments((data??[]) as PhysicalAssessment[]);}
    }catch(cause){setError(cause instanceof Error?cause.message:'Physical assessments could not be loaded.');}
    finally{setLoading(false);}
  },[offeringId]);
  useEffect(()=>{void reload();},[reload]);
  const loadRoster=useCallback(async(id:string)=>{
    setOfferingId(id);setAssessmentId('');setComponentId('');setError('');
    try{const students=await listAllocatedStudents(id);const {data:plan,error:planError}=await requireSupabase().from('institution_unit_assessment_plans').select('id,institution_unit_assessment_components(id,component_name,component_type,weighting_percentage,maximum_marks)').eq('unit_offering_id',id).eq('status','active').maybeSingle();if(planError)throw planError;setAssessmentComponents((plan?.institution_unit_assessment_components??[]) as AssessmentComponent[]);setRoster(students);setRows(blankRows(students));}
    catch(cause){setError(cause instanceof Error?cause.message:'Class roster could not be loaded.');}
  },[]);
  const openAssessment=async(item:PhysicalAssessment)=>{
    setBusy(true);setError('');setNotice('');
    try{const students=await listAllocatedStudents(item.unit_offering_id);const {data,error:queryError}=await requireSupabase().rpc('get_my_physical_assessment_marks',{p_assessment_id:item.id});if(queryError)throw queryError;
      const saved=new Map(((data??[]) as PhysicalAssessmentMark[]).map((row)=>[row.student_id,row]));
      setRoster(students);setRows(students.map((student)=>{const row=saved.get(student.student_user_id);return {...student,marks:row?.manual_score===null||row?.manual_score===undefined?'':String(row.manual_score),result_status:(row?.result_status??'incomplete') as ResultStatus,feedback:row?.feedback??''};}));
      setOfferingId(item.unit_offering_id);setAssessmentId(item.id);setComponentId(item.assessment_component_id??'');setReturnReason('');if(item.results_review_status==='returned'){const {data:reason,error:reasonError}=await requireSupabase().rpc('get_my_returned_assessment_feedback',{p_assessment_id:item.id});if(reasonError)throw reasonError;setReturnReason(typeof reason==='string'?reason:'');}
    }catch(cause){setError(cause instanceof Error?cause.message:'The class marks could not be loaded.');}
    finally{setBusy(false);}
  };
  const updateRow=(studentId:string,field:keyof Pick<MarkRow,'marks'|'result_status'|'feedback'>,value:string)=>{
    setRows((current)=>current.map((row)=>row.student_user_id===studentId?({...row,[field]:value} as MarkRow):row));
  };
  const createAssessment=async()=>{
    setBusy(true);setError('');setNotice('');
    try{
      if(!offeringId)throw new Error('Choose an allocated unit and class.');
      if(!componentId)throw new Error('Choose the assessment component from the institution\'s approved weighting plan.');
      const {data,error:callError}=await requireSupabase().rpc('create_physical_assessment_for_component',{p_unit_offering_id:offeringId,p_title:title.trim(),p_assessment_type:kind,p_maximum_marks:Number(maximum),p_component_id:componentId});
      if(callError)throw callError;
      await reload();const item={id:String(data),title,unit_name:selectedUnit?.academic_units.name??'',assessment_type:kind,total_marks:Number(maximum),unit_offering_id:offeringId,assessment_component_id:componentId,results_published_at:null,results_review_status:'not_submitted' as const};
      setAssessments((current)=>[item,...current]);setAssessmentId(item.id);setRows(blankRows(roster));setNotice('Physical assessment created. Enter or import marks for every student, then submit the complete mark sheet.');
    }catch(cause){setError(cause instanceof Error?cause.message:'Physical assessment could not be created.');}
    finally{setBusy(false);}
  };
  const importFile=async(event:ChangeEvent<HTMLInputElement>)=>{
    const file=event.target.files?.[0];if(!file)return;setError('');setNotice('');
    try{
      const raw:unknown[][]=file.name.toLowerCase().endsWith('.csv')?parseCsv(await file.text()):await readXlsxFile(file) as unknown as unknown[][];
      if(raw.length<2)throw new Error('The file must contain a header row and at least one student row.');
      const headers=raw[0];const admissionCol=findHeader(headers,['admissionnumber','admissionno','admission','studentnumber','registrationnumber']);
      const marksCol=findHeader(headers,['marks','mark','score','scoreachieved']);
      const statusCol=findHeader(headers,['status','resultstatus']);const feedbackCol=findHeader(headers,['feedback','comment']);
      if(admissionCol<0||marksCol<0)throw new Error('The spreadsheet needs Admission Number and Marks columns.');
      const byAdmission=new Map(roster.map((student)=>[normalise(student.admission_number),student.student_user_id]));
      const imported=new Map<string,{marks:string;status:ResultStatus;feedback:string}>();const problems:string[]=[];
      for(let i=1;i<raw.length;i++){
        const cells=raw[i];const admission=normalise(cells[admissionCol]);if(!admission)continue;
        const studentId=byAdmission.get(admission);if(!studentId){problems.push(`Unknown admission number: ${String(cells[admissionCol])}`);continue;}
        if(imported.has(studentId)){problems.push(`Duplicate admission number: ${String(cells[admissionCol])}`);continue;}
        const statusText=statusCol>=0?normalise(cells[statusCol]):'present';
        const status:ResultStatus=statusText==='absent'?'absent':statusText==='exempt'?'exempt':statusText==='incomplete'?'incomplete':'present';
        const markValue=cells[marksCol];const mark=markValue===null||markValue===undefined||String(markValue).trim()===''?'':String(markValue).trim();
        if(status==='present'&&(!mark||!Number.isFinite(Number(mark))||Number(mark)<0||Number(mark)>Number(selectedAssessment?.total_marks??maximum))){problems.push(`Invalid mark for ${String(cells[admissionCol])}`);continue;}
        imported.set(studentId,{marks:mark,status,feedback:feedbackCol>=0?String(cells[feedbackCol]??''):''});
      }
      setRows((current)=>current.map((row)=>{const found=imported.get(row.student_user_id);return found?{...row,marks:found.marks,result_status:found.status,feedback:found.feedback}:row;}));
      setNotice(`Imported ${imported.size} matched student rows. ${problems.length?problems.length+' row issue(s) need attention.':''}`);
      if(problems.length)setError(problems.slice(0,8).join(' · ')+(problems.length>8?' · More issues were found.':''));
    }catch(cause){setError(cause instanceof Error?cause.message:'Spreadsheet could not be read.');}
    finally{event.target.value='';}
  };
  const incompleteCount=rows.filter((row)=>row.result_status==='incomplete'||(row.result_status==='present'&&(!row.marks||!Number.isFinite(Number(row.marks))||Number(row.marks)<0||Number(row.marks)>Number(selectedAssessment?.total_marks??maximum)))).length;
  const saveMarks=async()=>{
    setBusy(true);setError('');setNotice('');
    try{
      if(!assessmentId)throw new Error('Create or open a physical assessment first.');
      const maximumMarks=Number(selectedAssessment?.total_marks??maximum);
      if(rows.some((row)=>row.result_status==='present'&&(!row.marks.trim()||!Number.isFinite(Number(row.marks))||Number(row.marks)<0||Number(row.marks)>maximumMarks)))throw new Error('Correct every invalid mark or change the learner status to Incomplete, Absent or Exempt before submitting.');
      const payload=rows.map((row)=>({student_id:row.student_user_id,marks:row.result_status==='present'?Number(row.marks):null,result_status:row.result_status,feedback:row.feedback}));
      const {error:callError}=await requireSupabase().rpc('save_physical_assessment_marks',{p_assessment_id:assessmentId,p_marks:payload});if(callError)throw callError;
      setNotice(incompleteCount?'Marks saved. Complete the outstanding rows before the HOD can review results.':selectedAssessment?.results_review_status==='returned'?'Corrected marks resubmitted to the HOD for review.':'Marks submitted successfully. The assessment is now available in the HOD results queue.');
      await reload();
    }catch(cause){setError(cause instanceof Error?cause.message:'Marks could not be saved.');}
    finally{setBusy(false);}
  };
  return <section className="physical-marks-workspace">
    <Card>
      <div className="section-heading"><div><h2>Physical examination marks</h2><p className="muted">Create a CAT or examination mark sheet for an allocated class. Enter marks manually or import Excel/CSV.</p></div></div>
      {error&&<p role="alert" className="identity-error">{error}</p>}{notice&&<p role="status" className="identity-success">{notice}</p>}
      <label className="field-label">Allocated unit and class<select style={inputStyle} value={offeringId} onChange={(event)=>void loadRoster(event.target.value)}><option value="">Choose allocated class</option>{units.map((unit)=>{const o=unit.institution_unit_offerings;return <option key={unit.unit_offering_id} value={unit.unit_offering_id}>{o.academic_units.code} · {o.academic_units.name} — {o.programmes.name}, Year {o.year_of_study}, {o.institution_academic_terms.semester} · {o.class_name||'General class'}</option>;})}</select></label>
      {selectedUnit&&<p className="muted">{selectedUnit.institution_academic_terms.academic_year} · {selectedUnit.institution_academic_terms.semester} · {selectedUnit.programmes.name}</p>}
      {!assessmentId&&assessmentComponents.length===0&&<p className="identity-error">No active assessment weighting plan is configured for this unit and class. Ask the institution administrator to configure it first.</p>}
      {!assessmentId&&<div className="grid two"><label className="field-label">Assessment component<select style={inputStyle} value={componentId} onChange={(event)=>{const id=event.target.value;setComponentId(id);const selected=assessmentComponents.find((component)=>component.id===id);if(selected){setKind(selected.component_type);setMaximum(String(selected.maximum_marks));}}}><option value="">Choose component</option>{assessmentComponents.map((component)=><option key={component.id} value={component.id}>{component.component_name} · {component.weighting_percentage}%</option>)}</select></label><label className="field-label">Assessment title<input style={inputStyle} value={title} onChange={(event)=>setTitle(event.target.value)} placeholder="e.g. CAT 1" /></label><label className="field-label">Assessment type<select style={inputStyle} value={kind} onChange={(event)=>setKind(event.target.value as 'cat'|'examination')}><option value="cat">CAT</option><option value="examination">Main examination</option></select></label><label className="field-label">Maximum marks<input style={inputStyle} type="number" min="0.01" step="0.01" value={maximum} onChange={(event)=>setMaximum(event.target.value)} /></label></div>}
      {!assessmentId&&<Button variant="primary" disabled={busy||!offeringId||!componentId||!title.trim()||!roster.length} onClick={()=>void createAssessment()}>Create mark sheet</Button>}
      {assessments.filter((item)=>item.unit_offering_id===offeringId&&!item.results_published_at).length>0&&<div><label className="field-label">Continue an existing mark sheet<select style={inputStyle} value={assessmentId} onChange={(event)=>{const item=assessments.find((a)=>a.id===event.target.value);if(item)void openAssessment(item);}}><option value="">Choose assessment</option>{assessments.filter((item)=>item.unit_offering_id===offeringId&&!item.results_published_at).map((item)=><option key={item.id} value={item.id}>{item.title} · {item.assessment_type}{item.results_review_status==='returned'?' · Returned for correction':''}</option>)}</select></label></div>}
      {assessmentId&&<>{selectedAssessment?.results_review_status==='returned'&&<div className="panel"><strong>Returned for correction</strong><p>{returnReason||'The HOD has requested corrections to this mark sheet.'}</p></div>}<div className="section-heading"><div><h3>{selectedAssessment?.title??title}</h3><p className="muted">Maximum marks: {selectedAssessment?.total_marks??maximum} · {roster.length} learners</p></div><Button type="button" onClick={()=>{setAssessmentId('');setRows(blankRows(roster));}}>Close mark sheet</Button></div>
        <label className="field-label">Import marks (.xlsx or .csv)<input style={inputStyle} type="file" accept=".xlsx,.csv" onChange={(event)=>void importFile(event)} /></label>
        <div className="table-wrap"><table><thead><tr><th>Admission number</th><th>Student</th><th>Marks</th><th>Status</th><th>Feedback</th></tr></thead><tbody>{rows.map((row)=><tr key={row.student_user_id}><td>{row.admission_number}</td><td>{row.display_name}</td><td><input aria-label={`Marks for ${row.display_name}`} style={{...inputStyle,minWidth:80}} type="number" min="0" max={selectedAssessment?.total_marks??maximum} step="0.01" value={row.marks} disabled={row.result_status!=='present'} onChange={(event)=>updateRow(row.student_user_id,'marks',event.target.value)} /></td><td><select aria-label={`Status for ${row.display_name}`} style={inputStyle} value={row.result_status} onChange={(event)=>updateRow(row.student_user_id,'result_status',event.target.value)}>{(['present','absent','exempt','incomplete'] as ResultStatus[]).map((status)=><option key={status} value={status}>{status[0].toUpperCase()+status.slice(1)}</option>)}</select></td><td><input aria-label={`Feedback for ${row.display_name}`} style={{...inputStyle,minWidth:140}} value={row.feedback} onChange={(event)=>updateRow(row.student_user_id,'feedback',event.target.value)} /></td></tr>)}</tbody></table></div>
        <p className="muted">{incompleteCount} incomplete or invalid rows. Incomplete students remain pending and prevent HOD publication.</p><Button variant="primary" disabled={busy||!rows.length} onClick={()=>void saveMarks()}>{busy?'Saving marks…':'Save and submit marks to HOD'}</Button>
      </>}
      {loading&&<p role="status">Loading allocated classes…</p>}
    </Card>
    <Card><h3>Import spreadsheet format</h3><p className="muted">Use column headings Admission Number and Marks. Optional columns: Status (present, absent, exempt, incomplete) and Feedback. Unmatched, duplicate or invalid rows are reported before saving.</p></Card>
  </section>;
}
