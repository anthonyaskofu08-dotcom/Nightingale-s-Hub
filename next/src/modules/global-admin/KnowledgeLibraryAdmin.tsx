import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import BulkUnitNotesUpload from './BulkUnitNotesUpload';
import {
  deleteKnowledgeResource,
  listKnowledgeResources,
  updateKnowledgeResource,
  withdrawKnowledgeResource,
  publishKnowledgeResource,
} from '../../services/supabase/knowledgeLibrary';
import type {
  KnowledgeResource,
  KnowledgeResourceInput,
  KnowledgePublicationReview,
} from '../../services/supabase/knowledgeLibrary';

const RESOURCE_TYPES = [
  ['nursing_notes', 'Nursing notes'],
  ['revision_guide', 'Revision guide'],
  ['clinical_explanation', 'Clinical explanation'],
  ['research_summary', 'Research summary'],
  ['study_guide', 'Study guide'],
  ['clinical_guideline_summary', 'Clinical guideline summary'],
];

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleDateString();
}

export default function KnowledgeLibraryAdmin({ onBack }: { onBack: () => void }) {
  const [resources, setResources] = useState<KnowledgeResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<KnowledgeResource | null>(null);
  const [form, setForm] = useState<KnowledgeResourceInput | null>(null);
  const [reviewChecks, setReviewChecks] = useState<Record<string, KnowledgePublicationReview>>({});

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setResources(await listKnowledgeResources());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load resources.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return resources;
    return resources.filter((item) =>
      [item.title, item.summary, item.subject ?? '', item.resource_type,
        item.publication_status, ...item.concepts]
        .join(' ').toLowerCase().includes(term),
    );
  }, [resources, search]);

  function beginEdit(resource: KnowledgeResource) {
    setEditing(resource);
    setForm({
      title: resource.title,
      slug: resource.slug,
      summary: resource.summary,
      content_markdown: resource.content_markdown,
      resource_type: resource.resource_type,
      subject: resource.subject,
      programme_level: resource.programme_level,
      concepts: resource.concepts ?? [],
    });
    setError('');
    setMessage('');
  }

  function closeEditor() {
    setEditing(null);
    setForm(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !form) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await updateKnowledgeResource(editing.id, form);
      setReviewChecks((current) => ({ ...current, [editing.id]: { privacy: false, sourceRights: false, medicalRelevance: false, educationalValue: false, clinicalSafety: false } }));
      closeEditor();
      setMessage('Changes saved. The resource requires a fresh human review before publication.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save resource.');
    } finally {
      setBusy(false);
    }
  }

  async function publish(resource: KnowledgeResource, review: KnowledgePublicationReview) {
    if (Object.values(review).some((passed) => !passed)) {
      setError('Complete all five review checks before publishing.');
      return;
    }
    const confirmed = window.confirm(
      `Publish "${resource.title}" based on your recorded human review? Confirm that you have read the full material and verified its source permissions and clinical safety.`,
    );
    if (!confirmed) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await publishKnowledgeResource(resource.id, review);
      setMessage('Resource published after recorded human review. No paid AI evaluation was used.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not publish resource.');
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(resource: KnowledgeResource) {
    if (!window.confirm(`Withdraw "${resource.title}" from the published library?`)) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await withdrawKnowledgeResource(resource.id);
      setMessage('Resource withdrawn.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not withdraw resource.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(resource: KnowledgeResource) {
    if (!window.confirm(`Permanently delete "${resource.title}"? This cannot be undone.`)) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await deleteKnowledgeResource(resource.id);
      setMessage('Resource permanently deleted.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete resource.');
    } finally {
      setBusy(false);
    }
  }

  if (editing && form) {
    return (
      <div className="module-workspace">
        <div className="button-row">
          <Button variant="secondary" onClick={closeEditor} disabled={busy}>Back to resources</Button>
        </div>
        <Eyebrow>KNOWLEDGE LIBRARY · ADMINISTRATIVE EDIT</Eyebrow>
        <h1>Edit learning resource</h1>
        <p className="muted">Saving changes resets the verification results. The updated resource must pass all checks before publication.</p>
        <Card>
          <form onSubmit={save}>
            <label className="field-label">Title
              <input className="field-input" required minLength={8} maxLength={180}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </label>
            <label className="field-label">Slug
              <input className="field-input" required minLength={3} maxLength={100}
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })} />
            </label>
            <label className="field-label">Resource type
              <select className="field-input" value={form.resource_type}
                onChange={(e) => setForm({ ...form, resource_type: e.target.value })}>
                {RESOURCE_TYPES.map(([value, label]) =>
                  <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="field-label">Subject
              <input className="field-input" maxLength={160}
                value={form.subject ?? ''}
                onChange={(e) => setForm({ ...form, subject: e.target.value || null })} />
            </label>
            <label className="field-label">Programme level
              <input className="field-input" maxLength={100}
                value={form.programme_level ?? ''}
                onChange={(e) => setForm({ ...form, programme_level: e.target.value || null })} />
            </label>
            <label className="field-label">Summary
              <textarea className="field-input" required minLength={30} maxLength={900} rows={3}
                value={form.summary}
                onChange={(e) => setForm({ ...form, summary: e.target.value })} />
            </label>
            <label className="field-label">Learning content (Markdown)
              <textarea className="field-input" required minLength={20} maxLength={30000} rows={16}
                value={form.content_markdown}
                onChange={(e) => setForm({ ...form, content_markdown: e.target.value })} />
            </label>
            <label className="field-label">Concepts (comma-separated)
              <input className="field-input" value={form.concepts.join(', ')}
                onChange={(e) => setForm({
                  ...form,
                  concepts: e.target.value.split(',').map((v) => v.trim()).filter(Boolean),
                })} />
            </label>
            {error && <p role="alert" className="form-error">{error}</p>}
            <div className="button-row">
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </Button>
              <Button type="button" variant="secondary" onClick={closeEditor} disabled={busy}>Cancel</Button>
            </div>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="module-workspace">
      <div className="button-row">
        <Button variant="secondary" onClick={onBack}>Back to Content Management</Button>
        <Button variant="secondary" onClick={() => void reload()} disabled={loading || busy}>Refresh inventory</Button>
      </div>
      <Eyebrow>PLATFORM CONTENT GOVERNANCE</Eyebrow>
      <h1>Nursing Catalogue · Knowledge Library</h1>
      <p className="muted">
        Read each resource and record a human review of privacy, source rights, medical relevance, educational value and clinical safety. Publishing does not require a paid AI service.
      </p>
      <BulkUnitNotesUpload onImported={() => void reload()} />
      <Card>
        <label className="field-label" htmlFor="knowledge-library-search">Search resources</label>
        <input id="knowledge-library-search" className="field-input" type="search"
          value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search title, subject, concepts or status…" />
        <p className="muted">{resources.length} central resource(s)</p>
      </Card>

      {message && <p role="status" className="status-chip">{message}</p>}
      {error && <Card><p role="alert" className="form-error">{error}</p></Card>}
      {loading ? <Card>Loading Knowledge Library…</Card> :
        visible.length === 0 ? (
          <Card>
            <h2>No resources found</h2>
            <p className="muted">{resources.length ? 'Try another search.' : 'No central resources are currently available.'}</p>
          </Card>
        ) : (
          <div className="grid two">
            {visible.map((resource) => (
              <Card key={resource.id}>
                <Eyebrow>{resource.resource_type.replaceAll('_', ' ')}</Eyebrow>
                <h2>{resource.title}</h2>
                <p className="muted">{resource.summary}</p>
                <p><b>Subject:</b> {resource.subject || 'Not specified'}</p>
                <p><b>Contributor:</b> {resource.contributor}</p>
                <p><b>Created:</b> {dateLabel(resource.created_at)}</p>
                <p><b>Publication:</b> <span className="status-chip">{resource.publication_status}</span></p>
                <p><b>Checks:</b> Privacy {resource.privacy_check_status} · Source rights {resource.source_check_status} · Medical relevance / safety {resource.quality_check_status}</p>
                {(resource.privacy_check_status === 'pending' ||
                  resource.source_check_status === 'pending' ||
                  resource.quality_check_status === 'pending') ? (
                  <div className="card" role="note" aria-label="Verification status">
                    <h3>Verification not yet completed</h3>
                    <p>The human review has not yet been recorded. Pending is not a rejection. Read the material and complete the required privacy, source-rights, relevance, educational-value and clinical-safety review.</p>
                  </div>
                ) : resource.publication_block_reason ? (
                  <div className="card" role="note" aria-label="Verification findings">
                    <h3>Why this material was held</h3>
                    <p>{resource.publication_block_reason}</p>
                    <p className="muted">Only a genuine privacy, source-rights, relevance, educational-value or clinical-safety concern should prevent publication. Formatting or citation style alone is not a reason to reject it.</p>
                  </div>
                ) : null}
                {resource.provenance && resource.provenance.length > 0 && (
                  <details>
                    <summary>Source and permission records ({resource.provenance.length})</summary>
                    {resource.provenance.map((source, index) => (
                      <div key={source.source_kind + '-' + index}>
                        <p><b>{source.source_title || source.source_kind.replaceAll('_', ' ')}</b></p>
                        <p className="muted">{source.source_reference || 'No source reference recorded'}</p>
                        <p className="muted">Permission: {source.permission_status} · Verification: {source.verification_status}</p>
                        <p className="muted">{source.source_license || 'No licence or authorship statement recorded'}</p>
                      </div>
                    ))}
                  </details>
                )}
                <details>
                  <summary>Read full learning content before review</summary>
                  <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 420, overflowY: 'auto' }}>{resource.content_markdown}</div>
                </details>
                {resource.publication_status === 'draft' && (
                  <div className="card" aria-label="Required human publication review">
                    <h3>Human publication review</h3>
                    <p className="muted">Tick each item only after checking the complete material and its source records. The server also performs an automatic screen for common personal identifiers.</p>
                    <label className="list-row"><input type="checkbox" checked={reviewChecks[resource.id]?.privacy ?? false} disabled={busy} onChange={(event) => setReviewChecks((current) => ({ ...current, [resource.id]: { ...(current[resource.id] ?? { privacy: false, sourceRights: false, medicalRelevance: false, educationalValue: false, clinicalSafety: false }), privacy: event.target.checked } }))} /> No patient-identifying or private personal information is present.</label>
                    <label className="list-row"><input type="checkbox" checked={reviewChecks[resource.id]?.sourceRights ?? false} disabled={busy} onChange={(event) => setReviewChecks((current) => ({ ...current, [resource.id]: { ...(current[resource.id] ?? { privacy: false, sourceRights: false, medicalRelevance: false, educationalValue: false, clinicalSafety: false }), sourceRights: event.target.checked } }))} /> Source, licence, authorship and redistribution permission have been checked.</label>
                    <label className="list-row"><input type="checkbox" checked={reviewChecks[resource.id]?.medicalRelevance ?? false} disabled={busy} onChange={(event) => setReviewChecks((current) => ({ ...current, [resource.id]: { ...(current[resource.id] ?? { privacy: false, sourceRights: false, medicalRelevance: false, educationalValue: false, clinicalSafety: false }), medicalRelevance: event.target.checked } }))} /> The content is relevant to nursing, medicine or healthcare learning.</label>
                    <label className="list-row"><input type="checkbox" checked={reviewChecks[resource.id]?.educationalValue ?? false} disabled={busy} onChange={(event) => setReviewChecks((current) => ({ ...current, [resource.id]: { ...(current[resource.id] ?? { privacy: false, sourceRights: false, medicalRelevance: false, educationalValue: false, clinicalSafety: false }), educationalValue: event.target.checked } }))} /> The content is sufficiently accurate and useful for the intended learners.</label>
                    <label className="list-row"><input type="checkbox" checked={reviewChecks[resource.id]?.clinicalSafety ?? false} disabled={busy} onChange={(event) => setReviewChecks((current) => ({ ...current, [resource.id]: { ...(current[resource.id] ?? { privacy: false, sourceRights: false, medicalRelevance: false, educationalValue: false, clinicalSafety: false }), clinicalSafety: event.target.checked } }))} /> No unsafe, seriously misleading or dangerous clinical instruction is present.</label>
                  </div>
                )}
                <div className="button-row">
                  {resource.publication_status === 'draft' &&
                    <Button variant="primary" onClick={() => void publish(resource, reviewChecks[resource.id] ?? { privacy: false, sourceRights: false, medicalRelevance: false, educationalValue: false, clinicalSafety: false })} disabled={busy || Object.values(reviewChecks[resource.id] ?? {}).length !== 5 || Object.values(reviewChecks[resource.id] ?? {}).some((passed) => !passed)}>Review and publish</Button>}
                  <Button variant="primary" onClick={() => beginEdit(resource)} disabled={busy}>Edit</Button>
                  {resource.publication_status !== 'withdrawn' &&
                    <Button variant="secondary" onClick={() => void withdraw(resource)} disabled={busy}>Withdraw</Button>}
                  <Button variant="secondary" onClick={() => void remove(resource)} disabled={busy}>Delete</Button>
                </div>
              </Card>
            ))}
          </div>
        )
      }
      <Card>
        <h2>Management and privacy boundary</h2>
        <p>These are central platform resources, not private student uploads. Student study materials and their extracted source content are not exposed in this inventory.</p>
        <p className="muted">Edits, withdrawals and deletions are recorded against the authenticated Global Administrator.</p>
      </Card>
    </div>
  );
}
