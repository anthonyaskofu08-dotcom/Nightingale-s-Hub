import { useEffect, useState } from 'react';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card } from '../../components/ui/Primitives';
import {
  getAvailableInstitutionStaffProfiles,
  getInstitutionStaffAccess,
  lookupAssignableInstitutionStaff,
  manageInstitutionStaffAccess,
  type AvailableStaffAccessProfile,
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

export default function InstitutionStaffAccess({ institutionId, notify }: Props) {
  const [accessRows, setAccessRows] = useState<InstitutionStaffAccess[]>([]);
  const [availableProfiles, setAvailableProfiles] = useState<AvailableStaffAccessProfile[]>([]);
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
    void Promise.all([
      getInstitutionStaffAccess(institutionId),
      getAvailableInstitutionStaffProfiles(institutionId),
    ])
      .then(([rows, options]) => {
        if (!active) return;
        setAccessRows(rows);
        setAvailableProfiles(options);
        if (!options.some((item) => item.access_profile === profile) && options[0]) {
          setProfile(options[0].access_profile);
        }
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
      setAccount(null);
      setEmail('');
      setRoleTitle('');
      notify('Institution responsibility assigned and recorded.');
      try { await reload(); } catch { setError('The responsibility was assigned, but the current list could not be refreshed. Reload this page to see it.'); }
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
      notify('Delegated responsibility removed.');
      try { await reload(); } catch { setError('Access was removed, but the current list could not be refreshed. Reload this page to confirm.'); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The delegated access could not be removed.');
    } finally {
      setBusy(false);
    }
  };

  const selectedProfile = availableProfiles.find((item) => item.access_profile === profile);
  const staffGroups = Object.values(accessRows.reduce<Record<string, {
    user_id: string;
    staff_number: string | null;
    email: string | null;
    display_name: string | null;
    responsibilities: InstitutionStaffAccess[];
  }>>((groups, row) => {
    const group = groups[row.user_id] ?? {
      user_id: row.user_id,
      staff_number: row.staff_number ?? null,
      email: row.email ?? null,
      display_name: row.display_name ?? null,
      responsibilities: [],
    };
    group.responsibilities.push(row);
    groups[row.user_id] = group;
    return groups;
  }, {}));


  return (
    <Card>
      <div className="section-heading">
        <div>
          <h2>Staff responsibilities and access</h2>
          <p className="muted">Assign school responsibilities to verified staff accounts. Each person uses their own login; no administrator password is shared.</p>
        </div>
      </div>

      {availableProfiles.length > 0 ? (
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
              {availableProfiles.map((item) => <option key={item.access_profile} value={item.access_profile}>{item.label}</option>)}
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
      ) : (
        <p className="muted">No additional staff responsibilities are enabled yet. The available roles appear here as their required school modules are connected.</p>
      )}

      {error && availableProfiles.length === 0 && <div className="identity-error" role="alert">{error}</div>}

      <div className="top-gap">
        <h3>Current delegated responsibilities</h3>
        {accessRows.length === 0 ? (
          <p className="muted">No additional school responsibilities have been delegated.</p>
        ) : staffGroups.map((staff) => (
          <div className="list-row" key={staff.user_id}>
            <div>
              <b>{staff.display_name ?? 'School staff member'}</b>
              <small>{staff.staff_number ? `Staff no. ${staff.staff_number} · ` : ''}{staff.email}</small>
              {staff.responsibilities.map((row) => (
                <div className="button-row" key={row.id}>
                  <small>{row.role_title}</small>
                  <Button disabled={busy} onClick={() => void revoke(row)}>Remove responsibility</Button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <p className="muted small-text">A unique staff number is allocated automatically the first time a responsibility is assigned. Staff use the school code, this staff number and their own password to sign in.</p>
      <p className="muted small-text">Delegated access is limited to the selected responsibility and institution. The institution administrator keeps full control and can remove access at any time. Every change is recorded.</p>
    </Card>
  );
}
