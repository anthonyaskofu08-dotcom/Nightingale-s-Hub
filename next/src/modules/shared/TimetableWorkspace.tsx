import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Portal } from '../../data/models';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { listMyStudentUnits, listMyTeachingUnits } from '../../services/supabase/institutionAcademic';
import LiveClassroom from './LiveClassroom';
import ClassAttendancePanel from './ClassAttendancePanel';

type Offering = { id: string; institution_id: string; unit_offering_id: string; academic_units: { code: string; name: string }; institution_academic_terms: { academic_year: string; semester: string } };
type Session = { id: string; institution_id: string; unit_offering_id: string; title: string; starts_at: string; ends_at: string; location: string; meeting_url: string; notes: string; status: 'scheduled'|'cancelled'; institution_unit_offerings: { academic_units: { code: string; name: string }; institution_academic_terms: { academic_year: string; semester: string } } };
type IndependentClass = { id: string; owner_id: string; title: string; description: string; starts_at: string; ends_at: string; invite_emails: string[]; status: 'scheduled'|'cancelled' };

const missingSchema = (error: { code?: string } | null | undefined) =>
  Boolean(error && ['PGRST202','PGRST205','42P01','42883'].includes(error.code ?? ''));

function canJoinIndependentClass(item: IndependentClass) {
  const now = Date.now();
  return now >= new Date(item.starts_at).getTime() - 30 * 60_000 &&
    now <= new Date(item.ends_at).getTime() + 3 * 60 * 60_000;
}

