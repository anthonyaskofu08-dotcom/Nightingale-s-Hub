import { useEffect, useRef, useState, type FormEvent } from 'react';
import { requireSupabase } from '../../services/supabase/client';
import type { ResearchProject } from '../../services/supabase/studentResearch';

type Message = { id: string; role: 'user' | 'assistant'; content: string; sources: Array<{title:string;url:string}>; created_at: string };

export default function ResearchConversation({ project }: { project: ResearchProject }) {
  const [messages,setMessages] = useState<Message[]>([]);
  const [draft,setDraft] = useState('');
  const [loading,setLoading] = useState(false);
  const [sending,setSending] = useState(false);
  const [error,setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active=true;
    setLoading(true);setError('');
    void requireSupabase().from('student_research_messages')
      .select('id,role,content,sources,created_at').eq('project_id',project.id)
      .order('created_at',{ascending:true}).then(({data,error:loadError})=>{
        if(!active)return;
        if(loadError)throw loadError;
        setMessages((data??[]) as Message[]);
      }).catch((cause:unknown)=>{if(active)setError(cause instanceof Error?cause.message:'Conversation history could not be loaded.');})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[project.id]);

  useEffect(()=>{endRef.current?.scrollIntoView({behavior:'smooth',block:'end'});},[messages,sending]);

  async function send(event:FormEvent){
    event.preventDefault();
    const message=draft.trim();
    if(!message||sending)return;
    setDraft('');setSending(true);setError('');
    const optimistic:Message={id:crypto.randomUUID(),role:'user',content:message,sources:[],created_at:new Date().toISOString()};
    setMessages(current=>[...current,optimistic]);
    try{
      const {data,error:invokeError}=await requireSupabase().functions.invoke('student-research-chat',{body:{project_id:project.id,message}});
      if(invokeError)throw invokeError;
      if(!data?.success||typeof data.answer!=='string')throw new Error(data?.error||'The research assistant could not answer.');
      const assistant:Message={id:crypto.randomUUID(),role:'assistant',content:data.answer,sources:Array.isArray(data.sources)?data.sources:[],created_at:new Date().toISOString()};
      setMessages(current=>[...current,assistant]);
    }catch(cause){
      setDraft(message);
      setError(cause instanceof Error?cause.message:'Message could not be sent.');
    }finally{setSending(false);}
  }

  return <section className="research-chat" aria-label="AI research conversation">
    <header className="research-chat-header"><div><span className="eyebrow">RESEARCH ASSISTANT</span><h2>Discuss your research</h2><p>Ask questions, challenge findings and explore evidence together.</p></div><span className="research-chat-status">AI assistant</span></header>
    <div className="research-chat-messages" aria-live="polite">
      {loading&&<p className="muted">Loading conversation…</p>}
      {!loading&&messages.length===0&&<div className="research-chat-welcome"><h3>What would you like to investigate?</h3><p>Start with your research question. You can ask follow-up questions and the assistant will use the conversation context.</p><div className="research-prompts">{['Help me narrow my research question','Find recent evidence on this topic','Compare the findings of relevant studies'].map(item=><button type="button" key={item} onClick={()=>setDraft(item)}>{item}</button>)}</div></div>}
      {messages.map(item=><article className={`research-message ${item.role}`} key={item.id}><span>{item.role==='user'?'You':"Nightingale's Hub Research Assistant"}</span><div className="research-message-content">{item.content}</div>{item.sources?.length>0&&<div className="research-message-sources"><strong>Sources</strong>{item.sources.map(source=><a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.title}</a>)}</div>}</article>)}
      {sending&&<article className="research-message assistant"><span> Nighingale's Hub Research Assistant</span><div className="research-thinking">Researching your question…</div></article>}
      <div ref={endRef}/>
    </div>
    {error&&<p className="identity-error" role="alert">{error}</p>}
    <form className="research-chat-composer" onSubmit={send}><textarea value={draft} onChange={event=>setDraft(event.target.value)} rows={2} maxLength={5000} placeholder="Message your research assistant…" aria-label="Message your research assistant" disabled={sending}/><div><small>Do not include patient-identifying information.</small><button className="button primary" type="submit" disabled={sending||!draft.trim()}>{sending?'Researching…':'Send'}</button></div></form>
  </section>;
}
