import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type RoleAssignment = {
  id: string;
  role: string;
  institution_id: string | null;
  status: string;
  created_at?: string;
};

type RegisteredAccount = {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
  last_sign_in_at: string | null;
  banned_until: string | null;
  roles: RoleAssignment[];
};

type InstitutionLabel = { id: string; name: string };

export default function RegisteredUsers() {
  const [accounts, setAccounts] = useState<RegisteredAccount[]>([]);
  const [institutions, setInstitutions] = useState<InstitutionLabel[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [{ data, error: invokeError }, institutionResult] = await Promise.all([
        client.functions.invoke('manage-global-accounts', { body: { action: 'list' } }),
        client.from('institutions').select('id,name').order('name').limit(1000),
      ]);
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      if (institutionResult.error) throw institutionResult.error;
      setAccounts(Array.isArray(data?.accounts) ? data.accounts as RegisteredAccount[] : []);
      setInstitutions((institutionResult.data ?? []) as InstitutionLabel[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Registered users could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const institutionNames = useMemo(() => new Map(institutions.map((item) => [item.id, item.name])), [institutions]);
  const accountStatus = (account: RegisteredAccount) => {
    if (account.banned_until && new Date(account.banned_until).getTime() > Date.now()) return 'Suspended';
    const statuses = account.roles.map((item) => item.status);
    if (statuses.includes('active')) return statuses.includes('suspended') ? 'Partially restricted' : 'Active';
    if (statuses.includes('suspended')) return 'Role suspended';
    if (statuses.includes('pending')) return 'Pending';
    if (statuses.length && statuses.every((value) => value === 'revoked')) return 'Revoked';
    return statuses.length ? 'No active access' : 'No assigned role';
  };

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return accounts.filter((account) => {
      const roles = account.roles.map((item) => item.role);
      const names = account.roles.map((item) => item.institution_id ? institutionNames.get(item.institution_id) ?? 'Institution unavailable' : 'Platform');
      const matchesSearch = !term || [account.display_name, account.email, account.id, ...roles, ...names].join(' ').toLowerCase().includes(term);
      const matchesRole = roleFilter === 'all' || roles.includes(roleFilter);
      const matchesStatus = statusFilter === 'all' || accountStatus(account) === statusFilter;
      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [accounts, institutionNames, roleFilter, search, statusFilter]);

  const activeCount = accounts.filter((account) => accountStatus(account) === 'Active').length;
  const suspendedCount = accounts.filter((account) => accountStatus(account).toLowerCase().includes('suspend')).length;

  return (
    <div className="module-workspace">
      <Eyebrow>GLOBAL ADMINISTRATION</Eyebrow>
      <div className="section-heading">
        <h1>Registered Users</h1>
        <Button variant="secondary" onClick={() => void reload()} disabled={loading}>Refresh directory</Button>
      </div>
      <div className="stats">
        <div className="stat"><small>Registered accounts</small><strong>{accounts.length}</strong></div>
        <div className="stat"><small>Active accounts</small><strong>{activeCount}</strong></div>
        <div className="stat"><small>Suspended or restricted</small><strong>{suspendedCount}</strong></div>
      </div>
      {error && <p className="identity-error" role="alert">{error}</p>}
      <Card>
        <label className="field-label" htmlFor="registered-users-search">Search directory</label>
        <input id="registered-users-search" className="field-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, account ID, institution or role" />
        <div className="grid two">
          <label className="field-label">Account type
            <select className="field-input" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
              <option value="all">All account types</option>
              <option value="independent_student">Independent student</option>
              <option value="institutional_student">Institutional student</option>
              <option value="tutor">Tutor</option>
              <option value="lecturer">Lecturer</option>
              <option value="institution_admin">Institution administrator</option>
              <option value="institution_finance">Institution finance</option>
              <option value="global_admin">Global administrator</option>
            </select>
          </label>
          <label className="field-label">Account status
            <select className="field-input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All statuses</option>
              <option value="Active">Active</option>
              <option value="Suspended">Suspended</option>
              <option value="Partially restricted">Partially restricted</option>
              <option value="Role suspended">Role suspended</option>
              <option value="Pending">Pending</option>
              <option value="Revoked">Revoked</option>
              <option value="No active access">No active access</option>
              <option value="No assigned role">No assigned role</option>
            </select>
          </label>
        </div>
        <p className="muted">{visible.length} of {accounts.length} registered accounts</p>
      </Card>
      {loading ? <Card>Loading registered users…</Card> : visible.length === 0 ? <Card>No registered users match these filters.</Card> : (
        <Card>
          <div className="table-wrap">
            <table>
              <thead><tr><th>User</th><th>Account type and institution</th><th>Status</th><th>Registered</th><th>Last sign-in</th></tr></thead>
              <tbody>
                {visible.map((account) => (
                  <tr key={account.id}>
                    <td><strong>{account.display_name || 'Name unavailable'}</strong><div>{account.email || 'Email unavailable'}</div><small>{account.id}</small></td>
                    <td>{account.roles.length ? account.roles.map((item) => <div key={item.id}>{item.role.replaceAll('_', ' ')} · {item.institution_id ? institutionNames.get(item.institution_id) ?? 'Institution unavailable' : 'Platform-wide'}</div>) : 'No role assigned'}</td>
                    <td><span className="status-chip">{accountStatus(account)}</span></td>
                    <td>{new Date(account.created_at).toLocaleDateString()}</td>
                    <td>{account.last_sign_in_at ? new Date(account.last_sign_in_at).toLocaleString() : 'Never signed in'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <Card>
        <h2>Directory permissions</h2>
        <p>This is a read-only directory. Account creation, suspension, reactivation and removal remain in Account Management. Passwords, authentication tokens, private study materials and financial records are not exposed here.</p>
      </Card>
    </div>
  );
}
