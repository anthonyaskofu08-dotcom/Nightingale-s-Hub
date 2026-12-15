import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { listClinicalCases, listMyCaseWork, saveCaseWork, saveClinicalCase, type ClinicalCase, type CaseWork } from '../../services/supabase/clinicalCases';

const blankCase: Omit<ClinicalCase, 'id' | 'published_at'> = {
  title: '', summary: '', scenario_markdown: '', subject: '', programme_level: null, topic: null,
  learning_outcomes: [], reflection_prompts: [], publication_status: 'draft',
};

export default function ClinicalCaseWorkspace({ canManage = false }: { canManage?: boolean }) {
  const [cases, setCases] = useState<ClinicalCase[]>([]);
  const [work, setWork] = useState<CaseWork[]>([]);
  const [selected, setSelected] = useState<ClinicalCase | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Omit<ClinicalCase, 'published_at'>>(blankCase as Omit<ClinicalCase, 'published_at'>);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [caseRows, workRows] = await Promise.all([listClinicalCases(canManage), listMyCaseWork()]);
      setCases(caseRows);
      setWork(workRows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Clinical cases could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => { void refresh(); }, [refresh]);

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return cases.filter((item) => !term || [item.title, item.summary, item.subject, item.topic ?? '', item.programme_level ?? ''].join(' ').toLocaleLowerCase().includes(term));
  }, [cases, search]);

  function openCase(item: ClinicalCase) {
    setSelected(item);
    const saved = work.find((row) => row.case_study_id === item.id);
    setAnswers(saved?.answers ?? {});
    setMessage('');
  }

  async function persistWork(completed: boolean) {
    if (!selected) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await saveCaseWork(selected.id, answers, completed);
      setMessage(completed ? 'Reflection marked complete and saved.' : 'Reflection saved.');
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your case reflection could not be saved.');
    } finally { setBusy(false); }
  }

  async function persistCase(status: 'draft' | 'published' | 'withdrawn') {
    setBusy(true); setError(''); setMessage('');
    try {
      const lines = (value: string) => value.split('\n').map((line) => line.trim()).filter(Boolean);
      await saveClinicalCase({ ...editing, learning_outcomes: lines(editing.learning_outcomes.join('\n')), reflection_prompts: lines(editing.reflection_prompts.join('\n')), publication_status: status });
      setEditing(blankCase as Omit<ClinicalCase, 'published_at'>);
      setMessage(`Case ${status === 'published' ? 'published' : 'saved'}.`);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Clinical case could not be saved.');
    } finally { setBusy(false); }
  }

  if (selected) {
    const progress = work.find((row) => row.case_study_id === selected.id);
    return <div className="module-workspace">
      <Button onClick={() => setSelected(null)}>Back to case studies</Button>
      <Eyebrow>{[selected.subject, selected.topic].filter(Boolean).join(' · ') || 'CLINICAL CASE'}</Eyebrow>
      <h1>{selected.title}</h1>
      <p className="muted">{selected.summary}</p>
      <Card><div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.75 }}>{selected.scenario_markdown}</div></Card>
      {selected.learning_outcomes.length > 0 && <Card><h2>Learning outcomes</h2><ul>{selected.learning_outcomes.map((value, index) => <li key={index}>{value}</li>)}</ul></Card>}
      <Card>
        <Eyebrow>PRIVATE TO YOUR ACCOUNT</Eyebrow><h2>Clinical reasoning reflection</h2>
        {selected.reflection_prompts.length ? selected.reflection_prompts.map((prompt, index) => <label className="field-label" key={`${selected.id}-${index}`}>{prompt}<textarea rows={4} value={answers[String(index)] ?? ''} onChange={(event) => setAnswers((old) => ({ ...old, [String(index)]: event.target.value }))} /></label>) : <label className="field-label">Your reflection<textarea rows={7} value={answers.reflection ?? ''} onChange={(event) => setAnswers((old) => ({ ...old, reflection: event.target.value }))} /></label>}
        <p className="muted">This learning activity is for educational practice and does not provide patient-specific clinical advice.</p>
        {progress && <p className="muted">Status: {progress.status.replace('_', ' ')} · Saved {new Date(progress.updated_at).toLocaleString()}</p>}
        {error && <p className="identity-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
        <div className="button-row"><Button disabled={busy} onClick={() => void persistWork(false)}>{busy ? 'Saving…' : 'Save reflection'}</Button><Button variant="primary" disabled={busy} onClick={() => void persistWork(true)}>Mark complete</Button></div>
      </Card>
    </div>;
  }

  return <div className="module-workspace">
    <Eyebrow>{canManage ? 'CASE STUDY MANAGEMENT' : 'CLINICAL LEARNING'}</Eyebrow>
    <h1>Clinical Case Studies</h1>
    <p className="muted">Work through reviewed nursing scenarios and save your clinical reasoning privately.</p>
    {error && <p className="identity-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {canManage && <Card>
      <h2>{editing.id ? 'Edit case study' : 'Create clinical case'}</h2>
      <label className="field-label">Title<input value={editing.title} onChange={(event) => setEditing((old) => ({ ...old, title: event.target.value }))} /></label>
      <label className="field-label">Summary<textarea rows={2} value={editing.summary} onChange={(event) => setEditing((old) => ({ ...old, summary: event.target.value }))} /></label>
      <label className="field-label">Scenario<textarea rows={8} value={editing.scenario_markdown} onChange={(event) => setEditing((old) => ({ ...old, scenario_markdown: event.target.value }))} /></label>
      <label className="field-label">Subject<input value={editing.subject} onChange={(event) => setEditing((old) => ({ ...old, subject: event.target.value }))} /></label>
      <label className="field-label">Topic<input value={editing.topic ?? ''} onChange={(event) => setEditing((old) => ({ ...old, topic: event.target.value }))} /></label>
      <label className="field-label">Learning outcomes, one per line<textarea rows={3} value={editing.learning_outcomes.join('\n')} onChange={(event) => setEditing((old) => ({ ...old, learning_outcomes: event.target.value.split('\n') }))} /></label>
      <label className="field-label">Reflection prompts, one per line<textarea rows={3} value={editing.reflection_prompts.join('\n')} onChange={(event) => setEditing((old) => ({ ...old, reflection_prompts: event.target.value.split('\n') }))} /></label>
      <div className="button-row"><Button disabled={busy || !editing.title.trim() || !editing.scenario_markdown.trim()} onClick={() => void persistCase('draft')}>Save draft</Button><Button variant="primary" disabled={busy || !editing.title.trim() || !editing.scenario_markdown.trim()} onClick={() => void persistCase('published')}>Publish reviewed case</Button></div>
      <p className="muted">Publishing makes the scenario available to authenticated learners. Do not enter identifiable patient information.</p>
    </Card>}
    <label className="field-label">Search cases<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Title, subject or topic" /></label>
    {loading ? <Card><p role="status">Loading clinical cases…</p></Card> : visible.length === 0 ? <EmptyState title="No clinical cases available">Published reviewed cases appear here once an authorised editor has added them.</EmptyState> : <div className="grid two">{visible.map((item) => {
      const saved = work.find((row) => row.case_study_id === item.id);
      return <Card key={item.id}><Eyebrow>{[item.subject, item.topic].filter(Boolean).join(' · ') || item.publication_status.toUpperCase()}</Eyebrow><h2>{item.title}</h2><p className="muted">{item.summary}</p>{saved && <p>Status: {saved.status.replace('_', ' ')}</p>}<div className="button-row"><Button variant="primary" onClick={() => openCase(item)}>Open case</Button>{canManage && <Button onClick={() => setEditing({ ...item })}>Edit</Button>}</div></Card>;
    })}</div>}
  </div>;
}
