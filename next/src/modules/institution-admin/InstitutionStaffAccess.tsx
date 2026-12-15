import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card } from '../../components/ui/Primitives';
import {
  allocateInstitutionStaffNumber,
  getAvailableInstitutionStaffProfiles,
  getInstitutionStaffAccess,
  getInstitutionStaffDirectory,
  lookupAssignableInstitutionStaff,
  manageInstitutionStaffAccess,
  type AvailableStaffAccessProfile,
  type InstitutionStaffAccess,
  type InstitutionStaffDirectoryEntry,
} from '../../services/identity/auth';

type AssignableStaffAccount = {
  user_id: string;
  email: string;
  display_name: string;
  account_role: string;
};

type Props = {
  institutionId: string;
  notify: (message: string) => void;
};

export default function InstitutionStaffAccess({ institutionId, notify }: Props) {
  const [accessRows, setAccessRows] = useState<InstitutionStaffAccess[]>([]);
  const [directoryRows, setDirectoryRows] = useState<InstitutionStaffDirectoryEntry[]>([]);
  const [availableProfiles, setAvailableProfiles] = useState<AvailableStaffAccessProfile[]>([]);
  const [email, setEmail] = useState('');
  const [account, setAccount] = useState<AssignableStaffAccount | null>(null);
  const [profile, setProfile] = useState<InstitutionStaffAccess['access_profile']>('registrar');
  const [roleTitle, setRoleTitle] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reload = async () => {
    const [roles, directory] = await Promise.all([
      getInstitutionStaffAccess(institutionId),
      getInstitutionStaffDirectory(institutionId),
    ]);
    setAccessRows(roles);
    setDirectoryRows(directory);
  };

  useEffect(() => {
    let active = true;
    void Promise.all([
      getInstitutionStaffAccess(institutionId),
      getInstitutionStaffDirectory(institutionId),
      getAvailableInstitutionStaffProfiles(institutionId),
    ])
      .then(([roles, directory, options]) => {
        if (!active) return;
        setAccessRows(roles);
        setDirectoryRows(directory);
        setAvailableProfiles(options);
        if (!options.some((item) => item.access_profile === profile) && options[0]) {
          setProfile(options[0].access_profile);
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        const detail = cause as { code?: string };
        setError(detail?.code === 'PGRST202' || detail?.code === 'PGRST205' || detail?.code === '42P01'
          ? 'The school staff directory and delegation tools are waiting for their database migration.'
          : cause instanceof Error ? cause.message : 'The school staff directory could not be loaded.');
      });
    return () => { active = false; };
  }, [institutionId]);

  const searchAccount = async () => {
    setBusy(true);
    setError('');
    setAccount(null);
    try {
      const result = await lookupAssignableInstitutionStaff(institutionId, email);
      if (!result) {
        setError('No verified staff account was found for that email. Ask the person to create and verify an Independent School Staff or Independent Lecturer account, or complete their institution-issued Tutor ID setup.');
      } else {
        setAccount(result);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The staff account could not be checked.');
    } finally {
      setBusy(false);
    }
  };

  const allocateNumber = async () => {
    if (!account) {
      setError('Find and confirm a staff account before allocating a staff number.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const number = await allocateInstitutionStaffNumber({
        institutionId,
        userId: account.user_id,
        department,
        jobTitle,
      });
      notify(`Staff number ${number} allocated.`);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'A staff number could not be allocated.');
    } finally {
      setBusy(false);
    }
  };

  const grant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!account) {
      setError('Find and confirm the staff account before assigning a responsibility.');
      return;
    }
    setBusy(true);
    setError('');
    let allocatedNumber = '';
    try {
      allocatedNumber = await allocateInstitutionStaffNumber({
        institutionId,
        userId: account.user_id,
        department,
        jobTitle,
      });
      await manageInstitutionStaffAccess({
        action: 'grant',
        institutionId,
        userId: account.user_id,
        accessProfile: profile,
        roleTitle: roleTitle.trim() || undefined,
      });
      setAccount(null);
      setEmail('');
      setRoleTitle('');
      setJobTitle('');
      setDepartment('');
      notify(`${profile.replaceAll('_', ' ')} assigned to staff member ${allocatedNumber}.`);
      try { await reload(); } catch { setError('The responsibility was assigned, but the directory could not be refreshed. Reload this page to see the update.'); }
    } catch (cause) {
      try { await reload(); } catch { /* keep the original action error */ }
      const detail = cause instanceof Error ? cause.message : 'The responsibility could not be assigned.';
      setError(allocatedNumber
        ? `Staff number ${allocatedNumber} is allocated, but the responsibility was not assigned: ${detail}`
        : detail);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (row: InstitutionStaffAccess) => {
    if (!window.confirm(`Remove ${row.role_title} access from ${row.display_name ?? row.email ?? 'this staff member'}?`)) return;
    setBusy(true);
    setError('');
    try {
      await manageInstitutionStaffAccess({
        action: 'revoke',
        institutionId,
        userId: row.user_id,
        accessProfile: row.access_profile,
      });
      notify('Delegated responsibility removed.');
      try { await reload(); } catch { setError('Access was removed, but the directory could not be refreshed. Reload this page to confirm.'); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The delegated access could not be removed.');
    } finally {
      setBusy(false);
    }
  };

  const selectedProfile = availableProfiles.find((item) => item.access_profile === profile);
  const accessByUser = accessRows.reduce<Record<string, InstitutionStaffAccess[]>>((groups, row) => {
    (groups[row.user_id] ??= []).push(row);
    return groups;
  }, {});

  return (
    <Card>
      <div className="section-heading">
        <div>
          <h2>School staff directory and responsibilities</h2>
          <p className="muted">Keep one staff record per person. Allocate their school number, then give them only the responsibilities they need. Everyone uses their own password.</p>
        </div>
      </div>

      <form onSubmit={(event) => event.preventDefault()}>
        <label className="field-label">
          Staff account email
          <input type="email" value={email} onChange={(event) => { setEmail(event.target.value); setAccount(null); }} placeholder="staff@college.ac.ke" autoComplete="off" required/>
        </label>
        <Button type="button" disabled={busy || !email.trim()} onClick={() => void searchAccount()}>
          {busy ? 'Checking account…' : 'Find staff account'}
        </Button>

        {account && (
          <div className="callout">
            <b>{account.display_name}</b>
            <p>{account.email} · {account.account_role.replaceAll('_', ' ')}</p>
            <small>Verified Nightingale account found.</small>
          </div>
        )}

        <div className="grid two">
          <label className="field-label">
            Department (optional)
            <input value={department} onChange={(event) => setDepartment(event.target.value)} maxLength={120} placeholder="e.g. Nursing Department"/>
          </label>
          <label className="field-label">
            Job title (optional)
            <input value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} maxLength={80} placeholder="e.g. Clinical Instructor"/>
          </label>
        </div>
        <div className="button-row">
          <Button type="button" disabled={busy || !account} onClick={() => void allocateNumber()}>
            {busy ? 'Saving…' : 'Allocate staff number'}
          </Button>
        </div>
      </form>

      {availableProfiles.length > 0 && (
        <form onSubmit={(event) => void grant(event)}>
          <label className="field-label">
            School responsibility
            <select value={profile} onChange={(event) => setProfile(event.target.value as InstitutionStaffAccess['access_profile'])}>
              {availableProfiles.map((item) => <option key={item.access_profile} value={item.access_profile}>{item.label}</option>)}
            </select>
          </label>
          {selectedProfile && <p className="muted small-text">{selectedProfile.description}</p>}
          <label className="field-label">
            Responsibility title (optional)
            <input value={roleTitle} onChange={(event) => setRoleTitle(event.target.value)} maxLength={80} placeholder={selectedProfile?.label ?? 'Delegated responsibility'}/>
          </label>
          {error && <div className="identity-error" role="alert">{error}</div>}
          <Button variant="primary" type="submit" disabled={busy || !institutionId || !account}>
            {busy ? 'Saving responsibility…' : 'Assign responsibility'}
          </Button>
        </form>
      )}

      {error && availableProfiles.length === 0 && <div className="identity-error" role="alert">{error}</div>}

      <div className="top-gap">
        <h3>Staff directory</h3>
        {directoryRows.length === 0 ? (
          <p className="muted">No staff members have been added yet. Find a verified staff account above to allocate its school number.</p>
        ) : directoryRows.map((staff) => {
          const responsibilities = accessByUser[staff.user_id] ?? [];
          return (
            <div className="list-row" key={staff.user_id}>
              <div>
                <b>{staff.display_name}</b>
                <small>{staff.staff_number} · {staff.email}</small>
                <small>{[staff.department,staff.job_title,staff.status].filter(Boolean).join(' · ')}</small>
                <small>{staff.responsibilities.length ? staff.responsibilities.join(' · ') : 'No delegated responsibility assigned yet'}</small>
                {responsibilities.map((row) => (
                  <div className="button-row" key={row.id}>
                    <small>{row.role_title}</small>
                    <Button disabled={busy} onClick={() => void revoke(row)}>Remove responsibility</Button>
                  </div>
                ))}
              </div>
              <Button disabled={busy} onClick={() => {
                setEmail(staff.email);
                setDepartment(staff.department);
                setJobTitle(staff.job_title);
                setAccount({user_id:staff.user_id,email:staff.email,display_name:staff.display_name,account_role:'institution_staff'});
              }}>Assign responsibility</Button>
            </div>
          );
        })}
      </div>

      <p className="muted small-text">Staff sign in with the school code, their individual staff number and their own password. A staff number does not grant access by itself; an active school role is required.</p>
      <p className="muted small-text">Responsibilities are limited to the selected school and can be removed at any time. Every change is recorded.</p>
    </Card>
  );
}
