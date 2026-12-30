import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { ScreenId } from '../../data/models';
import { Button, Card, Eyebrow, EmptyState } from '../../components/ui/Primitives';
import { getInstitutionAdminInstitutions } from '../../services/identity/auth';
import { requireSupabase } from '../../services/supabase/client';

type Institution = { id: string; name: string };
type Term = { id: string; academic_year: string; semester: string; starts_on: string | null; ends_on: string | null; status: 'planned' | 'active' | 'closed' };
type Offering = { id: string; programme_id: string; status: string; programmes: { name: string } | { name: string }[] | null };
type Intake = { id: string; institution_id: string; programme_offering_id: string; academic_term_id: string | null; intake_name: string; starts_on: string | null; ends_on: string | null; status: string; created_at: string; institution_programme_offerings: Offering | Offering[] | null; institution_academic_terms: Term | Term[] | null };
type Enrolment = { id: string; user_id: string; programme_id: string; year_of_study: string | null; status: string; intake_id: string | null };

const errorText = (cause: unknown) => cause instanceof Error ? cause.message : 'The requested records could not be loaded.';
const dateText = (value: string | null) => value ? new Date(value + 'T00:00:00').toLocaleDateString() : 'Not set';
const one = <T,>(value: T | T[] | null): T | null => Array.isArray(value) ? value[0] ?? null : value;

