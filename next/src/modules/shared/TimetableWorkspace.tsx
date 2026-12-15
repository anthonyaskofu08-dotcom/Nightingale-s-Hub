import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Portal } from '../../data/models';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { listMyStudentUnits, listMyTeachingUnits } from '../../services/supabase/institutionAcademic';
import LiveClassroom from './LiveClassroom';
import ClassAttendancePanel from './ClassAttendancePanel';

type Offering = { id: string; institution_id: string; unit_offering_id: string; academic_units: { code: string; name: string }; institution_academic_terms: { academic_year: string; semester: string } };
type Session = { id: string; institution_id: string; unit_offering_id: string; title: string; starts_at: string; ends_at: string; location: string; meeting_url: string; notes: string; status: 'scheduled'|'cancelled'; institution_unit_offerings: { academic_units: { code: string; name: string }; institution_academic_terms: { academic_year: string; semester: string } } };
type IndependentClass = { id: string; owner_id: string; title: string; description: string; starts_at: string; ends_at: string; meeting_url: string; invite_emails: string[]; status: 'scheduled'|'cancelled' };

const missingSchema = (error: { code?: string } | null | undefined) =>
  Boolean(error && ['PGRST202','PGRST205','42P01','42883'].includes(error.code ?? ''));

function calendarDate(value: string) {
  return new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function openCalendarInvitation(item: IndependentClass) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: item.title,
    dates: `${calendarDate(item.starts_at)}/${calendarDate(item.ends_at)}`,
    details: [item.description, `Google Meet: ${item.meeting_url}`].filter(Boolean).join('\n\n'),
    location: item.meeting_url,
    ctz: 'Africa/Nairobi',
  });
  if (item.invite_emails.length) params.set('add', item.invite_emails.join(','));
  window.open(`https://calendar.google.com/calendar/render?${params.toString()}`, '_blank', 'noopener,noreferrer');
}

