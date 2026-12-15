import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card } from '../../components/ui/Primitives';
import {
  getInstitutionProgrammeData,
  getInstitutionStaffAccess,
  manageInstitutionStaffAccess,
  type InstitutionStaffAccess,
} from '../../services/identity/auth';

type StaffRecord = {
  id: string;
  account_type: string;
  identifier: string;
  current_data: Record<string, unknown>;
  verification_status: string;
  account_user_id: string | null;
};

type Props = {
  institutionId: string;
  staff: StaffRecord[];
  notify: (message: string) => void;
};

const profiles: { value: InstitutionStaffAccess['access_profile']; label: string; description: string }[] = [
  {
    value: 'registrar',
    label: 'Academic Registrar',
    description: 'Student registers, official records and student/tutor account invitations.',
  },
  {
    value: 'head_of_department',
    label: 'Head of Department',
    description: 'Academic programme oversight, staff coordination and assessment oversight.',
  },
  {
    value: 'examinations_officer',
    label: 'Examinations Officer',
    description: 'Examination and assessment administration, with access to relevant records.',
  },
];

export default function InstitutionStaffAccess({ institutionId, staff, notify }: Props) {
  const [accessRows, setAccessRows] = useState<InstitutionStaffAccess[]>([]);
  const [programmes, setProgrammes] = useState<{ id: string; name: string }[]>([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [profile, setProfile] = useState<InstitutionStaffAccess['access_profile']>('registrar');
  const [roleTitle, setRoleTitle] = useState('');
  const [programmeId, setProgrammeId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const eligibleStaff = useMemo(
    () => staff.filter((item) => item.account_type === 'tutor' && item.verification_status === 'verified' && Boolean(item.account_user_id)),
    [staff],
  );
  const staffByUser = useMemo(
    () => new Map(eligibleStaff.map((item) => [item.account_user_id as string, item])),
    [eligibleStaff],
  );
  const programmeNames = useMemo(() => new Map(programmes.map((item) => [item.id, item.name])), [programmes]);

  const reload = async () => {
    const rows = await getInstitutionStaffAccess(institutionId);
    setAccessRows(rows);
    const academic = await getInstitutionProgrammeData(institutionId);
    setProgrammes(academic.offerings
      .filter((item) => item.status === 'active')
      .map((item) => ({ id: item.programme_id, name: item.programmes[0]?.name ?? 'Programme' })));
  };

  useEffect(() => {
    let active = true;
    void Promise.all([getInstitutionStaffAccess(institutionId), getInstitutionProgrammeData(institutionId)])
      .then(([rows, academic]) => {
        if (!active) return;
        setAccessRows(rows);
        setProgrammes(academic.offerings
          .filter((item) => item.status === 'active')
          .map((item) => ({ id: item.programme_id, name: item.programmes[0]?.name ?? 'Programme' })));
      })
      .catch((cause: unknown) => {
        if (active) {
          const detail = cause as { code?: string };
          setError(detail?.code === 'PGRST205' || detail?.code === '42P01'
            ? 'Staff delegation is ready in the application but is waiting for its database migration.'
            : cause instanceof Error ? cause.message : 'Staff responsibilities could not be loaded.');
        }
      });
    return () => { active = false; };
  }, [institutionId]);

  const grant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedUser) {
      setError('Choose a verified staff member first.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await manageInstitutionStaffAccess({
        action: 'grant',
        institutionId,
        userId: selectedUser,
        accessProfile: profile,
        roleTitle: roleTitle.trim() || undefined,
        programmeId: programmeId || null,
      });
      await reload();
      setRoleTitle('');
      setProgrammeId('');
      notify('Institution responsibility assigned and recorded.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The responsibility could not be assigned.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (row: InstitutionStaffAccess) => {
    const person = staffByUser.get(row.user_id);
    const name = String(person?.current_data.full_name ?? 'this staff member');
    if (!window.confirm(`Remove ${row.role_title} access from ${name}?`)) return;
    setBusy(true);
    setError('');
    try {
      await manageInstitutionStaffAccess({
        action: 'revoke',
        institutionId,
        userId: row.user_id,
        accessProfile: row.access_profile,
      });
      await reload();
      notify('Delegated responsibility removed.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The delegated access could not be removed.');
    } finally {
      setBusy(false);
    }
  };

  const selectedProfile = profiles.find((item) => item.value === profile);

  return (
    <Card>
      <div className="section-heading">
        <div>
          <h2>Staff responsibilities and access</h2>
          <p className="muted">Give trusted staff a defined school responsibility without sharing the institution administrator account.</p>
        </div>
      </div>

      <form onSubmit={(event) => void grant(event)}>
        <label className="field-label">
          Staff member
          <select value={selectedUser} onChange={(event) => setSelectedUser(event.target.value)} required>
            <option value="">Choose a verified lecturer or tutor</option>
            {eligibleStaff.map((item) => (
              <option key={item.account_user_id} value={item.account_user_id as string}>
                {String(item.current_data.full_name ?? 'Name not recorded')} · {item.identifier}
              </option>
            ))}
          </select>
        </label>

        <label className="field-label">
          School responsibility
          <select value={profile} onChange={(event) => setProfile(event.target.value as InstitutionStaffAccess['access_profile'])}>
            {profiles.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        {selectedProfile && <p className="muted small-text">{selectedProfile.description}</p>}

        <label className="field-label">
          Display title (optional)
          <input value={roleTitle} onChange={(event) => setRoleTitle(event.target.value)} maxLength={80} placeholder={selectedProfile?.label ?? 'Staff responsibility'}/>
        </label>

        <label className="field-label">
          Programme scope (optional)
          <select value={programmeId} onChange={(event) => setProgrammeId(event.target.value)}>
            <option value="">All programmes within the granted responsibility</option>
            {programmes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>

        {eligibleStaff.length === 0 && (
          <p className="muted">There are no verified, linked lecturer or tutor accounts available to receive delegated responsibilities. Add and verify the staff record, then complete their account setup first.</p>
        )}

        {error && <div className="identity-error" role="alert">{error}</div>}
        <Button type="submit" variant="primary" disabled={busy || !institutionId || !selectedUser || eligibleStaff.length === 0}>
          {busy ? 'Saving responsibility…' : 'Assign responsibility'}
        </Button>
      </form>

      <div className="top-gap">
        <h3>Current delegated responsibilities</h3>
        {accessRows.length === 0 ? (
          <p className="muted">No additional school responsibilities have been delegated.</p>
        ) : accessRows.map((row) => {
          const person = staffByUser.get(row.user_id);
          return (
            <div className="list-row" key={row.id}>
              <div>
                <b>{String(person?.current_data.full_name ?? 'Linked staff account')}</b>
                <small>{row.role_title}{programmeNames.has(row.programme_id ?? '') ? ` · ${programmeNames.get(row.programme_id as string)}` : ''}</small>
              </div>
              <Button disabled={busy} onClick={() => void revoke(row)}>Remove access</Button>
            </div>
          );
        })}
      </div>

      <p className="muted small-text">Delegated access is limited to the selected responsibility and institution. The institution administrator keeps full control and can remove access at any time. Every change is recorded.</p>
    </Card>
  );
}
