import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { listPublications, listSavedPublicationIds, savePublication, toggleSavedPublication, type AcademicPublication } from '../../services/supabase/publications';

type PublicationDraft = Omit<AcademicPublication, 'id' | 'published_at'> & { id?: string };
const blank: PublicationDraft = {
  title: '', publication_type: 'research_paper', authors: [], publication_year: null,
  journal_or_publisher: null, volume: null, issue: null, pages: null, doi: null, source_url: null,
  abstract: '', full_text: '', subject: null, publication_status: 'draft',
};
const labels: Record<AcademicPublication['publication_type'], string> = {
  book: 'Book', journal_article: 'Journal article', research_paper: 'Research paper', guideline: 'Guideline', chapter: 'Book chapter', other: 'Other',
};

export default function PublicationsWorkspace({ canManage = false }: { canManage?: boolean }) {
  const [records, setRecords] = useState<AcademicPublication[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [draft, setDraft] = useState<PublicationDraft>(blank);
  const [selected, setSelected] = useState<AcademicPublication | null>(null);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [savedOnly, setSavedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [items, saved] = await Promise.all([listPublications(canManage), listSavedPublicationIds()]);
      setRecords(items); setSavedIds(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Publications could not be loaded.');
    } finally { setLoading(false); }
  }, [canManage]);
  useEffect(() => { void refresh(); }, [refresh]);

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return records.filter((item) => (!savedOnly || savedIds.includes(item.id))
      && (type === 'all' || item.publication_type === type)
      && (!term || [item.title, item.abstract, item.subject ?? '', item.journal_or_publisher ?? '', ...item.authors].join(' ').toLocaleLowerCase().includes(term)));
  }, [records, savedIds, search, type, savedOnly]);

  async function toggleSave(item: AcademicPublication) {
    const isSaved = savedIds.includes(item.id); setBusy(true); setError(''); setMessage('');
    try {
      await toggleSavedPublication(item.id, isSaved);
      setSavedIds((old) => isSaved ? old.filter((id) => id !== item.id) : [...old, item.id]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Reading list could not be updated.'); }
    finally { setBusy(false); }
  }

  async function persist(status: PublicationDraft['publication_status']) {
    setBusy(true); setError(''); setMessage('');
    try {
      await savePublication({ ...draft, authors: draft.authors.join('\n').split('\n').map((author) => author.trim()).filter(Boolean), publication_status: status });
      setDraft(blank); setMessage(status === 'published' ? 'Publication published.' : 'Draft saved.'); await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Publication could not be saved.'); }
    finally { setBusy(false); }
  }

  if (selected) return <div className="module-workspace">
    <Button onClick={() => setSelected(null)}>Back to publications</Button>
    <Eyebrow>{labels[selected.publication_type]}{selected.subject ? ` · ${selected.subject}` : ''}</Eyebrow>
    <h1>{selected.title}</h1>
    <p>{selected.authors.join(', ')}{selected.publication_year ? ` (${selected.publication_year})` : ''}{selected.journal_or_publisher ? `. ${selected.journal_or_publisher}` : ''}{selected.volume ? `, ${selected.volume}` : ''}{selected.issue ? `(${selected.issue})` : ''}{selected.pages ? `, ${selected.pages}` : ''}.</p>
    {selected.doi && <p>DOI: {selected.doi}</p>}
    {selected.source_url && <p><a href={selected.source_url} target="_blank" rel="noreferrer">Open verified source</a></p>}
    <Card><h2>Abstract</h2><p style={{ whiteSpace: 'pre-wrap' }}>{selected.abstract || 'No abstract provided.'}</p></Card>
    {selected.full_text && <Card><h2>Publication content</h2><div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.75 }}>{selected.full_text}</div></Card>}
    <Button disabled={busy} onClick={() => void toggleSave(selected)}>{savedIds.includes(selected.id) ? 'Remove from reading list' : 'Save to reading list'}</Button>
  </div>;

  return <div className="module-workspace">
    <Eyebrow>{canManage ? 'PUBLICATION EDITORIAL' : 'ACADEMIC READING'}</Eyebrow>
    <h1>Nightingale Publications</h1>
    <p className="muted">Browse approved academic reading. Bibliographic details are displayed as entered by the editor; check the source before citing it.</p>
    {error && <p className="identity-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {canManage && <Card>
      <h2>{draft.id ? 'Edit publication' : 'Add publication record'}</h2>
      <label className="field-label">Title<input value={draft.title} onChange={(event) => setDraft((old) => ({ ...old, title: event.target.value }))} /></label>
      <label className="field-label">Type<select value={draft.publication_type} onChange={(event) => setDraft((old) => ({ ...old, publication_type: event.target.value as AcademicPublication['publication_type'] }))}>{Object.entries(labels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      <label className="field-label">Authors, one per line<textarea rows={2} value={draft.authors.join('\n')} onChange={(event) => setDraft((old) => ({ ...old, authors: event.target.value.split('\n') }))} /></label>
      <label className="field-label">Year<input type="number" min="1450" max={new Date().getFullYear() + 1} value={draft.publication_year ?? ''} onChange={(event) => setDraft((old) => ({ ...old, publication_year: event.target.value ? Number(event.target.value) : null }))} /></label>
      <label className="field-label">Journal or publisher<input value={draft.journal_or_publisher ?? ''} onChange={(event) => setDraft((old) => ({ ...old, journal_or_publisher: event.target.value }))} /></label>
      <div className="grid two"><label className="field-label">Volume<input value={draft.volume ?? ''} onChange={(event) => setDraft((old) => ({ ...old, volume: event.target.value }))} /></label><label className="field-label">Issue<input value={draft.issue ?? ''} onChange={(event) => setDraft((old) => ({ ...old, issue: event.target.value }))} /></label></div>
      <label className="field-label">Pages<input value={draft.pages ?? ''} onChange={(event) => setDraft((old) => ({ ...old, pages: event.target.value }))} /></label>
      <label className="field-label">DOI<input value={draft.doi ?? ''} onChange={(event) => setDraft((old) => ({ ...old, doi: event.target.value }))} /></label>
      <label className="field-label">Source URL<input type="url" value={draft.source_url ?? ''} onChange={(event) => setDraft((old) => ({ ...old, source_url: event.target.value }))} /></label>
      <label className="field-label">Subject<input value={draft.subject ?? ''} onChange={(event) => setDraft((old) => ({ ...old, subject: event.target.value }))} /></label>
      <label className="field-label">Abstract<textarea rows={4} value={draft.abstract} onChange={(event) => setDraft((old) => ({ ...old, abstract: event.target.value }))} /></label>
      <label className="field-label">Content<textarea rows={8} value={draft.full_text} onChange={(event) => setDraft((old) => ({ ...old, full_text: event.target.value }))} /></label>
      <div className="button-row"><Button disabled={busy || !draft.title.trim()} onClick={() => void persist('draft')}>Save draft</Button><Button variant="primary" disabled={busy || !draft.title.trim()} onClick={() => void persist('published')}>Publish</Button></div>
      <p className="muted">Only publish content you are authorised to distribute. Bibliographic entries are not independently verified by this editor.</p>
    </Card>}
    <div className="grid two"><label className="field-label">Search<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Title, author, subject" /></label><label className="field-label">Type<select value={type} onChange={(event) => setType(event.target.value)}><option value="all">All types</option>{Object.entries(labels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label></div>
    {!canManage && <label className="publication-saved-filter"><input type="checkbox" checked={savedOnly} onChange={(event) => setSavedOnly(event.target.checked)} /> Show my reading list</label>}
    {loading ? <Card><p role="status">Loading publications…</p></Card> : visible.length === 0 ? <EmptyState title={savedOnly ? 'No saved publications' : 'No publications available'}>Published academic material appears here when approved records are available.</EmptyState> : <div className="grid two">{visible.map((item) => <Card key={item.id}><Eyebrow>{labels[item.publication_type]}{item.subject ? ` · ${item.subject}` : ''}{canManage && item.publication_status !== 'published' ? ` · ${item.publication_status}` : ''}</Eyebrow><h2>{item.title}</h2><p className="muted">{item.authors.join(', ')}{item.publication_year ? ` (${item.publication_year})` : ''}{item.journal_or_publisher ? `. ${item.journal_or_publisher}` : ''}</p><p>{item.abstract}</p><div className="button-row"><Button variant="primary" onClick={() => setSelected(item)}>Read details</Button>{canManage ? <Button onClick={() => setDraft({ ...item })}>Edit</Button> : <Button disabled={busy} onClick={() => void toggleSave(item)}>{savedIds.includes(item.id) ? 'Remove saved' : 'Save to reading list'}</Button>}</div></Card>)}</div>}
  </div>;
}
