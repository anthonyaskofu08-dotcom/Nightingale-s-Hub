import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { listMyStudentUnits, listMyTeachingUnits, type MyStudentUnit, type MyTeachingUnit } from '../../services/supabase/institutionAcademic';
import PhysicalMarksWorkspace from './PhysicalMarksWorkspace';
import { downloadReportCsv, downloadReportPdf } from '../../services/reports/download';

type Assessment = { id: string; institution_id: string; programme_id: string; learning_level_id: string; unit_offering_id: string | null; unit_name: string; study_year: string | null; semester: string | null; academic_year: string | null; title: string; assessment_type: 'quiz'|'cat'|'examination'; instructions: string; opens_at: string | null; closes_at: string | null; duration_minutes: number; max_attempts: number; total_marks: number; pass_marks: number | null; status: string; results_published_at: string | null; reveal_answers: boolean };
type ExamQuestion = { id: string; question_type: string; prompt: string; options: {id:string;text:string}[]; marks: number; topic: string | null };
type AttemptQuestion = ExamQuestion & { question_id: string; position: number; response: unknown; is_reviewed: boolean };
type Attempt = { attempt_id: string; started_at: string; deadline_at: string; questions: AttemptQuestion[] };
type AttemptRow = { id:string; assessment_id:string; attempt_number:number; started_at:string; deadline_at:string; submitted_at:string|null; status:string };
type Result = { attempt_id:string; assessment_id:string; title:string; unit_name:string; assessment_type:string; started_at:string; submitted_at:string|null; status:string; score:number|null; total_marks:number; passed:boolean|null; feedback:string|null; published_at:string|null; result_status:string|null; grade_percentage:number|null; grade_label:string|null; grade_classification:string|null; grade_outcome:string|null; grading_scheme_id:string|null; grading_scheme_version:number|null };
type AnswerReview = { question_id:string; prompt:string; response:unknown; correct_answer:unknown; explanation:string|null; auto_marks:number|null; manual_marks:number|null };
type MarkResponse = {response:unknown;auto_marks:number|null;manual_marks:number|null;feedback:string};
type AssessmentComponent = {id:string;component_name:string;component_type:'cat'|'examination';weighting_percentage:number;maximum_marks:number};

const inputStyle: React.CSSProperties = { width:'100%', margin:'6px 0 12px', padding:'10px', border:'1px solid var(--border)', borderRadius:8 };
const jsonChoices = (raw: string) => raw.split('\n').map((line) => line.trim()).filter(Boolean).map((text, index) => ({ id: String.fromCharCode(65 + index), text }));
function localDate(value: string | null) { return value ? new Date(value).toLocaleString() : 'Not scheduled'; }

