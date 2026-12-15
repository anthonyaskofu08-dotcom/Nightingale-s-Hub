import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card } from '../../components/ui/Primitives';
import {
  getInstitutionStaffAccess,
  lookupAssignableInstitutionStaff,
  manageInstitutionStaffAccess,
  type InstitutionStaffAccess,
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

const profiles: { value: InstitutionStaffAccess['access_profile']; label: string; description: string }[] = [
  {
    value: 'registrar',
    label: 'Academic Registrar',
    description: 'Student registers, official records and student account invitations.',
  },
  {
    value: 'head_of_department',
    label: 'Head of Department',
    description: 'Academic programme oversight, lecturer coordination and assessment oversight.',
  },
  {
    value: 'examinations_officer',
    label: 'Examinations Officer',
    description: 'Examination administration, marking oversight and results workflows.',
  },
  {
    value: 'finance_officer',
    label: 'Finance Officer',
    description: 'Institution finance viewing, recording and reconciliation. Approval and posting remain separately controlled.',
  },
  {
    value: 'student_affairs_officer',
    label: 'Student Affairs Officer',
    description: 'Student directory visibility and institution-wide announcements and updates.',
  },
];

export default function InstitutionStaffAccess({ institutionId, notify }: Props) {
  const [accessRows, setAccessRows] = useState<InstitutionStaffAccess[]>([]);
  const [email, setEmail] = useState('');
  const [account, setAccount] = useState<AssignableStaffAccount | null>(null);
  const [profile, setProfile] = useState<InstitutionStaffAccess['access_profile']>('registrar');
  const [roleTitle, setRoleTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reload = async () => {
    setAccessRows(await getInstitutionStaffAccess(institutionId));
  };

  useEffect(() => {
    let active = true;
    void getInstitutionStaffAccess(institutionId)
      .then((rows) => {
        if (active) setAccessRows(rows);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        const detail = cause as { code?: string };
        setError(detail?.code === 'PGRST202' || detail?.code === 'PGRST205' || detail?.code === '42P01'
          ? 'Staff delegation is ready in the application but is waiting for its database migration.'
          : cause instanceof Error ? cause.message : 'Staff responsibilities could not be loaded.');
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

  const grant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!account) {
      setError('Find and confirm the staff account before assigning a responsibility.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await manageInstitutionStaffAccess({
        action: 'grant',
        institutionId,
        userId: account.user_id,
        accessProfile: profile,
        roleTitle: roleTitle.trim() || undefined,
      });
      await reload();
      setAccount(null);
      setEmail('');
      setRoleTitle('');
      notify('Institution responsibility assigned and recorded.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The responsibility could not be assigned.');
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
          <p className="muted">Assign school responsibilities to verified staff accounts. Each person uses their own login; no administrator password is shared.</p>
        </div>
      </div>

      <form onSubmit={(event) => void grant(event)}>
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

        {error && <div className="identity-error" role="alert">{error}</div>}
        <Button variant="primary" type="submit" disabled={busy || !institutionId || !account}>
          {busy ? 'Saving responsibility…' : 'Assign responsibility'}
        </Button>
      </form>

      <div className="top-gap">
        <h3>Current delegated responsibilities</h3>
        {accessRows.length === 0 ? (
          <p className="muted">No additional school responsibilities have been delegated.</p>
        ) : accessRows.map((row) => (
          <div className="list-row" key={row.id}>
            <div>
              <b>{row.display_name ?? 'School staff member'}</b>
              <small>{row.email} · {row.role_title}</small>
            </div>
            <Button disabled={busy} onClick={() => void revoke(row)}>Remove access</Button>
          </div>
        ))}
      </div>

      <p className="muted small-text">Delegated access is limited to the selected responsibility and institution. The institution administrator keeps full control and can remove access at any time. Every change is recorded.</p>
    </Card>
  );
}
