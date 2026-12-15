import { useEffect, useState } from 'react';
import type { ScreenId } from '../../data/models';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import LecturerTeachingMaterials from './LecturerTeachingMaterials';
import { requireSupabase } from '../../services/supabase/client';
import { listAllocatedStudents, listMyTeachingUnits, type AllocatedStudent, type MyTeachingUnit } from '../../services/supabase/institutionAcademic';

type Authorization = {
  id: string;
  subject_name: string;
  programme_id: string | null;
  status: string;
  institutions: { name: string }[];
};

export default function LecturerAccountScreens({
  screen,
  displayName,
  notify,
}: {
  screen: ScreenId;
  displayName: string;
  notify: (message: string) => void;
}) {
  const [authorizations, setAuthorizations] = useState<Authorization[]>([]);
  const [teachingUnits, setTeachingUnits] = useState<MyTeachingUnit[]>([]);
  const [selectedOffering, setSelectedOffering] = useState('');
  const [roster, setRoster] = useState<AllocatedStudent[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [error, setError] = useState('');
  const [academicStructureUnavailable, setAcademicStructureUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      requireSupabase().from('tutor_authorizations').select('id,subject_name,programme_id,status,institutions(name)').eq('status', 'active').order('subject_name'),
      listMyTeachingUnits(),
    ]).then(([authorizationResult, unitResult]) => {
      if (!active) return;
      if (authorizationResult.status === 'fulfilled') {
        if (authorizationResult.value.error) setError(authorizationResult.value.error.message);
        else setAuthorizations(authorizationResult.value.data ?? []);
      } else {
        setError(authorizationResult.reason instanceof Error ? authorizationResult.reason.message : 'Subject authorisations could not be loaded.');
      }

      if (unitResult.status === 'fulfilled') {
        setTeachingUnits(unitResult.value);
        setSelectedOffering((current) => current || unitResult.value[0]?.unit_offering_id || '');
      } else {
        const failure = unitResult.reason as { code?: string; message?: string };
        if (failure?.code === 'PGRST205' || failure?.code === '42P01') {
          setAcademicStructureUnavailable(true);
        } else {
          setError(failure?.message ?? 'Teaching allocations could not be loaded.');
        }
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (screen !== 'students-activity' || !selectedOffering) { setRoster([]); return; }
    let active = true;
    setRosterLoading(true);
    void listAllocatedStudents(selectedOffering).then((rows) => { if (active) setRoster(rows); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Class roster could not be loaded.'); })
      .finally(() => { if (active) setRosterLoading(false); });
    return () => { active = false; };
  }, [screen, selectedOffering]);

  if (screen === 'resources' || screen === 'upload') return <LecturerTeachingMaterials />;

  const title = screen === 'overview'
    ? 'Teaching dashboard'
    : screen === 'subjects'
      ? 'My authorised subjects'
      : screen === 'profile'
        ? 'My profile'
        : screen === 'students-activity'
          ? 'Student activity'
          : screen === 'resources'
            ? 'Learning resources'
            : 'Teaching materials';

  return (
    <>
      <Eyebrow>LECTURER AND TUTOR</Eyebrow>
      <h1>{title}</h1>
      {error && <div className="identity-error" role="alert">{error}</div>}

      {screen === 'overview' && (
        <>
          <Card>
            <Eyebrow>TEACHING ACCOUNT</Eyebrow>
            <h2>Welcome, {displayName}</h2>
            <p className="muted">Your access follows your active institution and subject assignments.</p>
          </Card>
          <Card>
            <h2>Authorised subjects</h2>
            <p className="lecturer-count">{authorizations.length}</p>
            <p className="muted">Active subject assignments</p>
          </Card>
        </>
      )}

      {screen === 'subjects' && (
        <>
        <Card>
          <h2>Active subject permissions</h2>
          {authorizations.length === 0 ? (
            <p className="muted">No active subject assignments are recorded.</p>
          ) : authorizations.map((item) => (
            <div className="list-row" key={item.id}>
              <div>
                <b>{item.subject_name}</b>
                <small>{item.institutions[0]?.name ?? 'Assigned institution'}</small>
              </div>
              <span className="status-chip">Authorised</span>
            </div>
          ))}
        </Card>
        <Card><h2>Allocated unit offerings</h2>{academicStructureUnavailable ? <p className="muted">Unit-level class allocations will appear here when your institution's academic structure is connected.</p> : teachingUnits.length === 0 ? <p className="muted">No unit offerings are allocated to your account.</p> : teachingUnits.map((allocation) => { const unit = allocation.institution_unit_offerings; return <div className="list-row" key={allocation.id}><div><b>{unit.academic_units.code} · {unit.academic_units.name}</b><small>{unit.institution_academic_terms.academic_year} · {unit.institution_academic_terms.semester} · {unit.programmes.name}, Year {unit.year_of_study}{unit.class_name ? ` · ${unit.class_name}` : ''}</small></div><span className="status-chip">Assigned</span></div>; })}</Card>
        </>
      )}

      {screen === 'profile' && (
        <Card>
          <h2>{displayName}</h2>
          <p className="muted">Your institution manages staff details and subject access.</p>
        </Card>
      )}

      {screen === 'students-activity' && (
        <Card>
          <h2>Allocated class roster</h2>
          {teachingUnits.length === 0 ? <p className="muted">No active unit offerings are allocated to your account.</p> : <label className="field-label">Unit offering<select value={selectedOffering} onChange={(event) => setSelectedOffering(event.target.value)}>{teachingUnits.map((allocation) => { const unit = allocation.institution_unit_offerings; return <option key={allocation.id} value={allocation.unit_offering_id}>{unit.academic_units.code} · {unit.academic_units.name} · {unit.institution_academic_terms.semester} · Year {unit.year_of_study}</option>; })}</select></label>}
          {rosterLoading ? <p role="status">Loading authorised student roster…</p> : roster.length === 0 ? <p className="muted">No enrolled students are currently assigned to this class.</p> : roster.map((student) => <div className="list-row" key={student.student_user_id}><div><b>{student.display_name}</b><small>Admission number: {student.admission_number}</small></div><span className="status-chip">{student.enrolment_status}</span></div>)}
        </Card>
      )}

      {screen === 'resources' && (
        <Card>
          <h2>Learning resource management</h2>
          <p className="muted">Resource creation and student access are not connected.</p>
          <Button onClick={() => notify('Resource management is not connected.')}>View status</Button>
        </Card>
      )}

      {screen === 'upload' && (
        <Card>
          <h2>Teaching materials</h2>
          <p className="muted">Uploads are not connected. No files are sent to storage.</p>
        </Card>
      )}
    </>
  );
}