export default function ExaminationWorkspace({ role }: { role: 'student'|'lecturer' }) {
  const [assessments,setAssessments] = useState<Assessment[]>([]);
  const [attempts,setAttempts] = useState<AttemptRow[]>([]);
  const [results,setResults] = useState<Result[]>([]);
  const [answerReviews,setAnswerReviews] = useState<Record<string,AnswerReview[]>>({});
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [attempt,setAttempt] = useState<Attempt|null>(null);
  const [assessmentId,setAssessmentId] = useState('');
  const [questionIndex,setQuestionIndex] = useState(0);
  const [responses,setResponses] = useState<Record<string,unknown>>({});
  const [reviewed,setReviewed] = useState<string[]>([]);
  const [secondsLeft,setSecondsLeft] = useState(0);
  const [saveState,setSaveState] = useState('');
  const [networkTick,setNetworkTick] = useState(0);
  const responseQueues = useRef(new Map<string,Promise<void>>());
  const skipSave = useRef(false);
  const submitting = useRef(false);

  const [teachingUnits,setTeachingUnits] = useState<MyTeachingUnit[]>([]);
  const [studentUnits,setStudentUnits] = useState<MyStudentUnit[]>([]);
  const [unitOfferingId,setUnitOfferingId] = useState('');
  const [assessmentComponents,setAssessmentComponents] = useState<AssessmentComponent[]>([]);
  const [assessmentComponentId,setAssessmentComponentId] = useState('');
  const [title,setTitle] = useState('');
  const [kind,setKind] = useState<'quiz'|'cat'|'examination'>('cat');
  const [instructions,setInstructions] = useState('');
  const [opens,setOpens] = useState('');
  const [closes,setCloses] = useState('');
  const [duration,setDuration] = useState('60');
  const [maxAttempts,setMaxAttempts] = useState('1');
  const [passMark,setPassMark] = useState('');
  const [selectedAssessment,setSelectedAssessment] = useState('');
  const [lecturerView,setLecturerView] = useState<'create'|'build'|'manage'>('create');
  const [bankLoaded,setBankLoaded] = useState(false);
  const [questionSetSaved,setQuestionSetSaved] = useState(false);
  const [bank,setBank] = useState<ExamQuestion[]>([]);
  const [questionType,setQuestionType] = useState('multiple_choice');
  const [questionPrompt,setQuestionPrompt] = useState('');
  const [questionTopic,setQuestionTopic] = useState('');
  const [questionMarks,setQuestionMarks] = useState('1');
  const [optionText,setOptionText] = useState('');
  const [correctAnswer,setCorrectAnswer] = useState('A');
  const [pickedQuestions,setPickedQuestions] = useState<string[]>([]);
  const [markingAttempts,setMarkingAttempts] = useState<AttemptRow[]>([]);
  const [markingAttemptId,setMarkingAttemptId] = useState('');
  const [markItems,setMarkItems] = useState<AttemptQuestion[]>([]);
  const [markResponses,setMarkResponses] = useState<Record<string,MarkResponse>>({});
  const [markInputs,setMarkInputs] = useState<Record<string,{marks:string;feedback:string}>>({});

  const reload = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const client = requireSupabase();
      if (role === 'student') {
        const [unitRows, rowsResult] = await Promise.all([listMyStudentUnits(), client.from('assessments').select('id,institution_id,programme_id,learning_level_id,unit_offering_id,unit_name,study_year,semester,academic_year,title,assessment_type,instructions,opens_at,closes_at,duration_minutes,max_attempts,total_marks,pass_marks,status,results_published_at,reveal_answers,delivery_mode').eq('delivery_mode','online').order('opens_at',{ascending:true,nullsFirst:true})]);
        setStudentUnits(unitRows); const {data: rows,error: queryError}=rowsResult;
        if (queryError) throw queryError;
        const items=(rows??[]) as Assessment[]; setAssessments(items);
        const ids=items.map((item)=>item.id);
        if(ids.length){ const {data: attemptRows,error: attemptError}=await client.from('assessment_attempts').select('id,assessment_id,attempt_number,started_at,deadline_at,submitted_at,status').in('assessment_id',ids).order('started_at',{ascending:false}); if(attemptError) throw attemptError; setAttempts((attemptRows??[]) as AttemptRow[]); }
        else setAttempts([]);
        const {data: resultRows,error: resultError}=await client.rpc('get_my_assessment_results',{p_assessment_id:null}); if(resultError) throw resultError; setResults((resultRows??[]) as Result[]);
      } else {
        const [teachingRows, assessmentResult] = await Promise.all([listMyTeachingUnits(), client.from('assessments').select('id,institution_id,programme_id,learning_level_id,unit_offering_id,unit_name,study_year,semester,academic_year,title,assessment_type,instructions,opens_at,closes_at,duration_minutes,max_attempts,total_marks,pass_marks,status,results_published_at,reveal_answers,delivery_mode').eq('delivery_mode','online').order('created_at',{ascending:false})]);
        setTeachingUnits(teachingRows); const {data,error: queryError}=assessmentResult;
        if(queryError) throw queryError; setAssessments((data??[]) as Assessment[]);
      }
    } catch(cause) { setError(cause instanceof Error?cause.message:'Examination data could not be loaded.'); }
    finally { setLoading(false); }
  },[role]);

  useEffect(()=>{void reload();},[reload]);
  const selectedTeachingUnit=teachingUnits.find((item)=>item.unit_offering_id===unitOfferingId)?.institution_unit_offerings;
  const enrolledUnitLabel=studentUnits.map((row)=>`${row.institution_unit_offerings.academic_units.code} · ${row.institution_unit_offerings.academic_units.name} (${row.institution_unit_offerings.institution_academic_terms.academic_year}, ${row.institution_unit_offerings.institution_academic_terms.semester})`).join(' | ');
  const selected=assessments.find((item)=>item.id===(role==='student'?assessmentId:selectedAssessment));
  const current=attempt?.questions[questionIndex];

  useEffect(()=>{
    if(role!=='lecturer'||!unitOfferingId){setAssessmentComponents([]);setAssessmentComponentId('');return;}
    let active=true;
    void (async()=>{try{const {data,error:queryError}=await requireSupabase().from('institution_unit_assessment_plans').select('id,institution_unit_assessment_components(id,component_name,component_type,weighting_percentage,maximum_marks)').eq('unit_offering_id',unitOfferingId).eq('status','active').maybeSingle();if(queryError)throw queryError;if(active)setAssessmentComponents((data?.institution_unit_assessment_components??[]) as AssessmentComponent[]);}catch(cause){if(active){setAssessmentComponents([]);setError(cause instanceof Error?cause.message:'The unit assessment plan could not be loaded.');}}})();
    return()=>{active=false;};
  },[role,unitOfferingId]);

  async function startAttempt(item: Assessment) {
    setBusy(true);setError('');setNotice('');
    try {
      const {data,error: callError}=await requireSupabase().rpc('start_student_assessment',{p_assessment_id:item.id}); if(callError) throw callError;
      const payload=data as Attempt; setAttempt(payload); setAssessmentId(item.id); setQuestionIndex(0);
      const nextResponses:Record<string,unknown>={}; const marked:string[]=[];
      for(const q of payload.questions){ if(q.response!==null&&q.response!==undefined) nextResponses[q.question_id]=q.response; if(q.is_reviewed) marked.push(q.question_id); }
      skipSave.current=true; setResponses(nextResponses);setReviewed(marked);
    }catch(cause){setError(cause instanceof Error?cause.message:'Assessment could not be started.');}
    finally{setBusy(false);}
  }
  const finishAttempt=useCallback(async()=>{
    if(!attempt||submitting.current)return;
    submitting.current=true;setBusy(true);setError('');
    try{await Promise.all([...responseQueues.current.values()].map((pending)=>pending.catch(()=>undefined)));if(Date.now()<new Date(attempt.deadline_at).getTime()){for(const question of attempt.questions){if(Date.now()>=new Date(attempt.deadline_at).getTime())break;if(Object.hasOwn(responses,question.question_id)||reviewed.includes(question.question_id)){const {error:saveError}=await requireSupabase().rpc('save_assessment_response',{p_attempt_id:attempt.attempt_id,p_question_id:question.question_id,p_response:responses[question.question_id]??null,p_is_reviewed:reviewed.includes(question.question_id)});if(saveError)throw saveError;}}}const {error: callError}=await requireSupabase().rpc('submit_student_assessment',{p_attempt_id:attempt.attempt_id});if(callError)throw callError;responseQueues.current.clear();setNotice('Your attempt has been submitted. Results will appear when released.');setAttempt(null);await reload();}
    catch(cause){setError(cause instanceof Error?cause.message:'Attempt submission could not be confirmed. Retry while connected.');}
    finally{submitting.current=false;setBusy(false);}
  },[attempt,reload,responses,reviewed]);
  async function loadAnswerReview(attemptId:string){
    setBusy(true);setError('');
    try{const {data,error:callError}=await requireSupabase().rpc('get_published_assessment_review',{p_attempt_id:attemptId});if(callError)throw callError;setAnswerReviews((current)=>({...current,[attemptId]:(data??[]) as AnswerReview[]}));}
    catch(cause){setError(cause instanceof Error?cause.message:'Answer review is unavailable.');}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    if(!attempt)return;
    const update=()=>setSecondsLeft(Math.max(0,Math.floor((new Date(attempt.deadline_at).getTime()-Date.now())/1000)));
    update();const timer=window.setInterval(update,1000);return()=>window.clearInterval(timer);
  },[attempt]);
  useEffect(()=>{if(attempt&&secondsLeft===0&&Date.now()>=new Date(attempt.deadline_at).getTime())void finishAttempt();},[attempt,secondsLeft,finishAttempt,networkTick]);
  useEffect(()=>{
    if(!attempt)return;
    if(skipSave.current){skipSave.current=false;return;}
    const timer=window.setTimeout(()=>{
      const questions=attempt.questions.filter((question)=>Object.hasOwn(responses,question.question_id)||reviewed.includes(question.question_id));
      if(!questions.length)return;
      setSaveState('Saving answers…');
      const saves=questions.map((question)=>{
        const prior=responseQueues.current.get(question.question_id)??Promise.resolve();
        const next=prior.catch(()=>undefined).then(async()=>{
          const {error:saveError}=await requireSupabase().rpc('save_assessment_response',{p_attempt_id:attempt.attempt_id,p_question_id:question.question_id,p_response:responses[question.question_id]??null,p_is_reviewed:reviewed.includes(question.question_id)});
          if(saveError)throw saveError;
        });
        responseQueues.current.set(question.question_id,next);
        return next;
      });
      void Promise.all(saves).then(()=>{setSaveState('Answers saved');setError('');})
        .catch((cause:unknown)=>{setSaveState('Save failed');setError(cause instanceof Error?cause.message:'Answers could not be saved. Check your connection.');});
    },600);
    return()=>window.clearTimeout(timer);
  },[attempt,responses,reviewed]);
  useEffect(()=>{const online=()=>{setNetworkTick((value)=>value+1);if(attempt){skipSave.current=false;setResponses((current)=>({...current}));}};window.addEventListener('online',online);return()=>window.removeEventListener('online',online);},[attempt]);

  async function createAssessment(event:FormEvent){
    event.preventDefault();setBusy(true);setError('');
    try{
      const offering=selectedTeachingUnit;if(!offering)throw new Error('Choose an active unit offering allocated to your lecturer account.');
      const component=assessmentComponents.find((row)=>row.id===assessmentComponentId);
      if(kind!=='quiz'&&!component)throw new Error('Choose the matching assessment component from the active unit weighting plan.');
      if(component&&component.component_type!==kind)throw new Error('The selected component must match the assessment type.');
      const {data:created,error:insertError}=await requireSupabase().from('assessments').insert({unit_offering_id:offering.id,institution_id:offering.institution_id,programme_id:offering.programme_id,learning_level_id:offering.learning_level_id,created_by:(await requireSupabase().auth.getUser()).data.user?.id,unit_name:offering.academic_units.name,study_year:String(offering.year_of_study),semester:offering.institution_academic_terms.semester,academic_year:offering.institution_academic_terms.academic_year,title:title.trim(),assessment_type:kind,instructions:instructions.trim(),opens_at:opens?new Date(opens).toISOString():null,closes_at:closes?new Date(closes).toISOString():null,duration_minutes:Number(duration),max_attempts:Number(maxAttempts),total_marks:component?.maximum_marks??0,status:'draft'}).select('id').single();
      if(insertError)throw insertError;
      if(component){const {error:assignError}=await requireSupabase().rpc('assign_assessment_component',{p_assessment_id:created.id,p_component_id:component.id});if(assignError)throw assignError;}
      setNotice('Assessment created. Add its questions, review the paper, then commit and publish.');setTitle('');setInstructions('');setAssessmentComponentId('');setSelectedAssessment(created.id);setLecturerView('build');setBankLoaded(false);setQuestionSetSaved(false);await reload();
    }catch(cause){setError(cause instanceof Error?cause.message:'Assessment draft could not be created.');}finally{setBusy(false);}
  }
  async function loadBank(item:Assessment){
    setSelectedAssessment(item.id);setError('');
    try{let query=requireSupabase().from('assessment_questions').select('id,question_type,prompt,options,marks,topic').eq('institution_id',item.institution_id).eq('unit_name',item.unit_name).in('status',['draft','published']);query=item.unit_offering_id?query.eq('unit_offering_id',item.unit_offering_id):query.is('unit_offering_id',null);const {data,error:queryError}=await query.order('created_at',{ascending:false});if(queryError)throw queryError;setBank((data??[]) as ExamQuestion[]);setBankLoaded(true);const {data:items,error:itemError}=await requireSupabase().from('assessment_items').select('question_id').eq('assessment_id',item.id);if(itemError)throw itemError;setPickedQuestions((items??[]).map((row)=>row.question_id));setQuestionSetSaved(true);}
    catch(cause){setError(cause instanceof Error?cause.message:'Question bank could not be loaded.');}
  }
  async function createQuestion(event:FormEvent){
    event.preventDefault();setBusy(true);setError('');
    try{
      const offering=selectedTeachingUnit;if(!offering)throw new Error('Choose an active unit offering allocated to your lecturer account.');
      let options:{id:string;text:string}[]=[];let key:unknown=null;
      if(questionType==='multiple_choice'||questionType==='multiple_select'){options=jsonChoices(optionText);if(options.length<2)throw new Error('Add at least two answer options.');const indexes=correctAnswer.split(',').map((value)=>value.trim().toUpperCase());const ids=indexes.map((value)=>options.find((option)=>option.id===value)?.id);if(ids.some((value)=>!value))throw new Error('Correct answer must use option labels shown, such as A or A,C.');key=questionType==='multiple_select'?ids:ids[0];}
      if(questionType==='true_false')key=correctAnswer==='true';
      const auth=(await requireSupabase().auth.getUser()).data.user;if(!auth)throw new Error('Sign in to create questions.');
      const {data,error:insertError}=await requireSupabase().from('assessment_questions').insert({unit_offering_id:offering.id,institution_id:offering.institution_id,author_id:auth.id,unit_name:offering.academic_units.name,programme_id:offering.programme_id,learning_level_id:offering.learning_level_id,semester:offering.institution_academic_terms.semester,topic:questionTopic.trim()||null,question_type:questionType,prompt:questionPrompt.trim(),options,marks:Number(questionMarks),status:'draft'}).select('id').single();if(insertError)throw insertError;
      if(key!==null){const {error:keyError}=await requireSupabase().rpc('save_assessment_question_key',{p_question_id:data.id,p_correct_answer:key,p_explanation:null});if(keyError)throw keyError;}
      setQuestionPrompt('');setOptionText('');setNotice('Question saved to your authorised question bank.');if(selected)await loadBank(selected);
    }catch(cause){setError(cause instanceof Error?cause.message:'Question could not be saved.');}finally{setBusy(false);}
  }
  async function attachQuestions(){
    if(!selected||pickedQuestions.length===0)return;setBusy(true);setError('');
    try{const {error:saveError}=await requireSupabase().rpc('replace_assessment_question_set',{p_assessment_id:selected.id,p_question_ids:pickedQuestions});if(saveError)throw saveError;setQuestionSetSaved(true);setNotice('Question set saved.');}
    catch(cause){setError(cause instanceof Error?cause.message:'Questions could not be added to this assessment.');}finally{setBusy(false);}
  }
  async function publishAssessment(item:Assessment){setBusy(true);setError('');try{const {error:callError}=await requireSupabase().rpc('publish_assessment',{p_assessment_id:item.id});if(callError)throw callError;setNotice('Assessment committed and published.');setLecturerView('manage');setSelectedAssessment('');await reload();}catch(cause){setError(cause instanceof Error?cause.message:'Assessment could not be published.');}finally{setBusy(false);}}
  async function setStatus(item:Assessment,status:string){setBusy(true);setError('');try{const {error:callError}=await requireSupabase().rpc('set_assessment_status',{p_assessment_id:item.id,p_status:status});if(callError)throw callError;setNotice(`Assessment status updated to ${status}.`);await reload();}catch(cause){setError(cause instanceof Error?cause.message:'Assessment status could not be updated.');}finally{setBusy(false);}}
  async function savePassMark(item:Assessment){setBusy(true);setError('');try{const {error:queryError}=await requireSupabase().from('assessments').update({pass_marks:Number(passMark)}).eq('id',item.id).eq('status','draft');if(queryError)throw queryError;setNotice('Pass mark saved.');await reload();}catch(cause){setError(cause instanceof Error?cause.message:'Pass mark could not be saved.');}finally{setBusy(false);}}
  async function loadMarking(item:Assessment){
    setSelectedAssessment(item.id);setMarkingAttemptId('');setMarkItems([]);setMarkResponses({});setMarkInputs({});setError('');
    try{const {data,error:queryError}=await requireSupabase().from('assessment_attempts').select('id,assessment_id,attempt_number,started_at,deadline_at,submitted_at,status').eq('assessment_id',item.id).order('started_at',{ascending:false});if(queryError)throw queryError;setMarkingAttempts((data??[]) as AttemptRow[]);}
    catch(cause){setError(cause instanceof Error?cause.message:'Submitted attempts could not be loaded.');}
  }
  async function openMarking(row:AttemptRow){
    setMarkingAttemptId(row.id);setError('');
    try{
      const client=requireSupabase();
      const [q,r]=await Promise.all([
        client.from('assessment_attempt_items').select('question_id,position,question_type,prompt,options,marks').eq('attempt_id',row.id).order('position'),
        client.from('assessment_attempt_responses').select('question_id,response,auto_marks,manual_marks,feedback').eq('attempt_id',row.id)
      ]);
      if(q.error)throw q.error;if(r.error)throw r.error;
      const responseRows=(r.data??[]) as {question_id:string;response:unknown;auto_marks:number|null;manual_marks:number|null;feedback:string|null}[];
      setMarkItems((q.data??[]) as AttemptQuestion[]);
      setMarkResponses(Object.fromEntries(responseRows.map((item)=>[item.question_id,{response:item.response,auto_marks:item.auto_marks,manual_marks:item.manual_marks,feedback:item.feedback??''}])));
      setMarkInputs(Object.fromEntries(responseRows.filter((item)=>item.manual_marks!==null).map((item)=>[item.question_id,{marks:String(item.manual_marks),feedback:item.feedback??''}])));
    }catch(cause){setError(cause instanceof Error?cause.message:'Attempt answers could not be loaded.');}
  }
  async function grade(item:AttemptQuestion){
    const input=markInputs[item.question_id];
    if(!input||input.marks.trim()==='')return;
    const mark=Number(input.marks);
    if(!Number.isFinite(mark)||mark<0||mark>item.marks){setError(`Enter a mark from 0 to ${item.marks}.`);return;}
    setBusy(true);setError('');
    try{
      const {error:callError}=await requireSupabase().rpc('grade_assessment_response',{p_attempt_id:markingAttemptId,p_question_id:item.question_id,p_marks:mark,p_feedback:input.feedback});
      if(callError)throw callError;
      setNotice('Mark saved.');
      const attemptRow=markingAttempts.find((row)=>row.id===markingAttemptId);
      if(selected)await loadMarking(selected);
      if(attemptRow)await openMarking(attemptRow);
    }catch(cause){setError(cause instanceof Error?cause.message:'Mark could not be saved.');}
    finally{setBusy(false);}
  }
  async function releaseResults(item:Assessment){
    setBusy(true);setError('');setNotice('');
    try{
      const {error:callError}=await requireSupabase().rpc('publish_assessment_results',{p_assessment_id:item.id});
      if(callError)throw callError;
      setNotice('Results released to students.');
      await reload();
      const refreshed=assessments.find((row)=>row.id===item.id);
      if(refreshed)await loadMarking(refreshed);
    }catch(cause){setError(cause instanceof Error?cause.message:'Results could not be released. Confirm all attempts have been submitted and marked.');}
    finally{setBusy(false);}
  }

  const pendingMarkingCount=markingAttempts.filter((row)=>['in_progress','needs_marking'].includes(row.status)).length;
  const manualQuestions=markItems.filter((item)=>['short_answer','structured','essay','clinical_scenario'].includes(item.question_type));
  const completedManualCount=manualQuestions.filter((item)=>markResponses[item.question_id]?.manual_marks!==null&&markResponses[item.question_id]?.manual_marks!==undefined).length;
  const readyToRelease=markingAttempts.length>0&&pendingMarkingCount===0;

  if(role==='student'){
    if(attempt&&current){const mm=Math.floor(secondsLeft/60),ss=secondsLeft%60;const response=responses[current.question_id];const setResponse=(next:unknown)=>setResponses((existing)=>({...existing,[current.question_id]:next}));
      return <div className="module-workspace"><Eyebrow>TIMED ASSESSMENT · {selected?.unit_name}</Eyebrow><h1>{selected?.title??'Assessment'}</h1><Card><strong aria-live="polite">Time remaining {mm}:{String(ss).padStart(2,'0')}</strong><p>{saveState||'Responses save automatically.'} · Question {questionIndex+1} of {attempt.questions.length}</p><p>{selected?.instructions}</p></Card><Card><h2>{current.prompt}</h2><p className="muted">{current.marks} marks · {current.question_type.replaceAll('_',' ')}</p>
        {current.question_type==='multiple_choice'&&current.options.map((option)=><label className="list-row" key={option.id}><input type="radio" name={`answer-${current.question_id}`} checked={response===option.id} onChange={()=>setResponse(option.id)}/><span>{option.id}. {option.text}</span></label>)}
        {current.question_type==='multiple_select'&&current.options.map((option)=><label className="list-row" key={option.id}><input type="checkbox" checked={Array.isArray(response)&&response.includes(option.id)} onChange={(event)=>{const chosen=Array.isArray(response)?response as string[]:[];setResponse(event.target.checked?[...chosen,option.id]:chosen.filter((value)=>value!==option.id));}}/><span>{option.id}. {option.text}</span></label>)}
        {current.question_type==='true_false'&&['true','false'].map((value)=><label className="list-row" key={value}><input type="radio" name={`answer-${current.question_id}`} checked={response=== (value==='true')} onChange={()=>setResponse(value==='true')}/><span>{value==='true'?'True':'False'}</span></label>)}
        {['short_answer','structured','essay','clinical_scenario'].includes(current.question_type)&&<textarea rows={current.question_type==='short_answer'?4:10} style={inputStyle} value={typeof response==='string'?response:''} onChange={(event)=>setResponse(event.target.value)} aria-label="Your answer"/>}
        <label className="list-row"><input type="checkbox" checked={reviewed.includes(current.question_id)} onChange={(event)=>setReviewed((items)=>event.target.checked?[...new Set([...items,current.question_id])]:items.filter((id)=>id!==current.question_id))}/><span>Mark for review</span></label>
        <div className="button-row"><Button disabled={questionIndex===0} onClick={()=>setQuestionIndex((i)=>i-1)}>Previous</Button><Button disabled={questionIndex>=attempt.questions.length-1} onClick={()=>setQuestionIndex((i)=>i+1)}>Next</Button><Button variant="primary" disabled={busy} onClick={()=>void finishAttempt()}>Submit assessment</Button></div>
      </Card><Card><h2>Question navigation</h2><div className="button-row">{attempt.questions.map((item,index)=><Button key={item.question_id} aria-current={index===questionIndex?'step':undefined} onClick={()=>setQuestionIndex(index)}>{index+1}{reviewed.includes(item.question_id)?' · Review':responses[item.question_id]!==undefined?' · Answered':' · Blank'}</Button>)}</div></Card>{error&&<p role="alert" className="identity-error">{error}</p>}</div>;
    }
    return <div className="module-workspace"><Eyebrow>ASSESSMENT AND RESULTS</Eyebrow><h1>Examination Centre</h1>{enrolledUnitLabel&&<Card><h2>My enrolled units</h2><p>{enrolledUnitLabel}</p></Card>}{notice&&<p role="status" className="identity-success">{notice}</p>}{error&&<p role="alert" className="identity-error">{error}</p>}{loading?<Card><p role="status">Loading assigned assessments…</p></Card>:assessments.length===0?<EmptyState title="No assessments assigned">Published assessments for your active academic enrolment will appear here.</EmptyState>:assessments.map((item)=><Card key={item.id}><Eyebrow>{item.unit_name} · {item.assessment_type}</Eyebrow><h2>{item.title}</h2><p>{item.instructions}</p><p>Available: {localDate(item.opens_at)} — {localDate(item.closes_at)} · {item.duration_minutes} minutes · {item.max_attempts} attempt(s)</p>{attempts.filter((row)=>row.assessment_id===item.id).map((row)=><p key={row.id}>Attempt {row.attempt_number}: {row.status.replaceAll('_',' ')}{row.submitted_at?` · ${localDate(row.submitted_at)}`:''}</p>)}{results.filter((row)=>row.assessment_id===item.id&&row.published_at).map((result)=><div key={result.attempt_id}><p><strong>Released result:</strong> {result.score} / {result.total_marks} ({result.total_marks?`${((Number(result.score??0)/Number(result.total_marks))*100).toFixed(1)}%`:'—'}){result.grade_label?` · ${result.grade_label}${result.grade_classification?` · ${result.grade_classification}`:''}`:result.passed===null?'':result.passed?' · Pass':' · Not passed'}</p><div className="button-row"><Button variant="secondary" onClick={()=>downloadReportPdf({title:'Examination result report',subtitle:`${item.title} · ${item.unit_name}`,headers:['Result item','Details'],rows:[['Assessment',result.title],['Unit',result.unit_name],['Assessment type',result.assessment_type],['Date submitted',localDate(result.submitted_at)],['Score',String(result.score??'Not released')],['Maximum marks',String(result.total_marks)],['Percentage',result.total_marks?`${((Number(result.score??0)/Number(result.total_marks))*100).toFixed(1)}%`:'—'],['Grade',result.grade_label??'—'],['Classification',result.grade_classification??'—'],['Outcome',result.grade_outcome??(result.passed===null?'—':result.passed?'Pass':'Not passed')],['Feedback',result.feedback??'—'],['Published',localDate(result.published_at)]],footer:'This report contains a result released by your institution. Contact the academic office if you believe any result is incorrect.'})}>Download PDF</Button><Button variant="secondary" onClick={()=>downloadReportCsv(`exam-result-${result.assessment_id}.csv`,['Assessment','Unit','Type','Submitted','Score','Maximum marks','Percentage','Grade','Classification','Outcome','Feedback','Published'],[[result.title,result.unit_name,result.assessment_type,localDate(result.submitted_at),String(result.score??''),String(result.total_marks),result.total_marks?`${((Number(result.score??0)/Number(result.total_marks))*100).toFixed(1)}%`:'',result.grade_label??'',result.grade_classification??'',result.grade_outcome??(result.passed===null?'':result.passed?'Pass':'Not passed'),result.feedback??'',localDate(result.published_at)]])}>Export CSV</Button></div><p>Undertaken: {localDate(result.submitted_at)}</p>{result.feedback&&<p>{result.feedback}</p>}{item.reveal_answers&&<><Button disabled={busy} onClick={()=>void loadAnswerReview(result.attempt_id)}>Review answers</Button>{answerReviews[result.attempt_id]?.map((review)=><div className="panel" key={review.question_id}><strong>{review.prompt}</strong><p>Your answer: {JSON.stringify(review.response)??'No response'}</p><p>Correct answer: {JSON.stringify(review.correct_answer)}</p>{review.explanation&&<p>{review.explanation}</p>}</div>)}</>}</div>)}{(()=>{const active=attempts.find((row)=>row.assessment_id===item.id&&row.status==='in_progress');const used=attempts.filter((row)=>row.assessment_id===item.id).length;const isOpen=['published','scheduled'].includes(item.status)&&(!item.opens_at||new Date(item.opens_at).getTime()<=Date.now())&&(!item.closes_at||new Date(item.closes_at).getTime()>Date.now());return <Button variant="primary" disabled={busy||(!active&&(!isOpen||used>=item.max_attempts))} onClick={()=>void startAttempt(item)}>{active?'Resume attempt':isOpen&&used<item.max_attempts?'Start assessment':item.status==='suspended'?'Suspended':'Unavailable'}</Button>;})()}</Card>)}</div>;
  }

  const selectedQuestions = bank.filter((question)=>pickedQuestions.includes(question.id));
  const selectedMarks = selectedQuestions.reduce((sum,question)=>sum+Number(question.marks||0),0);

  return <div className="module-workspace">
    <Eyebrow>TUTOR ASSESSMENTS</Eyebrow>
    <h1>Examination Centre</h1>
    {error&&<p role="alert" className="identity-error">{error}</p>}
    {notice&&<p role="status" className="identity-success">{notice}</p>}
    <div className="button-row" aria-label="Assessment workflow">
      <Button variant={lecturerView==='create'?'primary':'secondary'} onClick={()=>setLecturerView('create')}>New assessment</Button>
      <Button variant={lecturerView==='build'?'primary':'secondary'} disabled={!selectedAssessment} onClick={()=>setLecturerView('build')}>Build and commit</Button>
      <Button variant={lecturerView==='manage'?'primary':'secondary'} onClick={()=>setLecturerView('manage')}>Manage assessments</Button>
    </div>

    {lecturerView==='create'&&<Card>
      <h2>New assessment</h2>
      <form onSubmit={(event)=>void createAssessment(event)}>
        <label className="field-label">Allocated unit<select style={inputStyle} value={unitOfferingId} onChange={(event)=>setUnitOfferingId(event.target.value)} required><option value="">Choose unit</option>{teachingUnits.map((row)=><option key={row.unit_offering_id} value={row.unit_offering_id}>{row.institution_unit_offerings.academic_units.code} · {row.institution_unit_offerings.academic_units.name} — {row.institution_unit_offerings.programmes.name}, {row.institution_unit_offerings.learning_levels.name}, {row.institution_unit_offerings.institution_academic_terms.academic_year} {row.institution_unit_offerings.institution_academic_terms.semester} · {row.institution_unit_offerings.class_name||'General class'}</option>)}</select></label>
        {selectedTeachingUnit&&<p className="muted">{selectedTeachingUnit.programmes.name} · {selectedTeachingUnit.learning_levels.name} · Year {selectedTeachingUnit.year_of_study} · {selectedTeachingUnit.institution_academic_terms.academic_year}, {selectedTeachingUnit.institution_academic_terms.semester}</p>}
        <label className="field-label">Title<input style={inputStyle} required value={title} onChange={(event)=>setTitle(event.target.value)} /></label>
        <label className="field-label">Type<select style={inputStyle} value={kind} onChange={(event)=>{setKind(event.target.value as typeof kind);setAssessmentComponentId('');}}><option value="cat">CAT</option><option value="examination">Examination</option><option value="quiz">Quiz</option></select></label>
        {kind!=='quiz'&&<label className="field-label">Assessment component<select style={inputStyle} value={assessmentComponentId} onChange={(event)=>setAssessmentComponentId(event.target.value)}><option value="">Choose component</option>{assessmentComponents.filter((component)=>component.component_type===kind).map((component)=><option key={component.id} value={component.id}>{component.component_name} · {component.weighting_percentage}% · Maximum {component.maximum_marks}</option>)}</select></label>}
        <label className="field-label">Instructions<textarea style={inputStyle} rows={3} value={instructions} onChange={(event)=>setInstructions(event.target.value)} /></label>
        <label className="field-label">Opens<input style={inputStyle} type="datetime-local" value={opens} onChange={(event)=>setOpens(event.target.value)} /></label>
        <label className="field-label">Closes<input style={inputStyle} type="datetime-local" value={closes} onChange={(event)=>setCloses(event.target.value)} /></label>
        <label className="field-label">Duration (minutes)<input style={inputStyle} type="number" min="1" max="600" value={duration} onChange={(event)=>setDuration(event.target.value)} /></label>
        <label className="field-label">Maximum attempts<input style={inputStyle} type="number" min="1" max="10" value={maxAttempts} onChange={(event)=>setMaxAttempts(event.target.value)} /></label>
        <Button variant="primary" type="submit" disabled={busy||!teachingUnits.length||!unitOfferingId||(kind!=='quiz'&&!assessmentComponentId)}>Continue to questions</Button>
      </form>
    </Card>}

    {lecturerView==='build'&&<Card>
      {loading?<p>Loading assessment…</p>:!selected?<EmptyState title="Select an assessment">Create an assessment or choose a draft from Manage assessments.</EmptyState>:<>
        <h2>{selected.title}</h2>
        <p className="muted">{selected.unit_name} · {selected.assessment_type.toUpperCase()} · {selected.study_year?'Year '+selected.study_year+' · ':''}{selected.academic_year??''} {selected.semester??''}</p>
        <div className="button-row">
          <Button variant="secondary" onClick={()=>void loadBank(selected)}>Load question bank</Button>
          <Button variant="secondary" onClick={()=>setLecturerView('manage')}>Back to assessments</Button>
        </div>
        {bankLoaded&&<>
          <h3>Question bank</h3>
          {bank.length===0?<p>No questions are available for this unit yet.</p>:bank.map((question)=><label className="list-row" key={question.id}><input type="checkbox" checked={pickedQuestions.includes(question.id)} onChange={(event)=>{setPickedQuestions((current)=>event.target.checked?[...current,question.id]:current.filter((id)=>id!==question.id));setQuestionSetSaved(false);}}/><span>{question.prompt}<small>{question.topic?' · '+question.topic:''} · {question.marks} marks</small></span></label>)}
          <div className="panel">
            <strong>{pickedQuestions.length} questions · {selectedMarks} marks</strong>
            <Button variant="secondary" disabled={busy||pickedQuestions.length===0} onClick={()=>void attachQuestions()}>Save question set</Button>
            {questionSetSaved&&pickedQuestions.length>0&&<p className="muted">Question set saved.</p>}
          </div>
        </>}
        <details>
          <summary>Add a new question to the bank</summary>
          <form onSubmit={(event)=>void createQuestion(event)}>
            <label className="field-label">Question type<select style={inputStyle} value={questionType} onChange={(event)=>setQuestionType(event.target.value)}>{[['multiple_choice','Multiple choice'],['multiple_select','Multiple select'],['true_false','True or false'],['short_answer','Short answer'],['structured','Structured'],['essay','Essay'],['clinical_scenario','Clinical scenario']].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
            <label className="field-label">Question<textarea style={inputStyle} required rows={3} value={questionPrompt} onChange={(event)=>setQuestionPrompt(event.target.value)} /></label>
            <label className="field-label">Topic<input style={inputStyle} value={questionTopic} onChange={(event)=>setQuestionTopic(event.target.value)} /></label>
            <label className="field-label">Marks<input style={inputStyle} type="number" min="0.01" step="0.01" value={questionMarks} onChange={(event)=>setQuestionMarks(event.target.value)} /></label>
            {['multiple_choice','multiple_select'].includes(questionType)&&<><label className="field-label">Options (one per line)<textarea style={inputStyle} rows={4} value={optionText} onChange={(event)=>setOptionText(event.target.value)} /></label><label className="field-label">Correct option label(s)<input style={inputStyle} value={correctAnswer} onChange={(event)=>setCorrectAnswer(event.target.value)} placeholder="A or A,C" /></label></>}
            {questionType==='true_false'&&<label className="field-label">Correct answer<select style={inputStyle} value={correctAnswer} onChange={(event)=>setCorrectAnswer(event.target.value)}><option value="true">True</option><option value="false">False</option></select></label>}
            <Button type="submit" variant="primary" disabled={busy||!unitOfferingId}>Add question</Button>
          </form>
        </details>
        <div className="panel">
          <h3>Review paper</h3>
          <p>{pickedQuestions.length} questions · {selectedMarks} marks · {selected.duration_minutes} minutes</p>
          {selectedQuestions.map((question,index)=><div className="list-row" key={question.id}><div><b>Question {index+1}</b><p>{question.prompt}</p><small>{question.marks} marks</small></div></div>)}
          <label className="field-label">Pass mark (optional)<input style={inputStyle} type="number" min="0" max={selectedMarks} step="0.01" value={passMark} onChange={(event)=>setPassMark(event.target.value)} /></label>
          <Button variant="secondary" disabled={busy||selected.status!=='draft'||!passMark} onClick={()=>void savePassMark(selected)}>Save pass mark</Button>
          <Button variant="primary" disabled={busy||selected.status!=='draft'||!bankLoaded||pickedQuestions.length===0||!questionSetSaved} onClick={()=>void publishAssessment(selected)}>Commit &amp; publish</Button>
        </div>
      </>}
    </Card>}

    {lecturerView==='manage'&&<Card>
      <h2>Manage assessments</h2>
      {loading?<p>Loading assessments…</p>:assessments.length===0?<EmptyState title="No assessments yet">Your created assessments will appear here.</EmptyState>:assessments.map((item)=><div className="list-row" key={item.id}><div><b>{item.title}</b><small>{item.unit_name} · {item.assessment_type.toUpperCase()} · {item.status} · {item.total_marks} marks</small></div>
        {item.status==='draft'&&<Button onClick={()=>{setSelectedAssessment(item.id);setLecturerView('build');setBankLoaded(false);setQuestionSetSaved(false);}}>Continue building</Button>}
        <Button onClick={()=>void loadMarking(item)}>Attempts and marking</Button>
        <span className="muted">Written responses are marked by the tutor. Results are released after marking is complete.</span>
        <Button disabled={busy||!['published','scheduled'].includes(item.status)} onClick={()=>void setStatus(item,'suspended')}>Suspend</Button>
        <Button disabled={busy||!['published','scheduled','suspended'].includes(item.status)} onClick={()=>void setStatus(item,'closed')}>Close</Button>
        <Button disabled={busy||item.status!=='suspended'} onClick={()=>void setStatus(item,item.opens_at&&new Date(item.opens_at).getTime()>Date.now()?'scheduled':'published')}>Resume</Button>
      </div>)}
    </Card>}

    {selected&&lecturerView==='manage'&&<Card>
      <h2>Marking · {selected.title}</h2>
      <p className="muted">{markingAttempts.length} attempt(s) · {pendingMarkingCount} awaiting submission or marking</p>
      {markingAttempts.length===0?<EmptyState title="No student attempts yet">Submitted attempts will appear here for marking.</EmptyState>:markingAttempts.map((row)=><div className="list-row" key={row.id}><div><b>Attempt {row.attempt_number}</b><small>{row.status.replaceAll('_',' ')} · {row.submitted_at?localDate(row.submitted_at):'Not submitted'}</small></div><Button onClick={()=>void openMarking(row)}>Mark attempt</Button></div>)}
      {markingAttemptId&&<section aria-label="Selected attempt marking">
        <h3>Attempt marking</h3>
        <p className="muted">{completedManualCount} of {manualQuestions.length} written responses marked</p>
        {markItems.map((item,index)=>{
          const isManual=['short_answer','structured','essay','clinical_scenario'].includes(item.question_type);
          const response=markResponses[item.question_id];
          return <div className="panel" key={item.question_id}>
            <strong>Question {index+1} · {item.marks} marks</strong>
            <p>{item.prompt}</p>
            <p><b>Student response</b></p>
            <p>{response?.response===null||response?.response===undefined?'No response submitted':typeof response.response==='string'?response.response:JSON.stringify(response.response)}</p>
            {isManual?<>
              <label className="field-label">Mark (out of {item.marks})<input style={inputStyle} type="number" min="0" max={item.marks} step="0.01" value={markInputs[item.question_id]?.marks??''} onChange={(event)=>setMarkInputs((current)=>({...current,[item.question_id]:{marks:event.target.value,feedback:current[item.question_id]?.feedback??''}}))}/></label>
              <label className="field-label">Feedback<textarea style={inputStyle} rows={2} value={markInputs[item.question_id]?.feedback??''} onChange={(event)=>setMarkInputs((current)=>({...current,[item.question_id]:{marks:current[item.question_id]?.marks??'',feedback:event.target.value}}))}/></label>
              <Button disabled={busy||markInputs[item.question_id]?.marks===undefined||markInputs[item.question_id]?.marks.trim()===''} onClick={()=>void grade(item)}>Save mark</Button>
              {response?.manual_marks!==null&&response?.manual_marks!==undefined&&<small>Saved: {response.manual_marks} / {item.marks}</small>}
            </>:<p className="muted">Automatically marked · {response?.auto_marks??0} / {item.marks}</p>}
          </div>;
        })}
      </section>}
      <div className="panel">
        {selected.results_published_at?<strong>Results released {localDate(selected.results_published_at)}</strong>:<>
          <p>{readyToRelease?'All attempts are ready for result release.':'Results can be released after every attempt is submitted and all written answers are marked.'}</p>
          <Button variant="primary" disabled={busy||!readyToRelease} onClick={()=>void releaseResults(selected)}>Release results to students</Button>
        </>}
      </div>
    </Card>}
    {lecturerView==='manage'&&<PhysicalMarksWorkspace/>}
  </div>;
}
