import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { createResearchProject, deleteResearchProject, listResearchProjects, updateResearchProject, type ResearchProject, type ResearchReference } from '../../services/supabase/studentResearch';
import { requireSupabase } from '../../services/supabase/client';
import { assignmentRepository, type AssignmentSubmission } from '../../services/repositories/assignmentRepository';
import { buildResearchDocx } from '../../services/docx/researchExport';
import ResearchConversation from './ResearchConversation';

type AssignmentBrief = { id:string; title:string; instructions:string; subject_name:string; due_at:string|null; status:string; allow_late_submissions:boolean };
const safeTags = new Set(['P','H1','H2','H3','STRONG','B','EM','I','U','UL','OL','LI','BLOCKQUOTE','BR','HR']);
function safeHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const visit = (root: Node) => [...root.childNodes].forEach((node) => {
    if (!(node instanceof Element)) return;
    if (!safeTags.has(node.tagName)) {
      if (['SCRIPT','STYLE','IFRAME','OBJECT','SVG'].includes(node.tagName)) node.remove();
      else node.replaceWith(...node.childNodes);
      return;
    }
    [...node.attributes].forEach((attribute) => node.removeAttribute(attribute.name));
    visit(node);
  });
  visit(doc.body);
  return doc.body.innerHTML;
}
function filename(title:string, fallback:string){return `${title.replace(/[^a-z0-9 -]/gi,'').trim()||fallback}.docx`;}
function docxBlob(project:ResearchProject,content:string){
  const bytes=buildResearchDocx({title:project.title,prompt:project.assignment_prompt,contentHtml:content,references:project.references_data});
  const buffer=new ArrayBuffer(bytes.byteLength);new Uint8Array(buffer).set(bytes);
  return new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
export default function StudentResearchWorkspace() {
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [assignments,setAssignments] = useState<AssignmentBrief[]>([]);
  const [mySubmissions,setMySubmissions] = useState<AssignmentSubmission[]>([]);
  const [linkedAssignmentId,setLinkedAssignmentId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [project, setProject] = useState<ResearchProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [submitting,setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [saveStatus, setSaveStatus] = useState('');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [refForm, setRefForm] = useState({ author: '', year: '', title: '', source: '', doiOrUrl: '' });
  const [words, setWords] = useState(0);
  const editor = useRef<HTMLDivElement>(null);
  const hydrated = useRef(false);
  const latest = useRef<ResearchProject | null>(null);
  const linkedAssignment=assignments.find((item)=>item.id===project?.linked_assignment_id);
  const linkedAssignmentOpen=linkedAssignment?.status==='published'&&(!linkedAssignment.due_at||new Date(linkedAssignment.due_at).getTime()>Date.now()||linkedAssignment.allow_late_submissions);

  useEffect(() => {
    let active = true;
    void Promise.all([listResearchProjects(),requireSupabase().from('assignments').select('id,title,instructions,subject_name,due_at,status,allow_late_submissions').in('status',['published','closed']).order('due_at',{ascending:true,nullsFirst:false}),assignmentRepository.listMySubmissions()]).then(([items,assignmentResult,submissionRows])=>{
      if(!active)return;
      if(assignmentResult.error)throw assignmentResult.error;
      setProjects(items);setSelectedId(items[0]?.id??'');setAssignments((assignmentResult.data??[]) as AssignmentBrief[]);setMySubmissions(submissionRows);
    }).catch((cause:unknown)=>{if(active)setError(cause instanceof Error?cause.message:'Research projects or assignments could not be loaded.');})
      .finally(()=>{if(active)setLoading(false);});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const item = projects.find((entry) => entry.id === selectedId) ?? null;
    setProject(item); latest.current = item; hydrated.current = false;
    if (editor.current) editor.current.innerHTML = safeHtml(item?.editor_html ?? '');
    setWords((item?.editor_html ?? '').replace(/<[^>]*>/g, ' ').trim().split(/\s+/).filter(Boolean).length);
    if (item) requestAnimationFrame(() => { hydrated.current = true; });
  }, [projects, selectedId]);
  useEffect(() => {
    if (!project || !hydrated.current) return;
    const timer = window.setTimeout(() => {
      const item = latest.current;
      if (!item) return;
      setSaveStatus('Saving…');
      void updateResearchProject(item.id, { title: item.title, assignment_prompt: item.assignment_prompt, outline: item.outline, editor_html: safeHtml(editor.current?.innerHTML ?? item.editor_html), references_data: item.references_data })
        .then(() => { setSaveStatus('Saved'); setError(''); })
        .catch((cause: unknown) => { setSaveStatus('Save failed'); setError(cause instanceof Error ? cause.message : 'The draft could not be saved.'); });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [project]);
  function patch(changes: Partial<ResearchProject>) {
    setProject((current) => {
      if (!current) return current;
      const next = { ...current, ...changes }; latest.current = next; return next;
    });
    setProjects((current) => current.map((entry) => entry.id === selectedId ? { ...entry, ...changes } : entry));
  }
  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { const item = await createResearchProject({ title, prompt, linkedAssignmentId:linkedAssignmentId||null }); setProjects((current) => [item, ...current]); setSelectedId(item.id); setTitle(''); setPrompt(''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Project could not be created.'); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!project || !window.confirm(`Delete “${project.title}”?`)) return;
    setBusy(true);
    try { await deleteResearchProject(project.id); const rest = projects.filter((item) => item.id !== project.id); setProjects(rest); setSelectedId(rest[0]?.id ?? ''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Project could not be deleted.'); }
    finally { setBusy(false); }
  }
  function command(name: string, value?: string) {
    editor.current?.focus(); document.execCommand(name, false, value);
    if (!editor.current || !project) return;
    patch({ editor_html: safeHtml(editor.current.innerHTML) });
    setWords(editor.current.innerText.trim().split(/\s+/).filter(Boolean).length);
  }
  function addReference(event: FormEvent) {
    event.preventDefault(); if (!project || !refForm.author.trim() || !refForm.title.trim()) return;
    const reference: ResearchReference = { ...refForm, id: crypto.randomUUID() };
    patch({ references_data: [...project.references_data, reference] });
    setRefForm({ author: '', year: '', title: '', source: '', doiOrUrl: '' });
  }
  function exportDocument() {
    if (!project) return;
    const url = URL.createObjectURL(docxBlob(project,safeHtml(editor.current?.innerHTML ?? project.editor_html)));
    const link = document.createElement('a'); link.href = url; link.download = filename(project.title,'research-draft'); link.click(); window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function submitResearchDraft(){
    if(!project?.linked_assignment_id){setError('Link this research project to a published assignment before submitting it.');return;}
    const assignment=assignments.find((item)=>item.id===project.linked_assignment_id);if(!assignment){setError('The linked assignment is no longer available to your account.');return;}
    const content=safeHtml(editor.current?.innerHTML??project.editor_html);if(!new DOMParser().parseFromString(content,'text/html').body.textContent?.trim()&&!project.references_data.length){setError('Add your answer or references before submitting.');return;}
    setSubmitting(true);setError('');setSaveStatus('Saving before submission…');
    try{await updateResearchProject(project.id,{title:project.title,assignment_prompt:project.assignment_prompt,outline:project.outline,editor_html:content,references_data:project.references_data});const file=new File([docxBlob(project,content)],filename(project.title,'assignment-answer'),{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});const submitted=await assignmentRepository.submitAssignment({assignment_id:assignment.id,file});setMySubmissions((current)=>[submitted,...current]);setSaveStatus('Saved and submitted');}
    catch(cause){setSaveStatus('Draft saved locally to your workspace');setError(cause instanceof Error?cause.message:'Submission could not be completed. Your research draft remains saved.');}
    finally{setSubmitting(false);}
  }
  return <div className="module-workspace">
    <Eyebrow>PRIVATE ACADEMIC DRAFTS</Eyebrow><h1>Assignment Research</h1>
    <p className="muted">Research drafts remain private and separate from formal assignment submissions.</p>
    {error && <div className="identity-error" role="alert">{error}</div>}
      <Card><h2>Start a research project</h2><form onSubmit={(event) => void create(event)}>
      <label className="field-label">Project title<input required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="field-label">Start from a published assignment (optional)<select value={linkedAssignmentId} onChange={(event)=>{const id=event.target.value;setLinkedAssignmentId(id);const item=assignments.find((entry)=>entry.id===id);if(item){setTitle((current)=>current||item.title);setPrompt((current)=>current||item.instructions);}}}><option value="">Enter my own question</option>{assignments.map((item)=><option key={item.id} value={item.id}>{item.title} · {item.subject_name}</option>)}</select></label><label className="field-label">Question or assignment brief<textarea rows={4} maxLength={12000} value={prompt} onChange={(event) => setPrompt(event.target.value)} /></label>
      <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Creating…' : 'Create draft'}</Button>
    </form></Card>
    {loading ? <Card><p role="status">Loading drafts…</p></Card> : projects.length === 0 ? <EmptyState title="No research drafts">Create a draft to begin.</EmptyState> : <>
      <Card><label className="field-label">Open project<select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>{projects.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label></Card>
      {project && <>
        <Card><div className="section-heading"><div><Eyebrow>RESEARCH ORGANISATION</Eyebrow><h2>{project.title}</h2></div><span role="status">{saveStatus}</span></div>
          <label className="field-label">Question<textarea rows={4} value={project.assignment_prompt} onChange={(event) => patch({ assignment_prompt: event.target.value })} /></label>
          <label className="field-label">Research tasks and outline<textarea rows={5} value={project.outline} onChange={(event) => patch({ outline: event.target.value })} placeholder="Record key concepts, search terms, evidence to find, and planned sections." /></label>
        </Card>
        <ResearchConversation project={project} />
        <Card><div className="section-heading"><div><Eyebrow>ACADEMIC WRITING</Eyebrow><h2>Draft editor</h2></div><span>{words} words</span></div>
          <div className="button-row" role="toolbar" aria-label="Text formatting">
            <Button onMouseDown={(event) => event.preventDefault()} onClick={() => command('bold')}>Bold</Button><Button onMouseDown={(event) => event.preventDefault()} onClick={() => command('italic')}>Italic</Button><Button onMouseDown={(event) => event.preventDefault()} onClick={() => command('formatBlock','h2')}>Heading</Button><Button onMouseDown={(event) => event.preventDefault()} onClick={() => command('insertUnorderedList')}>Bullets</Button><Button onMouseDown={(event) => event.preventDefault()} onClick={() => command('insertOrderedList')}>Numbered list</Button><Button onMouseDown={(event) => event.preventDefault()} onClick={() => command('undo')}>Undo</Button><Button onMouseDown={(event) => event.preventDefault()} onClick={() => command('redo')}>Redo</Button>
          </div>
          <div ref={editor} className="research-editor" contentEditable suppressContentEditableWarning role="textbox" aria-label="Academic draft" aria-multiline="true" onInput={(event) => { const html = safeHtml(event.currentTarget.innerHTML); patch({ editor_html: html }); setWords(event.currentTarget.innerText.trim().split(/\s+/).filter(Boolean).length); }} />
          <div className="button-row"><Button onClick={exportDocument}>Export Word document (.docx)</Button><Button onClick={() => window.print()}>Print or save as PDF</Button>{project.linked_assignment_id&&linkedAssignmentOpen&&<Button variant="primary" disabled={submitting||busy} onClick={()=>void submitResearchDraft()}>{submitting?'Saving and submitting…':'Submit this draft to its assignment'}</Button>}</div>
          {project.linked_assignment_id&&linkedAssignment&&<p className="muted">Linked assignment: {linkedAssignment.title} · {linkedAssignment.status}{linkedAssignment.due_at?` · Deadline ${new Date(linkedAssignment.due_at).toLocaleString()}`:''}</p>}
          {project.linked_assignment_id&&mySubmissions.filter((item)=>item.assignment_id===project.linked_assignment_id).length>0&&<p role="status">A formal submission exists for this assignment. New submissions are recorded as separate attempts when the institution permits them.</p>}
        </Card>
        <Card><Eyebrow>APA 7 REFERENCE DETAILS</Eyebrow><h2>References and citations</h2><p className="muted">Enter source details you have verified yourself. This workspace does not invent or externally verify citations.</p>
          <form onSubmit={(event) => void addReference(event)}>{(['author','year','title','source','doiOrUrl'] as const).map((field) => <label className="field-label" key={field}>{field === 'doiOrUrl' ? 'DOI or URL' : field === 'source' ? 'Journal, publisher, or source' : field[0].toUpperCase() + field.slice(1)}<input required={field === 'author' || field === 'title'} value={refForm[field]} onChange={(event) => setRefForm({ ...refForm, [field]: event.target.value })} /></label>)}<Button type="submit" variant="primary">Add reference</Button></form>
          {project.references_data.length > 0 && <ol>{project.references_data.map((item) => <li key={item.id}>{`${item.author} (${item.year || 'n.d.'}). ${item.title}.${item.source ? ` ${item.source}.` : ''}${item.doiOrUrl ? ` ${item.doiOrUrl}` : ''}`} <Button onClick={() => command('insertText', `(${item.author.split(',')[0]}, ${item.year || 'n.d.'})`)}>Insert citation</Button><Button onClick={() => patch({ references_data: project.references_data.filter((source) => source.id !== item.id) })}>Remove</Button></li>)}</ol>}
        </Card><Button disabled={busy} onClick={() => void remove()}>Delete research draft</Button>
      </>}
    </>}
  </div>;
}
