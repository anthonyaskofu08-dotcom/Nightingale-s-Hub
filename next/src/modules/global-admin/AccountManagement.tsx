import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type AccountRole = {
  id: string;
  role: string;
  institution_id: string | null;
  status: string;
};

type Account = {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
  last_sign_in_at: string | null;
  banned_until: string | null;
  roles: AccountRole[];
};

const roleOptions = [
  ['independent_student', 'Independent student'],
  ['tutor', 'Tutor'],
  ['lecturer', 'Lecturer'],
  ['institution_admin', 'Institution administrator'],
  ['institution_finance', 'Institution finance'],
];

const institutionRoles = new Set([
  'tutor',
  'lecturer',
  'institution_admin',
  'institution_finance',
]);

export default function AccountManagement() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showSchoolCreate, setShowSchoolCreate] = useState(false);
  const [schoolName, setSchoolName] = useState('');
  const [schoolType, setSchoolType] = useState('Medical College');
  const [schoolLocation, setSchoolLocation] = useState('');
  const [schoolContact, setSchoolContact] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('independent_student');
  const [institutionId, setInstitutionId] = useState('');

  const invoke = async (body: Record<string, unknown>) => {
    const { data, error: invokeError } = await requireSupabase()
      .functions.invoke('manage-global-accounts', { body });

    if (invokeError) throw invokeError;
    if (data?.error) throw new Error(data.error);
    return data;
  };

  const reload = async () => {
    setLoading(true);
    setError('');

    try {
      const data = await invoke({ action: 'list' });
      setAccounts(Array.isArray(data?.accounts) ? data.accounts : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Accounts could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return accounts;

    return accounts.filter((account) =>
      [
        account.display_name,
        account.email,
        account.id,
        ...account.roles.map((item) => item.role),
      ].join(' ').toLowerCase().includes(term),
    );
  }, [accounts, search]);

  const createSchoolAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy('school');
    setError('');
    setNotice('');
    try {
      const { data, error: invokeError } = await requireSupabase().functions.invoke('manage-global-institutions', {
        body: { action: 'create_with_admin', name: schoolName, institutionType: schoolType, location: schoolLocation, officialContact: schoolContact, adminName, adminEmail },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setSchoolName(''); setSchoolType('Medical College'); setSchoolLocation('');
      setSchoolContact(''); setAdminName(''); setAdminEmail('');
      setShowSchoolCreate(false);
      setNotice(`School created and administrator invitation sent to ${adminEmail}.`);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'School account could not be created.');
    } finally { setBusy(''); }
  };

  const createAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy('create');
    setError('');
    setNotice('');

    try {
      await invoke({
        action: 'create',
        displayName,
        email,
        password,
        role,
        institutionId: institutionRoles.has(role) ? institutionId : null,
      });

      setDisplayName('');
      setEmail('');
      setPassword('');
      setInstitutionId('');
      setRole('independent_student');
      setShowCreate(false);
      setNotice('Account created successfully.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Account could not be created.');
    } finally {
      setBusy('');
    }
  };

  const manageAccount = async (
    account: Account,
    action: 'suspend' | 'activate' | 'remove',
  ) => {
    if (action === 'remove' &&
      !window.confirm(`Permanently remove ${account.email}? This cannot be undone.`)) {
      return;
    }

    if (action === 'suspend' &&
      !window.confirm(`Suspend access for ${account.email}?`)) {
      return;
    }

    setBusy(account.id);
    setError('');
    setNotice('');

    try {
      const result = await invoke({ action, userId: account.id });
      setNotice(
        action === 'remove'
          ? result?.auditReconciliationRequired
            ? 'Account removed. Its audit record remains pending and requires reconciliation.'
            : 'Account permanently removed.'
          : action === 'suspend'
            ? 'Account suspended.'
            : 'Account reactivated.',
      );
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The account action failed.');
    } finally {
      setBusy('');
    }
  };

  const accountSuspended = (account: Account) =>
    Boolean(
      account.banned_until &&
      Number.isFinite(new Date(account.banned_until).getTime()) &&
      new Date(account.banned_until).getTime() > Date.now()
    );

  const accountStatus = (account: Account) => {
    if (accountSuspended(account)) return 'Suspended';

    const statuses = account.roles.map((item) => item.status);

    if (statuses.some((status) => status === 'active')) {
      return statuses.some((status) => status === 'suspended')
        ? 'Partially restricted'
        : 'Active';
    }

    if (statuses.some((status) => status === 'suspended')) return 'Role suspended';
    if (statuses.some((status) => status === 'pending')) return 'Pending';
    if (statuses.length && statuses.every((status) => status === 'revoked')) return 'Revoked';

    return statuses.length ? 'No active access' : 'No account type';
  };

  return (
    <div className="module-workspace">
      <Eyebrow>GLOBAL ADMINISTRATION</Eyebrow>
      <div className="section-heading">
        <h1>Account Management</h1>
        <Button variant="secondary" onClick={() => setShowSchoolCreate((value) => !value)}>
          {showSchoolCreate ? 'Close school form' : 'Create school account'}
        </Button>
        <Button onClick={() => setShowCreate((value) => !value)}>
          {showCreate ? 'Close' : 'Add account'}
        </Button>
      </div>

      {error && <p className="identity-error" role="alert">{error}</p>}
      {notice && <p className="identity-success" role="status">{notice}</p>}

      {showSchoolCreate && (
        <Card>
          <h2>Create school and assign administrator</h2>
          <form onSubmit={createSchoolAccount} className="form-stack">
            <label>School name<input value={schoolName} onChange={(event) => setSchoolName(event.target.value)} required maxLength={180} placeholder="Kings Medical College" /></label>
            <label>Institution type<select value={schoolType} onChange={(event) => setSchoolType(event.target.value)}><option>Medical College</option><option>University</option><option>Nursing School</option><option>Training Institution</option><option>Other</option></select></label>
            <label>Location<input value={schoolLocation} onChange={(event) => setSchoolLocation(event.target.value)} required maxLength={180} /></label>
            <label>Official contact<input value={schoolContact} onChange={(event) => setSchoolContact(event.target.value)} required maxLength={254} placeholder="Official school email or phone" /></label>
            <h3>School administrator</h3>
            <label>Administrator full name<input value={adminName} onChange={(event) => setAdminName(event.target.value)} required maxLength={150} /></label>
            <label>Administrator email<input type="email" value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} required maxLength={254} /></label>
            <p className="muted">The administrator receives a secure email invitation to set their password. Their account is linked directly to this school.</p>
            <div className="button-row"><Button type="submit" disabled={busy === 'school'}>{busy === 'school' ? 'Creating school…' : 'Create school and send invitation'}</Button><Button type="button" variant="quiet" onClick={() => setShowSchoolCreate(false)}>Cancel</Button></div>
          </form>
        </Card>
      )}

      {showCreate && (
        <Card>
          <h2>Create account</h2>
          <form onSubmit={createAccount} className="form-stack">
            <label>
              Full name
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                required
                maxLength={150}
                autoComplete="name"
              />
            </label>

            <label>
              Email address
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                autoComplete="email"
              />
            </label>

            <label>
              Initial password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={10}
                autoComplete="new-password"
              />
            </label>

            <label>
              Account type
              <select value={role} onChange={(event) => setRole(event.target.value)}>
                {roleOptions.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>

            {institutionRoles.has(role) && (
              <label>
                Institution ID
                <input
                  value={institutionId}
                  onChange={(event) => setInstitutionId(event.target.value)}
                  required
                  placeholder="Enter the institution UUID"
                />
              </label>
            )}

            <div className="button-row">
              <Button type="submit" disabled={busy === 'create'}>
                {busy === 'create' ? 'Creating…' : 'Create account'}
              </Button>
              <Button type="button" variant="quiet" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div className="section-heading">
          <h2>Registered accounts</h2>
          <span>{filtered.length} accounts</span>
        </div>

        <label>
          Search accounts
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, email, account ID or account type"
          />
        </label>

        {loading ? (
          <p role="status">Loading accounts…</p>
        ) : filtered.length === 0 ? (
          <p>No matching accounts found.</p>
        ) : (
          <div className="table-wrap" role="region" aria-label="Registered account table" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Account type</th>
                  <th>Status</th>
                  <th>Last sign-in</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((account) => {
                  const suspended = accountSuspended(account);
                  const roles = account.roles.map((item) =>
                    `${item.role.replaceAll('_', ' ')} (${item.status})`
                  );

                  return (
                    <tr key={account.id}>
                      <td>
                        <strong>{account.display_name || 'Name unavailable'}</strong>
                        <div>{account.email}</div>
                        <small>{account.id}</small>
                      </td>
                      <td>{roles.length ? roles.join(', ') : 'No assigned account type'}</td>
                      <td>{accountStatus(account)}</td>
                      <td>
                        {account.last_sign_in_at
                          ? new Date(account.last_sign_in_at).toLocaleString()
                          : 'Never'}
                      </td>
                      <td>
                        <div className="button-row">
                          <Button
                            disabled={busy === account.id}
                            onClick={() => void manageAccount(
                              account,
                              suspended ? 'activate' : 'suspend',
                            )}
                          >
                            {suspended ? 'Reactivate' : 'Suspend'}
                          </Button>
                          <Button
                            variant="quiet"
                            disabled={busy === account.id}
                            onClick={() => void manageAccount(account, 'remove')}
                          >
                            Remove
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