export default function TimetableWorkspace({ role, institutionId }: { role: Portal; institutionId?: string }) {
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [independentClasses, setIndependentClasses] = useState<IndependentClass[]>([]);
  const [isIndependentLecturer, setIsIndependentLecturer] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [currentUserId, setCurrentUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [activeIndependentClass, setActiveIndependentClass] = useState<IndependentClass | null>(null);
  const [attendanceSession, setAttendanceSession] = useState<Session | null>(null);
  const [attendanceIndependentClass, setAttendanceIndependentClass] = useState<IndependentClass | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [schemaNotice, setSchemaNotice] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    setSchemaNotice('');
    try {
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      const userId = auth.user?.id ?? '';
      setCurrentUserId(userId);

      let roleRows: {role:string;institution_id:string|null}[] = [];
      let timetableAppointments: {institution_id:string}[] = [];
      if (userId && (role === 'admin' || role === 'lecturer')) {
        const [roleResult, appointmentResult] = await Promise.all([
          client.from('role_assignments').select('role,institution_id').eq('user_id',userId).eq('status','active'),
          client.from('institution_staff_access').select('institution_id').eq('user_id',userId).eq('access_profile','timetable_coordinator').eq('status','active'),
        ]);
        if (roleResult.error) throw roleResult.error;
        if (appointmentResult.error) throw appointmentResult.error;
        roleRows = (roleResult.data ?? []) as {role:string;institution_id:string|null}[];
        timetableAppointments = (appointmentResult.data ?? []) as {institution_id:string}[];
      }
      const isInstitutionAdmin = roleRows.some((row) => row.role === 'institution_admin');
      const isInstitutionTutor = roleRows.some((row) => (row.role === 'tutor' || row.role === 'lecturer') && Boolean(row.institution_id));
      const hasTimetableAppointment = timetableAppointments.length > 0;
      const managedInstitutionIds = [...new Set([...roleRows.filter((row) => row.role === 'institution_admin').map((row) => row.institution_id), ...timetableAppointments.map((row) => row.institution_id)].filter((id): id is string => Boolean(id)))];
      const independent = roleRows.some((row) => row.role === 'independent_lecturer' && row.institution_id === null);
      const institutionWideManager = role === 'global_admin' || isInstitutionAdmin || hasTimetableAppointment;
      setIsIndependentLecturer(independent);
      setCanManage(institutionWideManager || isInstitutionTutor || independent);

      let unitRows: Offering[] = [];
      const useTutorScope = role === 'lecturer' || (role === 'admin' && !institutionWideManager && isInstitutionTutor);
      if (useTutorScope) {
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
      } else if (institutionWideManager) {
        const { data, error: unitsError } = await client.from('institution_unit_offerings')
          .select('id,institution_id,unit_offering_id:id,academic_units(code,name),institution_academic_terms(academic_year,semester)')
          .eq('status','active')
          .order('created_at',{ascending:false});
        if (unitsError && !missingSchema(unitsError) && unitsError.code !== '42501') throw unitsError;
        unitRows = (data ?? []) as unknown as Offering[];
        if (unitsError) setSchemaNotice('Institution timetable data is waiting for the academic database setup.');
        if (role !== 'global_admin' && managedInstitutionIds.length) unitRows = unitRows.filter((row) => managedInstitutionIds.includes(row.institution_id));
        if (institutionId) unitRows = unitRows.filter((row) => row.institution_id === institutionId);
      }
      setOfferings(unitRows);

      if (userId && (role === 'lecturer' || role === 'admin' || role === 'student')) {
        const { data: classes, error: classesError } = await client.from('independent_lecturer_classes')
          .select('id,owner_id,title,description,starts_at,ends_at,invite_emails,status')
          .gte('ends_at', new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString())
          .order('starts_at',{ascending:false});
        if (classesError && !missingSchema(classesError)) throw classesError;
        setIndependentClasses((classes ?? []) as IndependentClass[]);
        if (classesError) setSchemaNotice('Independent class scheduling is waiting for its database setup.');
      } else {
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
        meeting_url: '',
        invite_emails: inviteEmails,
      });
      if (insertError) throw insertError;
      form.reset();
      setNotice('Your in-app class is ready. Invited learners will see it in their Nightingale timetable after signing in with an invited email address.');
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
        <p className="muted">Schedule a live class inside Nightingale and invite learners using their account email addresses.</p>
        <form onSubmit={(event) => void createIndependentClass(event)}>
          <label className="field-label">Class title<input name="title" required minLength={2} maxLength={160} placeholder="e.g. Principles of patient assessment"/></label>
          <label className="field-label">Class description<textarea name="description" rows={3} maxLength={4000} placeholder="What learners will cover"/></label>
          <div className="grid two">
            <label className="field-label">Starts<input name="startsAt" type="datetime-local" required/></label>
            <label className="field-label">Ends<input name="endsAt" type="datetime-local" required/></label>
          </div>
          <label className="field-label">Invite learners (email addresses)<textarea name="inviteEmails" rows={3} placeholder="learner@example.com, one address per line"/></label>
          <small className="muted">Invited learners will see the scheduled class in their Timetable and Classroom after signing in with one of these email addresses.</small>
          <div className="top-gap"><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Creating class…' : 'Create class'}</Button></div>
        </form>
      </Card>}

      {(isIndependentLecturer || role === 'student' || role === 'lecturer') && (
        <Card>
          <h2>{isIndependentLecturer ? 'Your independent classes' : 'Invited independent classes'}</h2>
          {loading ? <p role="status">Loading independent classes…</p> : independentClasses.length === 0
            ? <EmptyState title={isIndependentLecturer ? 'No independent classes yet' : 'No invited classes'}>{isIndependentLecturer ? 'Create a class above and invite learners.' : 'Classes you are invited to will appear here.'}</EmptyState>
            : independentClasses.map((item) => {
              const isOwner = item.owner_id === currentUserId;
              return <article className="list-row" key={item.id}>
                <div>
                  <strong>{item.title}</strong>
                  <small>{new Date(item.starts_at).toLocaleString()} – {new Date(item.ends_at).toLocaleTimeString()} · {item.status}</small>
                  {item.description && <p>{item.description}</p>}
                  <small>{item.invite_emails.length} invited learner(s)</small>
                  <div className="button-row top-gap">
                    {item.status === 'scheduled' && <Button variant="primary" disabled={busy || !canJoinIndependentClass(item)} onClick={() => setActiveIndependentClass(item)}>
                      {canJoinIndependentClass(item) ? 'Join live classroom' : 'Classroom opens 30 minutes before class'}
                    </Button>}
                    {isOwner && isIndependentLecturer && <Button variant="secondary" onClick={() => setAttendanceIndependentClass(item)}>Attendance</Button>}
                    {isOwner && isIndependentLecturer && item.status === 'scheduled' && <Button variant="secondary" disabled={busy} onClick={() => void cancelIndependentClass(item)}>Cancel class</Button>}
                  </div>
                </div>
              </article>;
            })}
        </Card>
      )}

      {canManage && <Card>
        <h2>Schedule an institution class</h2>
        {offerings.length === 0
          ? <EmptyState title="No authorised unit offerings">Institution classes require an active unit offering and an authorised lecturer allocation.</EmptyState>
          : <form onSubmit={(event) => void createSession(event)}>
            <label className="field-label">Unit offering<select name="offeringId" required defaultValue=""><option value="" disabled>Choose offering</option>{offerings.map((row) => <option key={row.unit_offering_id || row.id} value={row.unit_offering_id || row.id}>{row.academic_units.code} · {row.academic_units.name} · {row.institution_academic_terms.academic_year} {row.institution_academic_terms.semester}</option>)}</select></label>
            <label className="field-label">Session title<input name="title" required minLength={2} maxLength={160}/></label>
            <div className="grid two"><label className="field-label">Starts<input name="startsAt" type="datetime-local" required/></label><label className="field-label">Ends<input name="endsAt" type="datetime-local" required/></label></div>
            <label className="field-label">Room or location<input name="location" maxLength={200}/></label>
            <label className="field-label">Alternative meeting link (optional)<input name="meetingUrl" type="url" pattern="https://.*" maxLength={1000} placeholder="https://"/><small className="muted">The Join live classroom button opens Nightingale’s in-app classroom. This link is only a fallback.</small></label>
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
              {row.status==='scheduled' && row.meeting_url && <p><a href={row.meeting_url} target="_blank" rel="noreferrer">Open alternative meeting link</a></p>}
            </div>
            <div className="button-row">
              {canManage && <Button variant="secondary" onClick={() => setAttendanceSession(row)}>Attendance</Button>}
              {canManage && row.status==='scheduled' && <Button disabled={busy} onClick={() => void cancelSession(row)}>Cancel session</Button>}
            </div>
          </article>)}
      </Card>
    </div>
    {activeSession && <LiveClassroom sessionId={activeSession.id} title={activeSession.title} onClose={() => setActiveSession(null)}/>}
    {activeIndependentClass && <LiveClassroom independentClassId={activeIndependentClass.id} title={activeIndependentClass.title} onClose={() => setActiveIndependentClass(null)}/>}
    {attendanceSession && <ClassAttendancePanel sessionId={attendanceSession.id} title={attendanceSession.title}/>}
    {attendanceIndependentClass && <ClassAttendancePanel independentClassId={attendanceIndependentClass.id} title={attendanceIndependentClass.title}/>}
  </>;
}
