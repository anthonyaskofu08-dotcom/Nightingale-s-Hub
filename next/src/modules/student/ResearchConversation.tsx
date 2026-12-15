import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { requireSupabase } from '../../services/supabase/client';
import type { ResearchProject } from '../../services/supabase/studentResearch';
import './ResearchConversation.css';

type Source = { title: string; url: string };
type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: Source[];
  created_at: string;
};

function safeSource(value: unknown): Source | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  if (typeof source.url !== 'string' || !/^https?:\/\//i.test(source.url)) return null;
  return {
    title: typeof source.title === 'string' && source.title.trim() ? source.title.slice(0, 300) : source.url,
    url: source.url,
  };
}

function inlineMarkdown(value: string): ReactNode[] {
  const pattern = /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|`([^`]+)`|\*([^*]+)\*)/g;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(value))) {
    if (match.index > cursor) nodes.push(value.slice(cursor, match.index));
    if (match[2] && match[3]) {
      nodes.push(<a key={match.index} href={match[3]} target="_blank" rel="noreferrer">{match[2]}</a>);
    } else if (match[4]) {
      nodes.push(<strong key={match.index}>{match[4]}</strong>);
    } else if (match[5]) {
      nodes.push(<code key={match.index}>{match[5]}</code>);
    } else if (match[6]) {
      nodes.push(<em key={match.index}>{match[6]}</em>);
    }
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
    if (paragraph.length) {
      blocks.push(<p key={`p-${blocks.length}`}>{inlineMarkdown(paragraph.join(' '))}</p>);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list.length && listType) {
      const Tag = listType;
      blocks.push(<Tag key={`list-${blocks.length}`}>{list.map((item, index) => <li key={index}>{inlineMarkdown(item)}</li>)}</Tag>);
    }
    list = [];
    listType = null;
  };
  lines.forEach((line) => {
    const trimmed = line.trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(trimmed);
    if (!trimmed) { flushParagraph(); flushList(); return; }
    if (heading) {
      flushParagraph(); flushList();
      const level = heading[1].length;
      const content = inlineMarkdown(heading[2]);
      if (level === 1) blocks.push(<h3 key={blocks.length}>{content}</h3>);
      else if (level === 2) blocks.push(<h4 key={blocks.length}>{content}</h4>);
      else blocks.push(<h5 key={blocks.length}>{content}</h5>);
      return;
    }
    if (bullet || numbered) {
      flushParagraph();
      const nextType = bullet ? 'ul' : 'ol';
      if (listType && listType !== nextType) flushList();
      listType = nextType;
      list.push((bullet || numbered)![1]);
      return;
    }
    if (trimmed.startsWith('> ')) {
      flushParagraph(); flushList();
      blocks.push(<blockquote key={blocks.length}>{inlineMarkdown(trimmed.slice(2))}</blockquote>);
      return;
    }
    flushList();
    paragraph.push(trimmed);
  });
  flushParagraph();
  flushList();
  return blocks;
}

export default function ResearchConversation({ project }: { project: ResearchProject }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    setMessages([]);
    setDraft('');
    setLoading(true);
    setError('');
    void Promise.resolve(requireSupabase().from('student_research_messages')
      .select('id,role,content,sources,created_at')
      .eq('project_id', project.id)
      .order('created_at', { ascending: true })
      .then(({ data, error: loadError }) => {
        if (!active) return;
        if (loadError) throw loadError;
        setMessages((data ?? []).map((row) => ({
          ...row,
          sources: Array.isArray(row.sources) ? row.sources.map(safeSource).filter((item): item is Source => item !== null) : [],
        })) as Message[]);
      }))
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Conversation history could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [project.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (message.length < 2 || sending) return;
    setDraft('');
    setSending(true);
    setError('');
    const optimistic: Message = {
      id: crypto.randomUUID(), role: 'user', content: message, sources: [], created_at: new Date().toISOString(),
    };
    setMessages((current) => [...current, optimistic]);
    try {
      const { data, error: invokeError } = await requireSupabase().functions.invoke('student-research-chat', {
        body: { project_id: project.id, message },
      });
      if (invokeError) throw invokeError;
      if (!data?.success || typeof data.answer !== 'string' || !data.answer.trim()) {
        throw new Error(typeof data?.error === 'string' ? data.error : 'The research assistant could not answer.');
      }
      const sources = Array.isArray(data.sources)
        ? data.sources.map(safeSource).filter((item: Source | null): item is Source => item !== null)
        : [];
      setMessages((current) => [...current, {
        id: crypto.randomUUID(), role: 'assistant', content: data.answer, sources, created_at: new Date().toISOString(),
      }]);
    } catch (cause) {
      setMessages((current) => current.filter((item) => item.id !== optimistic.id));
      setDraft(message);
      setError(cause instanceof Error ? cause.message : 'Message could not be sent. Please try again.');
      textareaRef.current?.focus();
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="research-chat" aria-label="AI research conversation">
      <header className="research-chat-header">
        <div>
          <span className="eyebrow">RESEARCH ASSISTANT</span>
          <h2>Discuss your research</h2>
          <p>Ask questions, challenge findings and explore evidence together.</p>
        </div>
        <span className="research-chat-status">AI assistant</span>
      </header>

      <div className="research-chat-messages" aria-live="polite" aria-busy={loading || sending}>
        {loading && <p className="research-chat-loading">Loading conversation…</p>}
        {!loading && messages.length === 0 && (
          <div className="research-chat-welcome">
            <h3>What would you like to investigate?</h3>
            <p>Start with your research question. Continue the conversation to refine your topic, compare evidence and plan your assignment.</p>
            <div className="research-prompts">
              {['Help me narrow my research question', 'Find recent evidence on this topic', 'Compare the findings of relevant studies'].map((item) => (
                <button type="button" key={item} onClick={() => { setDraft(item); textareaRef.current?.focus(); }}>{item}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((item) => (
          <article className={`research-message ${item.role}`} key={item.id}>
            <span className="research-message-author">{item.role === 'user' ? 'You' : "Nightingale's Hub Research Assistant"}</span>
            <div className="research-message-content">{renderMarkdown(item.content)}</div>
            {item.sources.length > 0 && (
              <div className="research-message-sources">
                <strong>Sources</strong>
                {item.sources.map((source) => (
                  <a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
                ))}
              </div>
            )}
          </article>
        ))}
        {sending && (
          <article className="research-message assistant" role="status">
            <span className="research-message-author">Nightingale's Hub Research Assistant</span>
            <div className="research-thinking"><span />Researching your question…</div>
          </article>
        )}
        <div ref={endRef} />
      </div>

      {error && <p className="research-chat-error" role="alert">{error}</p>}
      <form className="research-chat-composer" onSubmit={(event) => void send(event)}>
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          rows={2}
          maxLength={5000}
          placeholder="Message your research assistant…"
          aria-label="Message your research assistant"
          disabled={loading || sending}
        />
        <div className="research-chat-composer-footer">
          <small>Enter to send · Shift + Enter for a new line. Do not include patient-identifying information.</small>
          <button className="button primary" type="submit" disabled={loading || sending || draft.trim().length < 2}>
            {sending ? 'Researching…' : 'Send'}
          </button>
        </div>
      </form>
    </section>
  );
}
