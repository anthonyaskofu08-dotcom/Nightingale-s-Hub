import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type AuditEvent = { id: number; actor_id: string | null; institution_id: string | null; action: string; target_type: string; target_id: string | null; outcome: string; metadata: Record<string, unknown>; created_at: string };
type SupportCase = { id: string; institution_id: string | null; created_by: string; assigned_to: string | null; subject: string; description: string; priority: 'low' | 'normal' | 'high' | 'urgent'; status: 'open' | 'in_progress' | 'waiting' | 'resolved' | 'closed'; resolution: string | null; created_at: string; updated_at: string };
type CaseEvent = { id: string; actor_id: string; action: string; details: Record<string, unknown>; created_at: string };

const message = (cause: unknown) => cause instanceof Error ? cause.message : 'The requested information could not be loaded.';
const when = (value: string) => new Date(value).toLocaleString();

export function PlatformAuditWorkspace({ activityOnly = false }: { activityOnly?: boolean }) {
  const [rows, setRows] = useState<AuditEvent[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const { data, error: queryError } = await requireSupabase().from('audit_events').select('id,actor_id,institution_id,action,target_type,target_id,outcome,metadata,created_at').order('created_at', { ascending: false }).limit(300);
      if (queryError) throw queryError;
      setRows((data ?? []) as AuditEvent[]);
    } catch (cause) { setError(message(cause)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter(row => !term || [row.action,row.target_type,row.target_id,row.outcome,row.actor_id,row.institution_id,JSON.stringify(row.metadata)].some(value => String(value ?? '').toLowerCase().includes(term)));
  }, [rows,search]);

  return <section className="module-workspace">
    <div className="section-heading"><div><Eyebrow>GLOBAL GOVERNANCE</Eyebrow><h2>{activityOnly ? 'Administrator activity history' : 'Audit log'}</h2></div><Button variant="secondary" disabled={loading} onClick={() => void reload()}>Refresh</Button></div>
    <label className="field-label">Search recorded events<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Actor, action, record or outcome"/></label>
    {error && <p role="alert" className="identity-error">{error}</p>}
    {loading ? <p role="status">Loading audit records…</p> : visible.length === 0 ? <EmptyState title="No matching audit events">Recorded administrative and security events will appear here.</EmptyState> : <Card><div className="table-scroll"><table><thead><tr><th>Date</th><th>Actor</th><th>Action</th><th>Target</th><th>Outcome</th><th>Institution</th></tr></thead><tbody>{visible.map(row => <tr key={row.id}><td>{when(row.created_at)}</td><td>{row.actor_id ?? 'System'}</td><td>{row.action}</td><td>{row.target_type}{row.target_id ? ' · ' + row.target_id : ''}</td><td>{row.outcome}</td><td>{row.institution_id ?? 'Platform'}</td></tr>)}</tbody></table></div></Card>}
    <p className="muted">Showing the latest {rows.length} accessible audit events. Event access is enforced by database policies.</p>
  </section>;
}