export default function TimetableWorkspace({ role, institutionId }: { role: Portal; institutionId?: string }) {
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [independentClasses, setIndependentClasses] = useState<IndependentClass[]>([]);
  const [isIndependentLecturer, setIsIndependentLecturer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [attendanceSession, setAttendanceSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [schemaNotice, setSchemaNotice] = useState('');
  const canManage = role === 'admin' || role === 'global_admin' || role === 'lecturer';

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    setSchemaNotice('');
    try {
      const client = requireSupabase();
      let unitRows: Offering[] = [];
      if (role === 'lecturer') {
        try {
          unitRows = (await listMyTeachingUnits()).map((row) => ({ ...row.institution_unit_offerings, unit_offering_id: row.unit_offering_id }));
        } catch (cause) {
          if (!missingSchema(cause as { code?: string })) throw cause;
          setSchemaNotice('Institution teaching allocations are waiting for the academic database setup. Your independent classes can still be managed here once their setup is applied.');
        }
      } else if (role === 'student') {
        try {
          unitRows = (await listMyStudentUnits()).filter((row) => row.status === 'enrolled').map((row) => ({ ...row.institution_unit_offerings, unit_offering_id: row.unit_offering_id }));
        } catch (cause) {
          if (!missingSchema(cause as { code?: string })) throw cause;
          setSchemaNotice('Your institution timetable is waiting for the academic database setup.');
        }
      } else {
        const { data, error: unitsError } = await client.from('institution_unit_offerings')
          .select('id,institution_id,unit_offering_id:id,academic_units(code,name),institution_academic_terms(academic_year,semester)')
          .eq('status','active')
          .order('created_at',{ascending:false});
        if (unitsError && !missingSchema(unitsError) && unitsError.code !== '42501') throw unitsError;
        unitRows = (data ?? []) as unknown as Offering[];
        if (unitsError) setSchemaNotice('Institution timetable data is waiting for the academic database setup.');
        if (institutionId) unitRows = unitRows.filter((row) => row.institution_id === institutionId);
      }
      setOfferings(unitRows);

      if (role === 'lecturer' || role === 'admin') {
        const { data: auth, error: authError } = await client.auth.getUser();
        if (authError) throw authError;
        if (auth.user) {
          const { data: independentRole, error: roleError } = await client.from('role_assignments')
            .select('id').eq('user_id',auth.user.id).eq('role','independent_lecturer')
            .eq('status','active').is('institution_id',null).maybeSingle();
          if (roleError) throw roleError;
          const independent = Boolean(independentRole);
          setIsIndependentLecturer(independent);
          if (independent) {
            const { data: classes, error: classesError } = await client.from('independent_lecturer_classes')
              .select('id,owner_id,title,description,starts_at,ends_at,meeting_url,invite_emails,status')
              .order('starts_at',{ascending:true});
            if (classesError && !missingSchema(classesError)) throw classesError;
            setIndependentClasses((classes ?? []) as IndependentClass[]);
            if (classesError) setSchemaNotice('Independent class scheduling is ready in the application but is waiting for its database migration.');
          } else {
            setIndependentClasses([]);
          }
        }
      } else {
        setIsIndependentLecturer(false);
        setIndependentClasses([]);
      }

      const { data, error: sessionsError } = await client.from('institution_class_sessions')
        .select('id,institution_id,unit_offering_id,title,starts_at,ends_at,location,meeting_url,notes,status,institution_unit_offerings(academic_units(code,name),institution_academic_terms(academic_year,semester))')
        .gte('ends_at', new Date(Date.now()-24*60*60*1000).toISOString())
        .order('starts_at');
      if (sessionsError && !missingSchema(sessionsError) && sessionsError.code !== '42501') throw sessionsError;
      setSessions((data ?? []) as unknown as Session[]);
      if (sessionsError && !schemaNotice) setSchemaNotice('Institution class sessions are waiting for the timetable database setup.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Timetable could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [role, institutionId]);
  useEffect(() => { void reload(); }, [reload]);

  async function createSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const offering = offerings.find((row) => (row.unit_offering_id || row.id) === String(values.get('offeringId')));
      if (!offering) throw new Error('Choose an authorised unit offering.');
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to schedule a class.');
      const startsAt = new Date(String(values.get('startsAt')));
      const endsAt = new Date(String(values.get('endsAt')));
      if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) throw new Error('The class end time must be after its start time.');
      const { error: insertError } = await client.from('institution_class_sessions').insert({
        institution_id: offering.institution_id,
        unit_offering_id: offering.unit_offering_id || offering.id,
        title: String(values.get('title')).trim(),
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        location: String(values.get('location') ?? '').trim(),
        meeting_url: String(values.get('meetingUrl') ?? '').trim(),
        notes: String(values.get('notes') ?? '').trim(),
        created_by: auth.user.id,
        updated_by: auth.user.id,
      });
      if (insertError) throw insertError;
      form.reset(); setNotice('Class session scheduled.'); await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Class session could not be saved.');
    } finally { setBusy(false); }
  }

  async function createIndependentClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const startsAt = new Date(String(values.get('startsAt')));
      const endsAt = new Date(String(values.get('endsAt')));
      if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) {
        throw new Error('The class end time must be after its start time.');
      }
      if (startsAt <= new Date()) throw new Error('Choose a start time in the future.');
      const meetingUrl = String(values.get('meetingUrl') ?? '').trim();
      if (!/^https:\/\/meet\.google\.com\//i.test(meetingUrl)) {
        throw new Error('Enter a Google Meet link beginning with https://meet.google.com/.');
      }
      const inviteEmails = [...new Set(String(values.get('inviteEmails') ?? '')
        .split(/[\n,;]+/).map((email) => email.trim().toLowerCase()).filter(Boolean))];
      if (inviteEmails.length > 100 || inviteEmails.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        throw new Error('Check the guest email addresses. Enter one valid address per line.');
      }
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to create your class.');
      const { error: insertError } = await client.from('independent_lecturer_classes').insert({
        owner_id: auth.user.id,
        title: String(values.get('title')).trim(),
        description: String(values.get('description') ?? '').trim(),
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        meeting_url: meetingUrl,
        invite_emails: inviteEmails,
      });
      if (insertError) throw insertError;
      form.reset();
      setNotice('Your class has been created. Open its Google Calendar invitation to send the guest list.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your class could not be created.');
    } finally { setBusy(false); }
  }

  async function cancelSession(item: Session) {
    setBusy(true); setError(''); setNotice('');
    try {
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to update the timetable.');
      const { error: updateError } = await client.from('institution_class_sessions')
        .update({ status: 'cancelled', updated_by: auth.user.id }).eq('id',item.id);
      if (updateError) throw updateError;
      setNotice('Class session cancelled.'); await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Class session could not be cancelled.');
    } finally { setBusy(false); }
  }

  async function cancelIndependentClass(item: IndependentClass) {
    if (!window.confirm(`Cancel “${item.title}”?`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: updateError } = await requireSupabase().from('independent_lecturer_classes')
        .update({ status: 'cancelled' }).eq('id',item.id);
      if (updateError) throw updateError;
      setNotice('Class cancelled.'); await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Class could not be cancelled.');
    } finally { setBusy(false); }
  }

  return <>
    <div className="module-workspace">
      <Eyebrow>CLASS TIMETABLE</Eyebrow>
      <div className="section-heading">
        <div><h1>Timetable and Classroom</h1><p className="muted">Your teaching sessions, independent classes and scheduled meetings.</p></div>
        <Button onClick={() => void reload()} disabled={loading}>Refresh</Button>
      </div>
      {error && <p className="identity-error" role="alert">{error}</p>}
      {notice && <p role="status" className="identity-success">{notice}</p>}
      {schemaNotice && <p className="muted" role="status">{schemaNotice}</p>}

      {isIndependentLecturer && <Card>
        <h2>Create your own class</h2>
        <p className="muted">Schedule a class independently of a college timetable. Create a Google Meet link first, then add it here with your guests.</p>
        <div className="button-row">
          <Button type="button" onClick={() => window.open('https://meet.google.com/new','_blank','noopener,noreferrer')}>Create Google Meet link</Button>
        </div>
        <form onSubmit={(event) => void createIndependentClass(event)}>
          <label className="field-label">Class title<input name="title" required minLength={2} maxLength={160} placeholder="e.g. Principles of patient assessment"/></label>
          <label className="field-label">Class description<textarea name="description" rows={3} maxLength={4000} placeholder="What learners will cover"/></label>
          <div className="grid two">
            <label className="field-label">Starts<input name="startsAt" type="datetime-local" required/></label>
            <label className="field-label">Ends<input name="endsAt" type="datetime-local" required/></label>
          </div>
          <label className="field-label">Google Meet link<input name="meetingUrl" type="url" required pattern="https://meet[.]google[.]com/.*" placeholder="https://meet.google.com/xxx-xxxx-xxx"/></label>
          <label className="field-label">Invite learners (email addresses)<textarea name="inviteEmails" rows={3} placeholder="learner@example.com, one address per line"/></label>
          <small className="muted">After saving, open the Google Calendar invitation for this class. Calendar opens with the guest list and Meet link; save the event there to send invitations.</small>
          <div className="top-gap"><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Creating class…' : 'Create class'}</Button></div>
        </form>
      </Card>}

      {isIndependentLecturer && <Card>
        <h2>Your independent classes</h2>
        {loading ? <p role="status">Loading your classes…</p> : independentClasses.length === 0
          ? <EmptyState title="No independent classes yet">Create a class above and invite learners through Google Calendar.</EmptyState>
          : independentClasses.map((item) => <article className="list-row" key={item.id}>
            <div>
              <strong>{item.title}</strong>
              <small>{new Date(item.starts_at).toLocaleString()} – {new Date(item.ends_at).toLocaleTimeString()} · {item.status}</small>
              {item.description && <p>{item.description}</p>}
              <small>{item.invite_emails.length} guest(s) · Google Meet</small>
              {item.status === 'scheduled' && <div className="button-row top-gap">
                <Button onClick={() => window.open(item.meeting_url,'_blank','noopener,noreferrer')}>Open Google Meet</Button>
                <Button variant="primary" onClick={() => openCalendarInvitation(item)}>Prepare Google Calendar invitation</Button>
                <Button variant="secondary" disabled={busy} onClick={() => void cancelIndependentClass(item)}>Cancel class</Button>
              </div>}
            </div>
          </article>)}
      </Card>}

      {canManage && <Card>
        <h2>Schedule an institution class</h2>
        {offerings.length === 0
          ? <EmptyState title="No authorised unit offerings">Institution classes require an active unit offering and an authorised lecturer allocation.</EmptyState>
          : <form onSubmit={(event) => void createSession(event)}>
            <label className="field-label">Unit offering<select name="offeringId" required defaultValue=""><option value="" disabled>Choose offering</option>{offerings.map((row) => <option key={row.unit_offering_id || row.id} value={row.unit_offering_id || row.id}>{row.academic_units.code} · {row.academic_units.name} · {row.institution_academic_terms.academic_year} {row.institution_academic_terms.semester}</option>)}</select></label>
            <label className="field-label">Session title<input name="title" required minLength={2} maxLength={160}/></label>
            <div className="grid two"><label className="field-label">Starts<input name="startsAt" type="datetime-local" required/></label><label className="field-label">Ends<input name="endsAt" type="datetime-local" required/></label></div>
            <label className="field-label">Room or location<input name="location" maxLength={200}/></label>
            <label className="field-label">Online classroom link (optional)<input name="meetingUrl" type="url" pattern="https://.*" maxLength={1000} placeholder="https://"/><small className="muted">Use an HTTPS meeting link from your institution’s approved provider.</small></label>
            <label className="field-label">Class notes<textarea name="notes" rows={3} maxLength={4000}/></label>
            <Button type="submit" variant="primary" disabled={busy}>Schedule session</Button>
          </form>}
      </Card>}

      <Card>
        <h2>Institution timetable</h2>
        {loading ? <p role="status">Loading timetable…</p> : sessions.length === 0
          ? <EmptyState title="No institution class sessions">Sessions for your allocated or enrolled units will appear here.</EmptyState>
          : sessions.map((row) => <article className="list-row" key={row.id}>
            <div>
              <strong>{row.title}</strong>
              <small>{row.institution_unit_offerings?.academic_units?.code} · {row.institution_unit_offerings?.academic_units?.name} · {row.institution_unit_offerings?.institution_academic_terms?.academic_year} {row.institution_unit_offerings?.institution_academic_terms?.semester}</small>
              <small>{new Date(row.starts_at).toLocaleString()} – {new Date(row.ends_at).toLocaleTimeString()} · {row.location || 'Online / location not set'} · {row.status}</small>
              {row.notes && <p>{row.notes}</p>}
              {row.status==='scheduled' && <Button disabled={busy} onClick={() => setActiveSession(row)}>Join live classroom</Button>}
              {row.status==='scheduled' && row.meeting_url && <p><a href={row.meeting_url} target="_blank" rel="noreferrer">Open external meeting link</a></p>}
            </div>
            <div className="button-row">
              {canManage && <Button variant="secondary" onClick={() => setAttendanceSession(row)}>Attendance</Button>}
              {canManage && row.status==='scheduled' && <Button disabled={busy} onClick={() => void cancelSession(row)}>Cancel session</Button>}
            </div>
          </article>)}
      </Card>
    </div>
    {activeSession && <LiveClassroom sessionId={activeSession.id} title={activeSession.title} onClose={() => setActiveSession(null)}/>}
    {attendanceSession && <ClassAttendancePanel sessionId={attendanceSession.id} title={attendanceSession.title}/>}
  </>;
}
