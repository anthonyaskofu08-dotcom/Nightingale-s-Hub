import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { allocateLecturer, closeStudentUnitEnrolment, createAcademicTerm, createUnitOffering, enrollStudent, loadInstitutionAcademic, recordHistoricalAcademicResult } from '../../services/supabase/institutionAcademic';

export default function InstitutionAcademicManagement({ institutionId }: { institutionId: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadInstitutionAcademic>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const reload = useCallback(async () => {
    if (!institutionId) { setData(null); return; }
    setError('');
    try { setData(await loadInstitutionAcademic(institutionId)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Academic records could not be loaded.'); }
  }, [institutionId]);
  useEffect(() => { void reload(); }, [reload]);

  async function run(action: () => Promise<void>, success: string, form?: HTMLFormElement) {
    setBusy(true); setError(''); setMessage('');
    try { await action(); setMessage(success); form?.reset(); await reload(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The academic record could not be saved.'); }
    finally { setBusy(false); }
  }
  if (!institutionId) return <Card><p>Select an institution to manage its terms, units and allocations.</p></Card>;

  const units = data?.units ?? [];
  const terms = data?.terms ?? [];
  const offerings = data?.offerings ?? [];
  const students = (data?.accounts ?? []).filter((account) => account.role === 'student');
  const lecturers = (data?.accounts ?? []).filter((account) => account.role === 'lecturer');
  const accountsById = new Map((data?.accounts ?? []).map((account) => [account.user_id, account]));

  return <div className="institution-academic-management">
    <Eyebrow>INSTITUTIONAL ACADEMIC STRUCTURE</Eyebrow>
    <h2>Terms, units and allocations</h2>
    <p className="muted">Configure the active academic year, offer units from the approved catalogue, then allocate linked student and lecturer accounts.</p>
    {error && <p className="identity-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {!data ? <Card><p role="status">Loading institutional academic records…</p></Card> : <>
      <Card><h3>Create academic term</h3><form onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); void run(() => createAcademicTerm({ institutionId, academicYear: String(values.get('academicYear')), semester: String(values.get('semester')), startsOn: String(values.get('startsOn') ?? ''), endsOn: String(values.get('endsOn') ?? '') }), 'Academic term created.', form); }}>
        <div className="grid two"><label className="field-label">Academic year<input name="academicYear" required placeholder="2026/2027" maxLength={24} /></label><label className="field-label">Semester<input name="semester" required placeholder="Semester 1" maxLength={40} /></label></div>
        <div className="grid two"><label className="field-label">Starts<input type="date" name="startsOn" /></label><label className="field-label">Ends<input type="date" name="endsOn" /></label></div>
        <Button type="submit" variant="primary" disabled={busy}>Create term</Button>
      </form></Card>
      <Card><h3>Offer an academic unit</h3>{units.length === 0 ? <EmptyState title="No central units available">An authorised global administrator must publish units for this institution to offer.</EmptyState> : terms.length === 0 ? <EmptyState title="Create a term first">Unit offerings must belong to an institutional academic term.</EmptyState> : <form onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); const unit = units.find((item) => item.id === String(values.get('unitId'))); if (!unit) return; void run(() => createUnitOffering({ institutionId, termId: String(values.get('termId')), unit, year: Number(values.get('year')), className: String(values.get('className') ?? '') }), 'Unit offering created.', form); }}>
        <label className="field-label">Academic unit<select name="unitId" required defaultValue=""><option value="" disabled>Choose a published unit</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.code} · {unit.name}</option>)}</select></label>
        <label className="field-label">Term<select name="termId" required defaultValue=""><option value="" disabled>Choose a term</option>{terms.map((term) => <option key={term.id} value={term.id}>{term.academic_year} · {term.semester}</option>)}</select></label>
        <div className="grid two"><label className="field-label">Year of study<input type="number" name="year" min="1" max="10" defaultValue="1" required /></label><label className="field-label">Class or cohort<input name="className" maxLength={100} placeholder="Optional class name" /></label></div>
        <Button type="submit" variant="primary" disabled={busy}>Create unit offering</Button>
      </form>}</Card>
      <Card><h3>Enrol a student in a unit</h3>{students.length === 0 || offerings.length === 0 ? <p className="muted">Verified linked student records and active unit offerings are required.</p> : <form onSubmit={(event) => { event.preventDefault(); const values = new FormData(event.currentTarget); void run(() => enrollStudent({ institutionId, studentId: String(values.get('studentId')), offeringId: String(values.get('offeringId')) }), 'Student enrolled in unit.', event.currentTarget); }}>
        <label className="field-label">Student<select name="studentId" required defaultValue=""><option value="" disabled>Choose student</option>{students.map((item) => <option key={item.user_id} value={item.user_id}>{item.name} · {item.identifier}</option>)}</select></label>
        <label className="field-label">Unit offering<select name="offeringId" required defaultValue=""><option value="" disabled>Choose offering</option>{offerings.filter((item) => item.status === 'active').map((item) => <option key={item.id} value={item.id}>{item.academic_units.code} · {item.academic_units.name} · {item.programmes.name} · Year {item.year_of_study}</option>)}</select></label>
        <Button type="submit" variant="primary" disabled={busy}>Enrol student</Button>
      </form>}</Card>
      <Card><h3>Allocate lecturer</h3>{lecturers.length === 0 || offerings.length === 0 ? <p className="muted">Verified linked lecturer records and unit offerings are required.</p> : <form onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); void run(() => allocateLecturer({ institutionId, lecturerId: String(values.get('lecturerId')), offeringId: String(values.get('offeringId')) }), 'Lecturer allocated.', form); }}>
        <label className="field-label">Lecturer<select name="lecturerId" required defaultValue=""><option value="" disabled>Choose lecturer</option>{lecturers.map((item) => <option key={item.user_id} value={item.user_id}>{item.name} · {item.identifier}</option>)}</select></label>
        <label className="field-label">Unit offering<select name="offeringId" required defaultValue=""><option value="" disabled>Choose offering</option>{offerings.map((item) => <option key={item.id} value={item.id}>{item.academic_units.code} · {item.academic_units.name} · {item.academic_term_id}</option>)}</select></label>
        <Button type="submit" variant="primary" disabled={busy}>Allocate lecturer</Button>
      </form>}</Card>
      <Card><h3>Current unit offerings</h3>{offerings.length === 0 ? <p className="muted">No unit offerings yet.</p> : offerings.map((item) => <div className="list-row" key={item.id}><div><b>{item.academic_units.code} · {item.academic_units.name}</b><small>{item.institution_academic_terms.academic_year} · {item.institution_academic_terms.semester} · {item.programmes.name}, {item.learning_levels.name}, Year {item.year_of_study}{item.class_name ? ` · ${item.class_name}` : ''}</small></div><span>{item.status}</span></div>)}</Card>
      <Card><h3>Unit enrolment and progression history</h3><p className="muted">Enrolments are retained as academic history. Active records can be completed or withdrawn once.</p><h4>Students</h4>{(data.enrolments as { id: string; student_id: string; unit_offering_id: string; status: string }[]).length === 0 ? <p className="muted">No student unit enrolments.</p> : (data.enrolments as { id: string; student_id: string; unit_offering_id: string; status: string }[]).map((item) => <article className="list-row" key={item.id}><div><strong>{accountsById.get(item.student_id)?.name ?? 'Student record'}</strong><small>{offerings.find((unit) => unit.id === item.unit_offering_id)?.academic_units.name ?? 'Unit'} ? {item.status}</small></div>{item.status==='enrolled'&&<div className="button-row"><Button disabled={busy} onClick={()=>void run(()=>closeStudentUnitEnrolment(item.id,'completed'),'Unit marked completed.')}>Mark completed</Button><Button disabled={busy} onClick={()=>void run(()=>closeStudentUnitEnrolment(item.id,'withdrawn'),'Unit enrolment withdrawn.')}>Withdraw</Button></div>}</article>)}<h4>Lecturers</h4>{(data.allocations as { lecturer_id: string; unit_offering_id: string; status: string }[]).length === 0 ? <p className="muted">No lecturer allocations.</p> : (data.allocations as { lecturer_id: string; unit_offering_id: string; status: string }[]).map((item, index) => <p key={index}>{accountsById.get(item.lecturer_id)?.name ?? 'Lecturer record'} · {offerings.find((unit) => unit.id === item.unit_offering_id)?.academic_units.name ?? 'Unit'} · {item.status}</p>)}</Card>
      <Card><h3>Import a verified historical result</h3><p className="muted">Records are append-only. Corrections create a new linked result. Keep the source reference for audit.</p>
        {students.length === 0 ? <p className="muted">Verified linked student records are required.</p> : <form onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); const optionalNumber = (key: string) => { const value = String(values.get(key) ?? '').trim(); return value ? Number(value) : null; }; void run(() => recordHistoricalAcademicResult({ institutionId, studentId: String(values.get('studentId')), offeringId: String(values.get('offeringId') || '') || null, unitCode: String(values.get('unitCode')), unitName: String(values.get('unitName')), academicYear: String(values.get('academicYear')), semester: String(values.get('semester')), score: optionalNumber('score'), maximumScore: optionalNumber('maximumScore'), grade: String(values.get('grade') ?? ''), credits: optionalNumber('credits'), sourceReference: String(values.get('sourceReference')), supersedesId: String(values.get('supersedesId') || '') || null }), 'Historical result recorded.', form); }}>
          <label className="field-label">Student<select name="studentId" required defaultValue=""><option value="" disabled>Choose verified student</option>{students.map((student) => <option key={student.user_id} value={student.user_id}>{student.name} · {student.identifier}</option>)}</select></label>
          <label className="field-label">Related offering (optional)<select name="offeringId" defaultValue=""><option value="">Standalone historical course</option>{offerings.map((unit) => <option key={unit.id} value={unit.id}>{unit.academic_units.code} · {unit.academic_units.name}</option>)}</select></label>
          <div className="grid two"><label className="field-label">Unit code<input name="unitCode" required maxLength={40}/></label><label className="field-label">Unit name<input name="unitName" required maxLength={180}/></label></div>
          <div className="grid two"><label className="field-label">Academic year<input name="academicYear" required maxLength={24} placeholder="2024/2025"/></label><label className="field-label">Semester<input name="semester" required maxLength={40}/></label></div>
          <div className="grid two"><label className="field-label">Score<input name="score" type="number" min="0" step="0.01"/></label><label className="field-label">Maximum score<input name="maximumScore" type="number" min="0.01" step="0.01"/></label></div>
          <div className="grid two"><label className="field-label">Grade<input name="grade" maxLength={20}/></label><label className="field-label">Credits<input name="credits" type="number" min="0" step="0.01"/></label></div>
          <label className="field-label">Correction of prior result<select name="supersedesId" defaultValue=""><option value="">New result</option>{data.historicalResults.filter((row) => students.some((student) => student.user_id === row.student_id)).map((row) => <option key={row.id} value={row.id}>{accountsById.get(row.student_id)?.name} · {row.unit_code} · {row.academic_year} {row.semester}</option>)}</select></label>
          <label className="field-label">Source record reference<input name="sourceReference" required minLength={2} maxLength={160} placeholder="Archive batch, transcript register or document ID"/></label><Button type="submit" variant="primary" disabled={busy}>Record result</Button>
        </form>}
        <h4>Recorded results</h4>{data.historicalResults.length === 0 ? <p className="muted">No historical results have been recorded.</p> : data.historicalResults.map((row) => <div className="list-row" key={row.id}><div><strong>{accountsById.get(row.student_id)?.name ?? 'Student record'} · {row.unit_code} {row.unit_name}</strong><small>{row.academic_year} · {row.semester} · {row.grade || (row.score === null ? 'No mark' : `${row.score} / ${row.maximum_score}`)} · Source {row.source_reference}{row.supersedes_id ? ' · Correction' : ''}</small></div><time dateTime={row.recorded_at}>{new Date(row.recorded_at).toLocaleDateString()}</time></div>)}</Card>
    </>}
  </div>;
}