export default function InstitutionOperationsWorkspace({ screen }: { screen: ScreenId }) {
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [institutionId, setInstitutionId] = useState('');
  const [terms, setTerms] = useState<Term[]>([]);
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [intakes, setIntakes] = useState<Intake[]>([]);
  const [enrolments, setEnrolments] = useState<Enrolment[]>([]);
  const [counts, setCounts] = useState({ students: 0, tutors: 0, programmes: 0, units: 0, terms: 0, intakes: 0, assessments: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    void getInstitutionAdminInstitutions().then(rows => {
      setInstitutions(rows);
      if (rows.length === 1) setInstitutionId(rows[0].id);
    }).catch(cause => setError(errorText(cause)));
  }, []);

  const reload = useCallback(async () => {
    if (!institutionId) return;
    setError('');
    const client = requireSupabase();
    if (screen === 'academic-years') {
      const { data, error: queryError } = await client.from('institution_academic_terms').select('id,academic_year,semester,starts_on,ends_on,status').eq('institution_id', institutionId).order('academic_year', { ascending: false }).order('starts_on', { ascending: true });
      if (queryError) throw queryError;
      setTerms((data ?? []) as Term[]);
    } else if (screen === 'intakes') {
      const [intakeRows, offeringRows, termRows, enrolmentRows] = await Promise.all([
        client.from('institution_intakes').select('id,institution_id,programme_offering_id,academic_term_id,intake_name,starts_on,ends_on,status,created_at,institution_programme_offerings(id,programme_id,status,programmes(name)),institution_academic_terms(id,academic_year,semester,starts_on,ends_on,status)').eq('institution_id', institutionId).order('created_at', { ascending: false }),
        client.from('institution_programme_offerings').select('id,programme_id,status,programmes(name)').eq('institution_id', institutionId).eq('status', 'active'),
        client.from('institution_academic_terms').select('id,academic_year,semester,starts_on,ends_on,status').eq('institution_id', institutionId).order('academic_year', { ascending: false }),
        client.from('student_enrolments').select('id,user_id,programme_id,year_of_study,status,intake_id').eq('institution_id', institutionId).eq('status', 'active'),
      ]);
      if (intakeRows.error) throw intakeRows.error;
      if (offeringRows.error) throw offeringRows.error;
      if (termRows.error) throw termRows.error;
      if (enrolmentRows.error) throw enrolmentRows.error;
      setIntakes((intakeRows.data ?? []) as unknown as Intake[]);
      setOfferings((offeringRows.data ?? []) as unknown as Offering[]);
      setTerms((termRows.data ?? []) as Term[]);
      setEnrolments((enrolmentRows.data ?? []) as Enrolment[]);
    } else {
      const results = await Promise.all([
        client.from('institutional_records').select('id', { count: 'exact', head: true }).eq('institution_id', institutionId).eq('account_type', 'student'),
        client.from('institutional_records').select('id', { count: 'exact', head: true }).eq('institution_id', institutionId).eq('account_type', 'tutor'),
        client.from('institution_programme_offerings').select('id', { count: 'exact', head: true }).eq('institution_id', institutionId).eq('status', 'active'),
        client.from('institution_unit_offerings').select('id', { count: 'exact', head: true }).eq('institution_id', institutionId).eq('status', 'active'),
        client.from('institution_academic_terms').select('id', { count: 'exact', head: true }).eq('institution_id', institutionId),
        client.from('institution_intakes').select('id', { count: 'exact', head: true }).eq('institution_id', institutionId),
        client.from('assessments').select('id', { count: 'exact', head: true }).eq('institution_id', institutionId),
      ]);
      const failed = results.find(result => result.error);
      if (failed?.error) throw failed.error;
      setCounts({ students: results[0].count ?? 0, tutors: results[1].count ?? 0, programmes: results[2].count ?? 0, units: results[3].count ?? 0, terms: results[4].count ?? 0, intakes: results[5].count ?? 0, assessments: results[6].count ?? 0 });
    }
  }, [institutionId, screen]);

  useEffect(() => { void reload().catch(cause => setError(errorText(cause))); }, [reload]);

  const saveTerm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!institutionId) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const client = requireSupabase();
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError || !userData.user) throw userError ?? new Error('Sign in again to continue.');
      const { error: saveError } = await client.from('institution_academic_terms').insert({
        institution_id: institutionId,
        academic_year: String(data.get('academicYear')).trim(),
        semester: String(data.get('semester')).trim(),
        starts_on: String(data.get('startsOn') || '') || null,
        ends_on: String(data.get('endsOn') || '') || null,
        status: 'planned',
        created_by: userData.user.id,
      });
      if (saveError) throw saveError;
      form.reset();
      setNotice('Academic period created.');
      await reload();
    } catch (cause) { setError(errorText(cause)); } finally { setBusy(false); }
  };

  const changeTermStatus = async (term: Term, status: Term['status']) => {
    setBusy(true); setError('');
    try {
      const { error: saveError } = await requireSupabase().from('institution_academic_terms').update({ status }).eq('id', term.id).eq('institution_id', institutionId);
      if (saveError) throw saveError;
      await reload();
    } catch (cause) { setError(errorText(cause)); } finally { setBusy(false); }
  };

  const saveIntake = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!institutionId) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const client = requireSupabase();
      const selectedOffering = offerings.find(row => row.id === String(data.get('offeringId')));
      if (!selectedOffering) throw new Error('Choose an active programme offering.');
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError || !userData.user) throw userError ?? new Error('Sign in again to continue.');
      const { error: saveError } = await client.from('institution_intakes').insert({
        institution_id: institutionId,
        programme_offering_id: selectedOffering.id,
        programme_id: selectedOffering.programme_id,
        academic_term_id: String(data.get('termId') || '') || null,
        intake_name: String(data.get('intakeName')).trim(),
        starts_on: String(data.get('startsOn') || '') || null,
        ends_on: String(data.get('endsOn') || '') || null,
        status: 'planned',
        created_by: userData.user.id,
      });
      if (saveError) throw saveError;
      form.reset();
      setNotice('Intake created.');
      await reload();
    } catch (cause) { setError(errorText(cause)); } finally { setBusy(false); }
  };

  const changeIntakeStatus = async (intake: Intake, status: Intake['status']) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: updateError } = await requireSupabase().from('institution_intakes').update({ status }).eq('id', intake.id).eq('institution_id', institutionId);
      if (updateError) throw updateError;
      setNotice('Intake status updated.');
      await reload();
    } catch (cause) { setError(errorText(cause)); } finally { setBusy(false); }
  };

  const assignStudent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const intakeId = String(data.get('intakeId'));
    const enrolmentId = String(data.get('enrolmentId'));
    const enrolment = enrolments.find(row => row.id === enrolmentId);
    if (!enrolment || !intakeId) return;
    const intake = intakes.find(row => row.id === intakeId);
    const offering = intake ? one(intake.institution_programme_offerings) : null;
    if (!intake || !offering || offering.programme_id !== enrolment.programme_id) {
      setError('Choose a student whose programme matches the selected intake.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: saveError } = await requireSupabase().from('student_enrolments').update({ intake_id: intakeId }).eq('id', enrolmentId).eq('institution_id', institutionId);
      if (saveError) throw saveError;
      setNotice('Student added to intake.');
      await reload();
    } catch (cause) { setError(errorText(cause)); } finally { setBusy(false); }
  };

  const studentOptions = useMemo(() => enrolments.filter(row => !row.intake_id), [enrolments]);
  const title = screen === 'academic-years' ? 'Academic years and periods' : screen === 'intakes' ? 'Intakes and cohorts' : 'Institution analytics';

  return <section className="module-workspace">
    <div className="section-heading"><div><Eyebrow>INSTITUTION ADMINISTRATION</Eyebrow><h2>{title}</h2></div><Button variant="secondary" disabled={busy || !institutionId} onClick={() => void reload()}>Refresh</Button></div>
    <label className="field-label">Institution<select value={institutionId} onChange={event => setInstitutionId(event.target.value)}><option value="">Choose institution</option>{institutions.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
    {error && <p className="identity-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!institutionId && <EmptyState title="Choose an institution">Select an institution you are authorised to manage.</EmptyState>}
    {screen === 'academic-years' && institutionId && <>
      <Card><h3>Create academic period</h3><form onSubmit={event => void saveTerm(event)}><div className="grid two"><Field name="academicYear" label="Academic year (e.g. 2027)" required/><Field name="semester" label="Semester / term" required/><Field name="startsOn" label="Start date" type="date"/><Field name="endsOn" label="End date" type="date"/></div><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Create period'}</Button></form></Card>
      <Card><h3>Academic periods</h3>{terms.length === 0 ? <EmptyState title="No academic periods">Create the first period for this institution.</EmptyState> : terms.map(term => <div className="list-row" key={term.id}><div><b>{term.academic_year} · {term.semester}</b><small>{dateText(term.starts_on)} – {dateText(term.ends_on)} · {term.status}</small></div><div className="button-row">{term.status !== 'active' && <Button size="sm" disabled={busy} onClick={() => void changeTermStatus(term,'active')}>Set active</Button>}{term.status !== 'closed' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void changeTermStatus(term,'closed')}>Close</Button>}{term.status !== 'planned' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void changeTermStatus(term,'planned')}>Reopen as planned</Button>}</div></div>)}</Card>
    </>}
    {screen === 'intakes' && institutionId && <>
      <Card><h3>Create intake</h3><form onSubmit={event => void saveIntake(event)}><Field name="intakeName" label="Intake / cohort name" required/><label className="field-label">Programme offering<select name="offeringId" required defaultValue=""><option value="">Choose programme</option>{offerings.map(row => <option key={row.id} value={row.id}>{one(row.programmes)?.name ?? 'Programme'}</option>)}</select></label><label className="field-label">Academic period<select name="termId" defaultValue=""><option value="">No period selected</option>{terms.map(row => <option key={row.id} value={row.id}>{row.academic_year} · {row.semester}</option>)}</select></label><div className="grid two"><Field name="startsOn" label="Start date" type="date"/><Field name="endsOn" label="End date" type="date"/></div><Button type="submit" disabled={busy || !offerings.length}>{busy ? 'Saving…' : 'Create intake'}</Button></form></Card>
      <Card><h3>Assign active students</h3><form onSubmit={event => void assignStudent(event)}><label className="field-label">Intake<select name="intakeId" required defaultValue=""><option value="">Choose intake</option>{intakes.filter(row => !['completed','cancelled'].includes(row.status)).map(row => <option key={row.id} value={row.id}>{row.intake_name}</option>)}</select></label><label className="field-label">Student enrolment<select name="enrolmentId" required defaultValue=""><option value="">Choose student enrolment</option>{studentOptions.map(row => <option key={row.id} value={row.id}>Student {row.user_id.slice(0,8)} · Programme {row.programme_id.slice(0,8)} · Year {row.year_of_study ?? 'Not set'}</option>)}</select></label><Button type="submit" disabled={busy || !studentOptions.length || !intakes.length}>{busy ? 'Saving…' : 'Add student to intake'}</Button></form></Card>
      <Card><h3>Intake register</h3>{intakes.length === 0 ? <EmptyState title="No intakes created">Create an intake under an active programme offering.</EmptyState> : intakes.map(row => { const offering = one(row.institution_programme_offerings); const term = one(row.institution_academic_terms); const members = enrolments.filter(item => item.intake_id === row.id).length; return <div className="list-row" key={row.id}><div><b>{row.intake_name}</b><small>{one(offering?.programmes ?? null)?.name ?? 'Programme'} · {term ? term.academic_year + ' · ' + term.semester : 'No academic period'} · {members} currently loaded students · {row.status}</small></div><div className="button-row">{row.status === 'planned' && <Button size="sm" disabled={busy} onClick={() => void changeIntakeStatus(row,'open')}>Open intake</Button>}{row.status === 'open' && <Button size="sm" disabled={busy} onClick={() => void changeIntakeStatus(row,'active')}>Activate</Button>}{row.status === 'active' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void changeIntakeStatus(row,'completed')}>Complete</Button>}{!['completed','cancelled'].includes(row.status) && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void changeIntakeStatus(row,'cancelled')}>Cancel</Button>}</div></div>; })}</Card>
    </>}
    {screen === 'institution-analytics' && institutionId && <>
      <div className="stats"><div className="stat"><small>Student records</small><strong>{counts.students}</strong></div><div className="stat"><small>Teaching staff</small><strong>{counts.tutors}</strong></div><div className="stat"><small>Active programmes</small><strong>{counts.programmes}</strong></div><div className="stat"><small>Active unit offerings</small><strong>{counts.units}</strong></div><div className="stat"><small>Academic periods</small><strong>{counts.terms}</strong></div><div className="stat"><small>Intakes</small><strong>{counts.intakes}</strong></div><div className="stat"><small>Assessments</small><strong>{counts.assessments}</strong></div></div>
      <Card><h3>Academic operations</h3><p>Counts are drawn from live institution-scoped records. No individual student marks or private financial information is exposed in this summary.</p><Button variant="secondary" onClick={() => window.print()}>Print summary</Button></Card>
    </>}
  </section>;
}

function Field({ name, label, required = false, type = 'text' }: { name: string; label: string; required?: boolean; type?: string }) {
  return <label className="field-label">{label}<input name={name} type={type} required={required}/></label>;
}