export function PlatformSupportWorkspace() {
  const [rows, setRows] = useState<SupportCase[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [events, setEvents] = useState<CaseEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const reload = useCallback(async () => {
    const { data, error: queryError } = await requireSupabase().from('platform_support_cases').select('id,institution_id,created_by,assigned_to,subject,description,priority,status,resolution,created_at,updated_at').order('created_at', { ascending: false }).limit(300);
    if (queryError) throw queryError;
    const next = (data ?? []) as SupportCase[];
    setRows(next);
    if (!next.some(row => row.id === selectedId)) setSelectedId(next[0]?.id ?? '');
  }, [selectedId]);

  useEffect(() => { void reload().catch(cause => setError(message(cause))); }, [reload]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!selectedId) { setEvents([]); return; }
      const { data, error: queryError } = await requireSupabase().from('platform_support_case_events').select('id,actor_id,action,details,created_at').eq('case_id', selectedId).order('created_at', { ascending: false });
      if (queryError) throw queryError;
      if (active) setEvents((data ?? []) as CaseEvent[]);
    };
    void load().catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [selectedId,rows]);

  const createCase = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const client = requireSupabase();
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError || !userData.user) throw userError ?? new Error('Sign in again to continue.');
      const { data: created, error: insertError } = await client.from('platform_support_cases').insert({
        created_by: userData.user.id,
        subject: String(data.get('subject')).trim(),
        description: String(data.get('description')).trim(),
        priority: String(data.get('priority')),
        institution_id: String(data.get('institutionId') || '') || null,
      }).select('id').single();
      if (insertError) throw insertError;
      const { error: eventError } = await client.from('platform_support_case_events').insert({ case_id: created.id, actor_id: userData.user.id, action: 'case_created', details: { priority: String(data.get('priority')), institution_id: String(data.get('institutionId') || '') || null } });
      if (eventError) throw new Error('The case was created, but its history event could not be recorded: ' + eventError.message);
      form.reset();
      setNotice('Support case created.');
      await reload();
      setSelectedId(created.id);
    } catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  };

  const updateCase = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const status = String(data.get('status')) as SupportCase['status'];
    const resolution = String(data.get('resolution') ?? '').trim();
    if (['resolved','closed'].includes(status) && resolution.length < 5) {
      setError('Enter a resolution of at least five characters before resolving or closing a case.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const client = requireSupabase();
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError || !userData.user) throw userError ?? new Error('Sign in again to continue.');
      const { error: updateError } = await client.from('platform_support_cases').update({
        status,
        priority: String(data.get('priority')),
        resolution: resolution || null,
        closed_at: ['resolved','closed'].includes(status) ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      }).eq('id',selectedId);
      if (updateError) throw updateError;
      const { error: eventError } = await client.from('platform_support_case_events').insert({ case_id: selectedId, actor_id: userData.user.id, action: 'case_updated', details: { status, priority: String(data.get('priority')), has_resolution: Boolean(resolution) } });
      if (eventError) throw new Error('The case was updated, but its history event could not be recorded: ' + eventError.message);
      setNotice('Support case updated and recorded in its event history.');
      await reload();
    } catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  };

  const selected = rows.find(row => row.id === selectedId) ?? null;
  return <section className="module-workspace">
    <div className="section-heading"><div><Eyebrow>GLOBAL GOVERNANCE</Eyebrow><h2>Support and exceptional cases</h2></div><Button variant="secondary" disabled={busy} onClick={() => void reload()}>Refresh</Button></div>
    {error && <p role="alert" className="identity-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <Card><h3>Open a support case</h3><form onSubmit={event => void createCase(event)}><label className="field-label">Subject<input name="subject" minLength={4} maxLength={180} required/></label><label className="field-label">Description<textarea name="description" minLength={10} maxLength={8000} rows={4} required/></label><div className="grid two"><label className="field-label">Priority<select name="priority" defaultValue="normal"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label className="field-label">Institution ID (optional)<input name="institutionId" placeholder="Institution UUID"/></label></div><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Create case'}</Button></form></Card>
    <div className="grid two">
      <Card><h3>Case register</h3>{rows.length === 0 ? <EmptyState title="No support cases">Create a case to begin tracking an issue.</EmptyState> : rows.map(row => <button type="button" className="list-row" key={row.id} aria-pressed={selectedId === row.id} onClick={() => setSelectedId(row.id)}><span><b>{row.subject}</b><small>{row.priority} · {row.status} · {when(row.created_at)}</small></span></button>)}</Card>
      <Card><h3>Case details</h3>{!selected ? <EmptyState title="Select a case">Choose a case to review and update its status.</EmptyState> : <><p><b>{selected.subject}</b></p><p>{selected.description}</p><p className="muted">Created {when(selected.created_at)} · Case {selected.id}</p><form onSubmit={event => void updateCase(event)}><label className="field-label">Status<select name="status" defaultValue={selected.status} key={selected.id + selected.status}><option value="open">Open</option><option value="in_progress">In progress</option><option value="waiting">Waiting</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label><label className="field-label">Priority<select name="priority" defaultValue={selected.priority} key={selected.id + selected.priority}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label className="field-label">Resolution<textarea name="resolution" rows={3} defaultValue={selected.resolution ?? ''} key={selected.id + (selected.resolution ?? '')}/></label><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save case'}</Button></form><h3>Case history</h3>{events.map(row => <div className="list-row" key={row.id}><span><b>{row.action.replaceAll('_',' ')}</b><small>{when(row.created_at)} · {row.actor_id}</small></span></div>)}</>}</Card>
    </div>
  </section>;
}
