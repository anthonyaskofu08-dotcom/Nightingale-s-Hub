
import { useCallback, useEffect, useState } from 'react';
import { requireSupabase } from '../../services/supabase/client';
import { Button, Card, Eyebrow, EmptyState } from '../../components/ui/Primitives';

type RecordItem = Record<string, unknown>;
type ReviewTab = 'processing' | 'concepts' | 'drafts';

type ReviewData = {
  runs: RecordItem[];
  concepts: RecordItem[];
  drafts: RecordItem[];
};

function display(value: unknown, fallback = 'Not recorded') {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function dateLabel(value: unknown) {
  if (typeof value !== 'string') return 'Date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
}

function Status({ value }: { value: unknown }) {
  return <span className="status-chip">{display(value, 'unknown').replaceAll('_', ' ')}</span>;
}

export default function KnowledgeEngineWorkspace() {
  const [tab, setTab] = useState<ReviewTab>('processing');
  const [data, setData] = useState<ReviewData>({
    runs: [],
    concepts: [],
    drafts: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [reasonById, setReasonById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');
  const [lastLoaded, setLastLoaded] = useState('');

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const supabase = requireSupabase();

      const [runs, concepts, drafts] = await Promise.all([
        supabase.from('knowledge_engine_runs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),

        supabase.from('knowledge_engine_concepts')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),

        supabase.from('knowledge_engine_drafts')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      const failure = runs.error || concepts.error || drafts.error;
      if (failure) throw new Error(failure.message);

      setData({
        runs: runs.data ?? [],
        concepts: concepts.data ?? [],
        drafts: drafts.data ?? [],
      });
      setLastLoaded(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Knowledge Engine records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const reviewConcept = async (
    conceptId: string,
    decision: 'approved' | 'rejected',
  ) => {
    const confirmation = decision === 'approved'
      ? 'Approve this concept for eligibility for the next AI review stage?'
      : 'Reject this concept? It will not be eligible for AI generation.';

    if (!window.confirm(confirmation)) return;

    setBusyId(conceptId);
    setActionError('');

    try {
      const supabase = requireSupabase();
      const decisionReason = (reasonById[conceptId] ?? '').trim() || null;
      const { error: reviewError } = await supabase.rpc(
        'review_knowledge_concept',
        {
          p_concept_id: conceptId,
          p_decision: decision,
          p_reason: decisionReason,
        },
      );

      if (reviewError) throw new Error(reviewError.message);

      setReasonById((current) => {
        const next = { ...current };
        delete next[conceptId];
        return next;
      });
      await loadRecords();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'The review decision could not be saved.',
      );
    } finally {
      setBusyId('');
    }
  };

  const records = tab === 'processing'
    ? data.runs
    : tab === 'concepts'
      ? data.concepts
      : data.drafts;

  return (
    <>
      <Eyebrow>GLOBAL ADMINISTRATION · CONTENT GOVERNANCE</Eyebrow>
      <h1>Nightingale Knowledge Engine</h1>
      <p className="muted">
        Review document processing, privacy screening, academic concepts
        and independently generated educational notes. Original student
        documents remain private.
      </p>

      <div className="section-heading">
        <div>
          <Eyebrow>KNOWLEDGE OPERATIONS</Eyebrow>
          <h2>Review dashboard</h2>
        </div>
        <Button onClick={() => void loadRecords()} disabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh records'}
        </Button>
      </div>

      <div className="grid three">
        <Card>
          <Eyebrow>PROCESSING RECORDS</Eyebrow>
          <h2>{data.runs.length}</h2>
          <p className="muted">Processing runs</p>
        </Card>
        <Card>
          <Eyebrow>ACADEMIC CONCEPTS</Eyebrow>
          <h2>{data.concepts.length}</h2>
          <p className="muted">Extracted concept records</p>
        </Card>
        <Card>
          <Eyebrow>EDUCATIONAL NOTES</Eyebrow>
          <h2>{data.drafts.length}</h2>
          <p className="muted">Generated note drafts</p>
        </Card>
      </div>

      <div className="section-heading">
        <div>
          <Eyebrow>REVIEW WORKSPACES</Eyebrow>
          <h2>Knowledge review queue</h2>
        </div>
      </div>

      <div className="button-row">
        <Button variant={tab === 'processing' ? 'primary' : 'secondary'} onClick={() => setTab('processing')}>
          Processing
        </Button>
        <Button variant={tab === 'concepts' ? 'primary' : 'secondary'} onClick={() => setTab('concepts')}>
          Concepts
        </Button>
        <Button variant={tab === 'drafts' ? 'primary' : 'secondary'} onClick={() => setTab('drafts')}>
          Educational notes
        </Button>
      </div>

      {actionError && (
        <Card>
          <p role="alert">{actionError}</p>
        </Card>
      )}

      <Card>
        <Eyebrow>
          {tab === 'processing' ? 'PROCESSING ACTIVITY' :
            tab === 'concepts' ? 'ACADEMIC CONCEPTS' : 'GENERATED EDUCATIONAL NOTES'}
        </Eyebrow>
        <h2>
          {tab === 'processing' ? 'Processing records' :
            tab === 'concepts' ? 'Concept approval queue' : 'Academic note review'}
        </h2>

        {loading ? (
          <p className="muted">Loading records...</p>
        ) : error ? (
          <EmptyState title="Records could not be loaded">
            {error}
          </EmptyState>
        ) : records.length === 0 ? (
          <EmptyState title="No records available">
            Records will appear here when the corresponding workflow creates them.
          </EmptyState>
        ) : (
          <div className="grid">
            {records.map((record, index) => {
              const id = String(record.id ?? index);
              const status = display(record.review_status ?? record.status, 'pending');

              return (
                <Card key={id}>
                  {tab === 'processing' && (
                    <>
                      <h3>Processing record</h3>
                      <p>Material: {display(record.material_id)}</p>
                      <p>Status: <Status value={record.status} /></p>
                      <p>Stage: {display(record.stage)}</p>
                      <p>Created: {dateLabel(record.created_at)}</p>
                      <p>Error: {display(record.error_code, 'None recorded')}</p>
                    </>
                  )}

                  {tab === 'concepts' && (
                    <>
                      <h3>{display(record.concept, 'Untitled concept')}</h3>
                      <p className="muted">Material: {display(record.material_id)}</p>
                      <p>Review status: <Status value={status} /></p>
                      <p className="muted">Created: {dateLabel(record.created_at)}</p>

                      {status === 'pending' && (
                        <>
                          <label className="field-label" htmlFor={`reason-${id}`}>
                            Review reason (optional)
                          </label>
                          <textarea
                            id={`reason-${id}`}
                            className="field-input"
                            rows={2}
                            maxLength={1000}
                            value={reasonById[id] ?? ''}
                            onChange={(event) => {
                              const nextValue = event.target.value;
                              setReasonById((current) => ({ ...current, [id]: nextValue }));
                            }}
                            placeholder="Explain your decision..."
                          />
                          <div className="button-row">
                            <Button
                              disabled={Boolean(busyId)}
                              onClick={() => void reviewConcept(id, 'approved')}
                            >
                              {busyId === id ? 'Saving...' : 'Approve concept'}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={Boolean(busyId)}
                              onClick={() => void reviewConcept(id, 'rejected')}
                            >
                              Reject concept
                            </Button>
                          </div>
                        </>
                      )}

                      {typeof record.review_reason === 'string' && record.review_reason && (
                        <p className="muted">Review reason: {record.review_reason}</p>
                      )}

                      <p className="muted">
                        Approval only makes this concept eligible for a later
                        AI-generation stage. It does not publish content.
                      </p>
                    </>
                  )}

                  {tab === 'drafts' && (
                    <>
                      <h3>{display(record.title, 'Untitled educational note')}</h3>
                      <p>Status: <Status value={record.status} /></p>
                      <p>Privacy review: <Status value={record.privacy_review_status} /></p>
                      <p>Source review: <Status value={record.source_review_status} /></p>
                      <p className="muted">Created: {dateLabel(record.created_at)}</p>
                      <p className="muted">Drafts are not automatically published.</p>
                    </>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="callout-card">
        <h3>Privacy and publication safeguards</h3>
        <ul>
          <li>Original student files remain in private storage.</li>
          <li>Extracted passages and identifiable information must never be sent to OpenAI.</li>
          <li>Only approved, de-identified concepts may enter the AI generation stage.</li>
          <li>Generated notes require privacy, source and academic review.</li>
          <li>Publication requires a separate authorised decision.</li>
        </ul>
      </Card>

      <p className="muted">
        {lastLoaded ? `Last refreshed: ${lastLoaded}` : ''}
      </p>
    </>
  );
}
