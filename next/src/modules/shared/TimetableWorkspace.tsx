import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Portal } from '../../data/models';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { listMyStudentUnits, listMyTeachingUnits } from '../../services/supabase/institutionAcademic';
import LiveClassroom from './LiveClassroom';
import ClassAttendancePanel from './ClassAttendancePanel';

type Offering = { id: string; institution_id: string; unit_offering_id: string; academic_units: { code: string; name: string }; institution_academic_terms: { academic_year: string; semester: string } };
type Session = { id: string; institution_id: string; unit_offering_id: string; title: string; starts_at: string; ends_at: string; location: string; meeting_url: string; notes: string; status: 'scheduled'|'cancelled'; institution_unit_offerings: { academic_units: { code: string; name: string }; institution_academic_terms: { academic_year: string; semester: string } } };

export default function TimetableWorkspace({ role, institutionId }: { role: Portal; institutionId?: string }) {
  const [offerings, setOfferings] = useState<Offering[]>([]); const [sessions, setSessions] = useState<Session[]>([]);
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true); const [activeSession, setActiveSession] = useState<Session | null>(null); const [attendanceSession,setAttendanceSession]=useState<Session|null>(null); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const canManage = role === 'admin' || role === 'global_admin' || role === 'lecturer';
  const reload = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const client = requireSupabase();
      let unitRows: Offering[] = [];
      if (role === 'lecturer') unitRows = (await listMyTeachingUnits()).map((row) => ({ ...row.institution_unit_offerings, unit_offering_id: row.unit_offering_id }));
      else if (role === 'student') unitRows = (await listMyStudentUnits()).filter((row) => row.status === 'enrolled').map((row) => ({ ...row.institution_unit_offerings, unit_offering_id: row.unit_offering_id }));
      else {
        let query = client.from('institution_unit_offerings').select('id,institution_id,unit_offering_id:id,academic_units(code,name),institution_academic_terms(academic_year,semester)').eq('status','active');
        if (institutionId) query = query.eq('institution_id', institutionId);
        const { data, error: unitsError } = await query.order('created_at',{ascending:false}); if (unitsError) throw unitsError;
        unitRows = (data ?? []) as unknown as Offering[];
      }
      setOfferings(unitRows);
      const { data, error: sessionsError } = await client.from('institution_class_sessions')
        .select('id,institution_id,unit_offering_id,title,starts_at,ends_at,location,meeting_url,notes,status,institution_unit_offerings(academic_units(code,name),institution_academic_terms(academic_year,semester))')
        .gte('ends_at', new Date(Date.now()-24*60*60*1000).toISOString()).order('starts_at');
      if (sessionsError) throw sessionsError;
      setSessions((data ?? []) as unknown as Session[]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Timetable could not be loaded.'); }
    finally { setLoading(false); }
  }, [role, institutionId]);
  useEffect(() => { void reload(); }, [reload]);

  async function createSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); setBusy(true); setError(''); setNotice('');
    try {
      const offering = offerings.find((row) => (row.unit_offering_id || row.id) === String(values.get('offeringId')));
      if (!offering) throw new Error('Choose an authorised unit offering.');
      const client = requireSupabase(); const { data: auth, error: authError } = await client.auth.getUser(); if (authError) throw authError; if (!auth.user) throw new Error('Sign in to schedule a class.');
      const startsAt = new Date(String(values.get('startsAt'))); const endsAt = new Date(String(values.get('endsAt')));
      if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) throw new Error('The class end time must be after its start time.');
      const { error: insertError } = await client.from('institution_class_sessions').insert({ institution_id: offering.institution_id, unit_offering_id: offering.unit_offering_id || offering.id, title: String(values.get('title')).trim(), starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), location: String(values.get('location') ?? '').trim(), meeting_url: String(values.get('meetingUrl') ?? '').trim(), notes: String(values.get('notes') ?? '').trim(), created_by: auth.user.id, updated_by: auth.user.id });
      if (insertError) throw insertError; form.reset(); setNotice('Class session scheduled.'); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Class session could not be saved.'); }
    finally { setBusy(false); }
  }

  async function cancelSession(item: Session) {
    setBusy(true); setError(''); setNotice('');
    try { const client = requireSupabase(); const { data: auth, error: authError } = await client.auth.getUser(); if (authError) throw authError; if (!auth.user) throw new Error('Sign in to update the timetable.');
      const { error: updateError } = await client.from('institution_class_sessions').update({ status: 'cancelled', updated_by: auth.user.id }).eq('id',item.id); if (updateError) throw updateError; setNotice('Class session cancelled.'); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Class session could not be cancelled.'); } finally { setBusy(false); }
  }

  return <><div className="module-workspace"><Eyebrow>CLASS TIMETABLE</Eyebrow><div className="section-heading"><div><h1>Timetable and Classroom</h1><p className="muted">Sessions are scoped to unit offerings and visible only to enrolled students and authorised staff.</p></div><Button onClick={() => void reload()} disabled={loading}>Refresh</Button></div>
    {error && <p className="identity-error" role="alert">{error}</p>}{notice && <p role="status" className="identity-success">{notice}</p>}
    {canManage && <Card><h2>Schedule a class</h2>{offerings.length === 0 ? <EmptyState title="No authorised unit offerings">Allocate a lecturer or configure an active offering before scheduling.</EmptyState> : <form onSubmit={(event) => void createSession(event)}>
      <label className="field-label">Unit offering<select name="offeringId" required defaultValue=""><option value="" disabled>Choose offering</option>{offerings.map((row) => <option key={row.unit_offering_id || row.id} value={row.unit_offering_id || row.id}>{row.academic_units.code} · {row.academic_units.name} · {row.institution_academic_terms.academic_year} {row.institution_academic_terms.semester}</option>)}</select></label>
      <label className="field-label">Session title<input name="title" required minLength={2} maxLength={160}/></label>
      <div className="grid two"><label className="field-label">Starts<input name="startsAt" type="datetime-local" required/></label><label className="field-label">Ends<input name="endsAt" type="datetime-local" required/></label></div>
      <label className="field-label">Room or location<input name="location" maxLength={200}/></label><label className="field-label">Online classroom link (optional)<input name="meetingUrl" type="url" pattern="https://.*" maxLength={1000} placeholder="https://"/><small className="muted">Use an HTTPS meeting link from your institution’s approved provider.</small></label><label className="field-label">Class notes<textarea name="notes" rows={3} maxLength={4000}/></label><Button type="submit" variant="primary" disabled={busy}>Schedule session</Button>
    </form>}</Card>}
    <Card><h2>Upcoming and recent sessions</h2>{loading?<p role="status">Loading timetable…</p>:sessions.length===0?<EmptyState title="No class sessions scheduled">Scheduled sessions for your allocated or enrolled units will appear here.</EmptyState>:sessions.map((row)=><article className="list-row" key={row.id}><div><strong>{row.title}</strong><small>{row.institution_unit_offerings.academic_units.code} · {row.institution_unit_offerings.academic_units.name} · {row.institution_unit_offerings.institution_academic_terms.academic_year} {row.institution_unit_offerings.institution_academic_terms.semester}</small><small>{new Date(row.starts_at).toLocaleString()} – {new Date(row.ends_at).toLocaleTimeString()} · {row.location || 'Online / location not set'} · {row.status}</small>{row.notes&&<p>{row.notes}</p>}{row.status==='scheduled'&&<Button disabled={busy} onClick={()=>setActiveSession(row)}>Join live classroom</Button>}{row.status==='scheduled'&&row.meeting_url&&<p><a href={row.meeting_url} target="_blank" rel="noreferrer">Open external meeting link</a></p>}</div><div className="button-row">{canManage&&<Button variant="secondary" onClick={()=>setAttendanceSession(row)}>Attendance</Button>}{canManage&&row.status==='scheduled'&&<Button disabled={busy} onClick={()=>void cancelSession(row)}>Cancel session</Button>}</div></article>)}</Card>
  </div>{activeSession && <LiveClassroom sessionId={activeSession.id} title={activeSession.title} onClose={() => setActiveSession(null)} />}{attendanceSession&&<ClassAttendancePanel sessionId={attendanceSession.id} title={attendanceSession.title}/>}</>;
}
