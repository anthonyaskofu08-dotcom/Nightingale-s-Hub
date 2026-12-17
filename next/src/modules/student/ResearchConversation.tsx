import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { requireSupabase } from '../../services/supabase/client';
import { createResearchProject, type ResearchProject } from '../../services/supabase/studentResearch';
import './ResearchConversation.css';

type Source = { title: string; url: string };
type Attachment = { name: string; mimeType: string; dataUrl: string };
type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: Source[];
  attachments?: string[];
  created_at: string;
};

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;
const ACCEPTED = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
]);

function attachmentMimeType(file: File): string {
  if (ACCEPTED.has(file.type)) return file.type;
  if (file.type && file.type !== 'application/octet-stream') return file.type;
  const extension = file.name.split('.').pop()?.toLowerCase();
  const byExtension: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
    pdf: 'application/pdf', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt: 'text/plain',
  };
  return byExtension[extension ?? ''] ?? file.type;
}

function safeSource(value: unknown): Source | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  if (typeof source.url !== 'string' || !/^https?:\/\//i.test(source.url)) return null;
  return { title: typeof source.title === 'string' && source.title.trim() ? source.title.slice(0, 300) : source.url, url: source.url };
}

function inlineMarkdown(value: string): ReactNode[] {
  const pattern = /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|`([^`]+)`|\*([^*]+)\*)/g;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(value))) {
    if (match.index > cursor) nodes.push(value.slice(cursor, match.index));
    if (match[2] && match[3]) nodes.push(<a key={match.index} href={match[3]} target="_blank" rel="noreferrer">{match[2]}</a>);
    else if (match[4]) nodes.push(<strong key={match.index}>{match[4]}</strong>);
    else if (match[5]) nodes.push(<code key={match.index}>{match[5]}</code>);
    else if (match[6]) nodes.push(<em key={match.index}>{match[6]}</em>);
    cursor = pattern.lastIndex;
  }
  if (cursor < value.length) nodes.push(value.slice(cursor));
  return nodes;
}

function renderMarkdown(markdown: string): ReactNode[] {
  const lines = markdown.replace(/\r/g, '').split('\n');
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  const flushParagraph = () => {
    if (paragraph.length) { blocks.push(<p key={`p-${blocks.length}`}>{inlineMarkdown(paragraph.join(' '))}</p>); paragraph = []; }
  };
  const flushList = () => {
    if (list.length && listType) { const Tag = listType; blocks.push(<Tag key={`list-${blocks.length}`}>{list.map((item, index) => <li key={index}>{inlineMarkdown(item)}</li>)}</Tag>); }
    list = []; listType = null;
  };
  lines.forEach((line) => {
    const trimmed = line.trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(trimmed);
    if (!trimmed) { flushParagraph(); flushList(); return; }
    if (heading) {
      flushParagraph(); flushList();
      const content = inlineMarkdown(heading[2]);
      if (heading[1].length === 1) blocks.push(<h3 key={blocks.length}>{content}</h3>);
      else if (heading[1].length === 2) blocks.push(<h4 key={blocks.length}>{content}</h4>);
      else blocks.push(<h5 key={blocks.length}>{content}</h5>);
      return;
    }
    if (bullet || numbered) {
      flushParagraph();
      const nextType = bullet ? 'ul' : 'ol';
      if (listType && listType !== nextType) flushList();
      listType = nextType; list.push((bullet || numbered)![1]); return;
    }
    if (trimmed.startsWith('> ')) { flushParagraph(); flushList(); blocks.push(<blockquote key={blocks.length}>{inlineMarkdown(trimmed.slice(2))}</blockquote>); return; }
    flushList(); paragraph.push(trimmed);
  });
  flushParagraph(); flushList();
  return blocks;
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('The selected file could not be read.'));
    reader.onerror = () => reject(new Error('The selected file could not be read.'));
    reader.readAsDataURL(file);
  });
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ResearchConversation({ project, onProjectCreated }: { project: ResearchProject | null; onProjectCreated: (project: ResearchProject) => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(Boolean(project));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadedProjectId = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    setMessages([]);
    if (!project) { setLoading(false); return () => { active = false; }; }
    if (loadedProjectId.current === project.id) return () => { active = false; };
    loadedProjectId.current = project.id;
    setLoading(true); setError('');
    void Promise.resolve(requireSupabase().from('student_research_messages')
      .select('id,role,content,sources,created_at')
      .eq('project_id', project.id).order('created_at', { ascending: true }))
      .then(({ data, error: loadError }) => {
        if (!active) return;
        if (loadError) throw loadError;
        setMessages((data ?? []).map((row) => ({
          ...row,
          sources: Array.isArray(row.sources) ? row.sources.map(safeSource).filter((item): item is Source => item !== null) : [],
        })) as Message[]);
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Conversation history could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [project?.id]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, sending]);

  function addFiles(selected: FileList | null) {
    if (!selected) return;
    const incoming = Array.from(selected);
    const next = [...files];
    for (const file of incoming) {
      if (!ACCEPTED.has(attachmentMimeType(file))) { setError(`${file.name}: choose an image, PDF, Word document, PowerPoint or text file.`); continue; }
      if (file.size > MAX_FILE_BYTES) { setError(`${file.name}: each file must be 4 MB or smaller.`); continue; }
      if (next.length >= 4) { setError('You can attach up to four files per submission.'); break; }
      if (next.some((item) => item.name === file.name && item.size === file.size)) continue;
      if (next.reduce((sum, item) => sum + item.size, 0) + file.size > MAX_TOTAL_BYTES) { setError('Attachments must total 8 MB or less.'); break; }
      next.push(file);
    }
    setFiles(next);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if ((!message && files.length === 0) || sending || loading) return;
    setSending(true); setError('');
    let activeProject = project;
    const attachmentNames = files.map((file) => file.name);
    const displayText = message || 'Please review the attached material and help me with it.';
    const optimistic: Message = { id: crypto.randomUUID(), role: 'user', content: displayText, sources: [], attachments: attachmentNames, created_at: new Date().toISOString() };
    setMessages((current) => [...current, optimistic]);
    setDraft('');
    try {
      if (!activeProject) {
        const title = (message || attachmentNames[0] || 'Research question').replace(/\s+/g, ' ').slice(0, 180);
        activeProject = await createResearchProject({ title, prompt: message || 'Review the submitted attachment and identify the research task.' });
        loadedProjectId.current = activeProject.id;
        onProjectCreated(activeProject);
      }
      const attachments: Attachment[] = await Promise.all(files.map(async (file) => ({ name: file.name, mimeType: attachmentMimeType(file), dataUrl: await readFile(file) })));
      const { data, error: invokeError } = await requireSupabase().functions.invoke('student-research-chat', {
        body: { project_id: activeProject.id, message: displayText, attachments },
      });
      if (invokeError) throw invokeError;
      if (!data?.success || typeof data.answer !== 'string' || !data.answer.trim()) throw new Error(typeof data?.error === 'string' ? data.error : 'The research assistant could not answer.');
      const sources = Array.isArray(data.sources) ? data.sources.map(safeSource).filter((item: Source | null): item is Source => item !== null) : [];
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: 'assistant', content: data.answer, sources, created_at: new Date().toISOString() }]);
      setFiles([]);
    } catch (cause) {
      setMessages((current) => current.filter((item) => item.id !== optimistic.id));
      setDraft(message);
      setError(cause instanceof Error ? cause.message : 'Submission failed. Please try again.');
      textareaRef.current?.focus();
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="research-chat" aria-label="Assignment Research">
      <div className="research-chat-messages" aria-live="polite" aria-busy={loading || sending}>
        {loading && <p className="research-chat-loading" role="status">Loading your research…</p>}
        {!loading && messages.length === 0 && (
          <div className="research-chat-welcome">
            <h1>Assignment Research</h1>
            <p>Type your assignment question or attach a photo, image or document.</p>
          </div>
        )}
        {messages.map((item) => (
          <article className={`research-message ${item.role}`} key={item.id}>
            <span className="research-message-author">{item.role === 'user' ? 'You' : "Nightingale's Hub Research Assistant"}</span>
            {item.attachments?.length ? <div className="research-message-attachments">{item.attachments.map((name) => <span key={name}>{name}</span>)}</div> : null}
            <div className="research-message-content">{renderMarkdown(item.content)}</div>
            {item.sources.length > 0 && <div className="research-message-sources"><strong>Sources</strong>{item.sources.map((source) => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.title}</a>)}</div>}
          </article>
        ))}
        {sending && <article className="research-message assistant" role="status"><span className="research-message-author">Nightingale's Hub Research Assistant</span><div className="research-thinking"><span />Researching your submission…</div></article>}
        <div ref={endRef} />
      </div>
      {error && <p className="research-chat-error" role="alert">{error}</p>}
      <form className="research-chat-composer" onSubmit={(event) => void send(event)}>
        {files.length > 0 && <div className="research-attachment-list">{files.map((file) => <div key={`${file.name}-${file.size}`}><span>{file.name} · {formatSize(file.size)}</span><button type="button" onClick={() => setFiles((current) => current.filter((item) => item !== file))} aria-label={`Remove ${file.name}`}>×</button></div>)}</div>}
        <textarea ref={textareaRef} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} rows={3} maxLength={5000} placeholder="Write your assignment question or instructions…" aria-label="Assignment question or instructions" disabled={loading || sending} />
        <div className="research-chat-composer-footer">
          <input ref={fileInputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,.doc,.docx,.ppt,.pptx,.txt" onChange={(event) => addFiles(event.target.files)} disabled={loading || sending} aria-label="Attach photos, images or documents" />
          <small className="muted">Remove patient names, ID numbers and contact details before attaching clinical material.</small>
          <button className="button primary" type="submit" disabled={loading || sending || (!draft.trim() && files.length === 0)}>{sending ? 'Researching…' : 'Submit'}</button>
        </div>
      </form>
    </section>
  );
}
