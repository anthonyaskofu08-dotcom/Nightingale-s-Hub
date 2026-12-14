import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Resource={id:string;title:string;subject:string|null};
type Conversation={id:string;title:string;updated_at:string};
type Message={id:string;role:'user'|'assistant';content:string;sources:{id:string;title:string;subject:string|null;published_at:string|null}[];created_at:string};

export default function StudentTutorWorkspace(){
  const [resources,setResources]=useState<Resource[]>([]);
  const [conversations,setConversations]=useState<Conversation[]>([]);
  const [conversationId,setConversationId]=useState('');
  const [messages,setMessages]=useState<Message[]>([]);
  const [question,setQuestion]=useState('');
  const [questionImage,setQuestionImage]=useState<File|null>(null);
  const [selectedResources,setSelectedResources]=useState<string[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  const loadConversations=useCallback(async()=>{
    const {data,error:queryError}=await requireSupabase().from('student_tutor_conversations').select('id,title,updated_at').order('updated_at',{ascending:false}).limit(50);
    if(queryError)throw queryError;
    setConversations((data??[]) as Conversation[]);
  },[]);
  useEffect(()=>{void(async()=>{setLoading(true);setError('');try{const client=requireSupabase();const [r,c]=await Promise.all([client.from('knowledge_library_resources').select('id,title,subject').eq('publication_status','published').order('published_at',{ascending:false,nullsFirst:false}).limit(250),client.from('student_tutor_conversations').select('id,title,updated_at').order('updated_at',{ascending:false}).limit(50)]);if(r.error)throw r.error;if(c.error)throw c.error;setResources((r.data??[]) as Resource[]);setConversations((c.data??[]) as Conversation[]);}catch(cause){setError(cause instanceof Error?cause.message:'Tutor workspace could not be loaded.');}finally{setLoading(false);}})();},[]);

  async function openConversation(id:string){setError('');setNotice('');setConversationId(id);try{const {data,error:queryError}=await requireSupabase().from('student_tutor_messages').select('id,role,content,sources,created_at').eq('conversation_id',id).order('created_at');if(queryError)throw queryError;setMessages((data??[]) as Message[]);const found=conversations.find((item)=>item.id===id);if(found)setSelectedResources([]);}catch(cause){setError(cause instanceof Error?cause.message:'Conversation could not be loaded.');}}
  function newConversation(){setConversationId('');setMessages([]);setSelectedResources([]);setQuestion('');setError('');setNotice('');}
  async function ask(event:FormEvent){
    event.preventDefault();
    const prompt=question.trim();
    if(prompt.length<5&&!questionImage){setError('Enter a question or attach an image of the assignment question.');return;}
    if(selectedResources.length===0){setError('Choose at least one approved learning resource so the answer can be grounded.');return;}
    if(questionImage && (!['image/jpeg','image/png','image/webp'].includes(questionImage.type) || questionImage.size>4*1024*1024)){setError('Choose a JPG, PNG or WebP image no larger than 4 MB.');return;}
    setBusy(true);setError('');setNotice('');
    const now=new Date().toISOString();
    const effectivePrompt=prompt || 'Please read the attached assignment question image, transcribe it, and provide a clear answer grounded in the selected approved learning resources. Use an APA-formatted structure for essay questions and a direct answer for ordinary questions.';
    const localQuestion:Message={id:`local-question-${now}`,role:'user',content:questionImage?`${effectivePrompt}\n[Attached image: ${questionImage.name}]`:effectivePrompt,sources:[],created_at:now};
    setMessages((current)=>[...current,localQuestion]);
    try{
      let imageDataUrl:string|null=null;
      if(questionImage){
        imageDataUrl=await new Promise<string>((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('The image could not be read.'));
          reader.onerror=()=>reject(new Error('The image could not be read.'));
          reader.readAsDataURL(questionImage);
        });
      }
      const {data,error:invokeError}=await requireSupabase().functions.invoke('student-nursing-tutor',{body:{question:effectivePrompt,resource_ids:selectedResources,conversation_id:conversationId||null,image_data_url:imageDataUrl}});
      if(invokeError)throw new Error(invokeError.message);
      if(!data||typeof data.answer!=='string'||!Array.isArray(data.sources)||!data.assessment||!Array.isArray(data.assessment.marking_scheme))throw new Error(typeof data?.error==='string'?data.error:'The tutor returned an incomplete answer or marking scheme.');
      const answer=data.answer as string;
      const sources=data.sources as Message['sources'];
      const assistant:Message={id:`local-answer-${now}`,role:'assistant',content:answer,sources,created_at:new Date().toISOString()};
      setMessages((current)=>[...current,assistant]);setQuestion('');setQuestionImage(null);
      const input=document.getElementById('nursing-tutor-image') as HTMLInputElement|null;if(input)input.value='';
      const assessment=data.assessment as {question_type:string;subject:string|null;unit_name:string|null;topic:string|null;difficulty:string;marks:number;model_answer:string;marking_scheme:Array<{criterion:string;marks:number;guidance?:string}>;explanation:string};
      const {data:conversation,error:saveError}=await requireSupabase().rpc('record_student_tutor_exchange',{p_conversation_id:conversationId||null,p_question:effectivePrompt,p_answer:answer,p_resource_ids:selectedResources,p_question_type:assessment.question_type,p_subject:assessment.subject,p_unit_name:assessment.unit_name,p_topic:assessment.topic,p_difficulty:assessment.difficulty,p_marks:assessment.marks,p_model_answer:assessment.model_answer,p_marking_scheme:assessment.marking_scheme,p_explanation:assessment.explanation});
      if(saveError)throw new Error(`Tutor reply received, but it could not be saved to your history: ${saveError.message}`);
      const id=conversation as string;setConversationId(id);setNotice('Reply saved to your tutor history.');await loadConversations();
    }catch(cause){setError(cause instanceof Error?cause.message:'Tutor response could not be completed.');}
    finally{setBusy(false);}
  }

  return <div className="module-workspace"><Eyebrow>AI NURSING TUTOR</Eyebrow><h1>Study with approved learning material</h1><p className="muted">Answers are grounded in the published resources you select. The tutor does not replace clinical supervision or local protocols.</p>{error&&<p role="alert" className="identity-error">{error}</p>}{notice&&<p role="status" className="identity-success">{notice}</p>}
    <div className="grid two"><Card><div className="section-heading"><h2>Your conversations</h2><Button onClick={newConversation}>New conversation</Button></div>{loading?<p role="status">Loading tutor workspace…</p>:conversations.length===0?<EmptyState title="No saved tutor conversations">Your saved question history will appear here.</EmptyState>:conversations.map((item)=><Button key={item.id} variant={item.id===conversationId?'primary':'secondary'} onClick={()=>void openConversation(item.id)}>{item.title}</Button>)}</Card>
      <Card><h2>Conversation</h2>{messages.length===0?<p className="muted">Choose approved material and ask a learning question.</p>:<div className="workspace-stack">{messages.map((message)=><article className="panel" key={message.id}><strong>{message.role==='user'?'You':'Nightingale Nursing Tutor'}</strong><p style={{whiteSpace:'pre-wrap'}}>{message.content}</p>{message.sources.length>0&&<div><small>Approved sources</small><ul>{message.sources.map((source)=><li key={source.id}>{source.title}{source.subject?` · ${source.subject}`:''}</li>)}</ul></div>}</article>)}</div>}
        <form onSubmit={(event)=>void ask(event)}><fieldset disabled={busy||loading} style={{border:0,padding:0,margin:0}}><legend className="field-label">Approved resources</legend>{resources.length===0?<p role="status">No published approved learning resources are available.</p>:<div className="workspace-stack">{resources.map((resource)=><label className="list-row" key={resource.id}><input type="checkbox" checked={selectedResources.includes(resource.id)} disabled={!selectedResources.includes(resource.id)&&selectedResources.length>=5} onChange={(event)=>setSelectedResources((current)=>event.target.checked?[...current,resource.id]:current.filter((id)=>id!==resource.id))}/><span>{resource.title}{resource.subject?` · ${resource.subject}`:''}</span></label>)}</div>}
          <label className="field-label" htmlFor="nursing-tutor-question">Your learning question</label><textarea id="nursing-tutor-question" className="field-input" rows={4} maxLength={5000} value={question} onChange={(event)=>setQuestion(event.target.value)} placeholder="Ask about a concept or describe what you need from the question image."/>
          <label className="field-label" htmlFor="nursing-tutor-image">Attach a photo or image of the assignment question (optional)</label><input id="nursing-tutor-image" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event)=>setQuestionImage(event.target.files?.[0]??null)}/>
          {questionImage&&<p className="muted">{questionImage.name} · {(questionImage.size/1024/1024).toFixed(2)} MB <button type="button" className="text-button" onClick={()=>{setQuestionImage(null);const input=document.getElementById('nursing-tutor-image') as HTMLInputElement|null;if(input)input.value='';}}>Remove image</button></p>}
          <p className="muted">Only upload assignment or learning questions. Do not upload patient records, names or identifying information. The tutor uses your selected approved Library resources.</p><Button variant="primary" type="submit" disabled={busy||resources.length===0||selectedResources.length===0||(question.trim().length<5&&!questionImage)}>{busy?'Generating and saving…':'Ask the tutor'}</Button>
        </fieldset></form>
      </Card></div>
    </div>;
}
