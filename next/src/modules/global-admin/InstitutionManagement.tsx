import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Institution = {
  id: string;
  name: string;
  school_code: string;
  institution_type: string;
  location: string;
  official_contact: string;
  status: 'pending' | 'approved' | 'published' | 'suspended' | 'rejected';
  created_at: string;
  updated_at: string;
};

type Application = {
  id: string;
  applicant_id: string;
  institution_name: string;
  institution_type: string;
  location: string;
  official_contact: string;
  status: string;
  institution_id: string | null;
  submitted_at: string;
  decision_reason: string | null;
  verified: boolean;
};

type Tab = 'institutions' | 'applications';

export default function InstitutionManagement({ notify }: { notify: (message: string) => void }) {
  const [tab, setTab] = useState<Tab>('institutions');
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    institutionType: '',
    location: '',
    officialContact: '',
    adminName: '',
    adminEmail: '',
  });

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const pageSize = 1000;
      const institutionRows: Institution[] = [];
      let institutionOffset = 0;
      while (true) {
        const result = await client.from('institutions')
          .select('id,name,school_code,institution_type,location,official_contact,status,created_at,updated_at')
          .order('name')
          .range(institutionOffset, institutionOffset + pageSize - 1);
        if (result.error) throw result.error;
        const batch = (result.data ?? []) as Institution[];
        institutionRows.push(...batch);
        if (batch.length < pageSize) break;
        institutionOffset += pageSize;
      }

      const applicationRows: Omit<Application, 'verified'>[] = [];
      let applicationOffset = 0;
      while (true) {
        const result = await client.from('institution_registrations')
          .select('id,applicant_id,institution_name,institution_type,location,official_contact,status,institution_id,submitted_at,decision_reason')
          .order('submitted_at', { ascending: false })
          .range(applicationOffset, applicationOffset + pageSize - 1);
        if (result.error) throw result.error;
        const batch = (result.data ?? []) as Omit<Application, 'verified'>[];
        applicationRows.push(...batch);
        if (batch.length < pageSize) break;
        applicationOffset += pageSize;
      }

      const verifiedIds = new Set<string>();
      const applicationIds = applicationRows.map((row) => row.id);
      for (let offset = 0; offset < applicationIds.length; offset += 100) {
        const idBatch = applicationIds.slice(offset, offset + 100);
        let verificationOffset = 0;
        while (true) {
          const result = await client.from('institution_verification_records')
            .select('registration_id,result')
            .in('registration_id', idBatch)
            .range(verificationOffset, verificationOffset + pageSize - 1);
          if (result.error) throw result.error;
          const batch = result.data ?? [];
          for (const record of batch) {
            if (record.result === 'verified') verifiedIds.add(record.registration_id);
          }
          if (batch.length < pageSize) break;
          verificationOffset += pageSize;
        }
      }

      setInstitutions(institutionRows);
      setApplications(applicationRows.map((row) => ({
        ...row,
        verified: verifiedIds.has(row.id),
      })) as Application[]);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Institution records could not be loaded.');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const createInstitution = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy('create');
    setError('');
    try {
      const { data, error: invokeError } = await requireSupabase().functions.invoke('manage-global-institutions', {
        body: { action: 'create_with_admin', ...createForm },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      if (!data?.success || !data?.institutionId || !data?.schoolCode || !data?.invitationSent) {
        throw new Error('The server did not confirm that the school and administrator invitation were created.');
      }
      setCreateForm({ name: '', institutionType: '', location: '', officialContact: '', adminName: '', adminEmail: '' });
      setCreateOpen(false);
      if (!await reload()) {
        notify('The school was created and its administrator invitation was sent, but the directory could not refresh.');
        return;
      }
      setTab('institutions');
      notify(`School created with code ${data.schoolCode}; administrator invitation sent successfully.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The school could not be created. Check the details and try again.');
    } finally {
      setBusy('');
    }
  };

  const visibleInstitutions = useMemo(() => {
    const term = search.trim().toLowerCase();
    return institutions.filter((row) => !term || [row.name, row.institution_type, row.location, row.official_contact, row.status].join(' ').toLowerCase().includes(term));
  }, [institutions, search]);

  const visibleApplications = useMemo(() => {
    const term = search.trim().toLowerCase();
    return applications.filter((row) => !term || [row.institution_name, row.institution_type, row.location, row.official_contact, row.status].join(' ').toLowerCase().includes(term));
  }, [applications, search]);

  const review = async (row: Application, action: 'verify' | 'approve' | 'reject' | 'publish') => {
    const reason = action === 'reject' ? window.prompt('Enter the reason for rejecting this application:') : '';
    if (action === 'reject' && reason === null) return;
    const evidenceMethod = action === 'verify'
      ? window.prompt('Describe the official verification method completed:')
      : '';
    const evidenceReference = action === 'verify'
      ? window.prompt('Enter a minimal evidence reference. Do not paste document contents:')
      : '';
    if (action === 'verify' && (!evidenceMethod?.trim() || !evidenceReference?.trim())) return;

    setBusy(row.id);
    setError('');
    try {
      const { data, error: invokeError } = await requireSupabase().functions.invoke('review-institution-registration', {
        body: { registrationId: row.id, action, reason: action === 'verify' ? evidenceReference : reason, evidenceMethod },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      if (!await reload()) return;
      notify(action === 'verify' ? 'Institution verification recorded.'
        : action === 'approve' ? 'Institution approved and its administrator access is scoped.'
        : action === 'publish' ? 'Institution published.'
        : 'Institution application rejected.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The institution application could not be reviewed.');
    } finally {
      setBusy('');
    }
  };

  const changeStatus = async (row: Institution, action: 'suspend' | 'reactivate') => {
    const prompt = action === 'suspend'
      ? `Suspend ${row.name}? Access to this institution must stop until it is reactivated.`
      : `Reactivate ${row.name} and restore its previous approved or published state?`;
    if (!window.confirm(prompt)) return;
    setBusy(row.id);
    setError('');
    try {
      const { data, error: invokeError } = await requireSupabase().functions.invoke('manage-global-institutions', {
        body: { action, institutionId: row.id },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      if (!await reload()) return;
      notify(action === 'suspend' ? 'Institution suspended. The previous status was recorded for audited reactivation.' : 'Institution reactivated to its previous status.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The institution status could not be changed.');
    } finally {
      setBusy('');
    }
  };

  const counts = {
    total: institutions.length,
    published: institutions.filter((row) => row.status === 'published').length,
    suspended: institutions.filter((row) => row.status === 'suspended').length,
    pending: applications.filter((row) => ['submitted', 'under_review'].includes(row.status)).length,
  };

  return (
    <div className="module-workspace">
      <Eyebrow>GLOBAL ADMINISTRATION</Eyebrow>
      <div className="section-heading">
        <h1>Institution Management</h1>
        <div className="button-row">
          <Button variant="primary" onClick={() => setCreateOpen((open) => !open)} disabled={Boolean(busy)}>
            {createOpen ? 'Close school creation' : 'Create school'}
          </Button>
          <Button variant="secondary" onClick={() => void reload()} disabled={loading || Boolean(busy)}>Refresh</Button>
        </div>
      </div>
      {error && <p className="identity-error" role="alert">{error}</p>}
      {createOpen && (
        <Card>
          <h2>Create school and invite administrator</h2>
          <p className="muted">This creates the school directly under Global Admin authority and emails its administrator an invitation to activate their account. It does not create a public registration application.</p>
          <form onSubmit={(event) => void createInstitution(event)}>
            <div>
              <label className="field-label">Official school name
                <input className="field-input" required maxLength={180} value={createForm.name}
                  onChange={(event) => setCreateForm((current) => ({ ...current, name: event.target.value }))} />
              </label>
              <label className="field-label">Institution type
                <input className="field-input" required maxLength={80} placeholder="e.g. Medical Training College"
                  value={createForm.institutionType}
                  onChange={(event) => setCreateForm((current) => ({ ...current, institutionType: event.target.value }))} />
              </label>
              <label className="field-label">Location
                <input className="field-input" required maxLength={180} placeholder="Town, County"
                  value={createForm.location}
                  onChange={(event) => setCreateForm((current) => ({ ...current, location: event.target.value }))} />
              </label>
              <label className="field-label">Official school contact
                <input className="field-input" required maxLength={254} placeholder="Official email or phone"
                  value={createForm.officialContact}
                  onChange={(event) => setCreateForm((current) => ({ ...current, officialContact: event.target.value }))} />
              </label>
              <label className="field-label">Administrator's full name
                <input className="field-input" required maxLength={150} autoComplete="name"
                  value={createForm.adminName}
                  onChange={(event) => setCreateForm((current) => ({ ...current, adminName: event.target.value }))} />
              </label>
              <label className="field-label">Administrator's email
                <input className="field-input" required type="email" maxLength={254} autoComplete="email"
                  value={createForm.adminEmail}
                  onChange={(event) => setCreateForm((current) => ({ ...current, adminEmail: event.target.value }))} />
              </label>
            </div>
            <div className="button-row">
              <Button type="submit" variant="primary" disabled={Boolean(busy)}>
                {busy === 'create' ? 'Creating school…' : 'Create school and send invitation'}
              </Button>
              <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => setCreateOpen(false)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}
      <div className="stats">
        <div className="stat"><small>Institutions</small><strong>{counts.total}</strong></div>
        <div className="stat"><small>Published</small><strong>{counts.published}</strong></div>
        <div className="stat"><small>Suspended</small><strong>{counts.suspended}</strong></div>
        <div className="stat"><small>Applications awaiting review</small><strong>{counts.pending}</strong></div>
      </div>
      <div className="button-row">
        <Button variant={tab === 'institutions' ? 'primary' : 'secondary'} onClick={() => { setTab('institutions'); setSearch(''); }}>Institution directory</Button>
        <Button variant={tab === 'applications' ? 'primary' : 'secondary'} onClick={() => { setTab('applications'); setSearch(''); }}>Registration applications</Button>
      </div>
      <Card>
        <label className="field-label" htmlFor="institution-management-search">Search {tab === 'institutions' ? 'institutions' : 'applications'}</label>
        <input id="institution-management-search" className="field-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, type, location, contact or status" />
      </Card>
      {loading ? <Card>Loading institution records…</Card> : tab === 'institutions' ? (
        visibleInstitutions.length === 0 ? <Card>No institutions match this search.</Card> :
        visibleInstitutions.map((row) => (
          <Card key={row.id}>
            <div className="section-heading">
              <div><h2>{row.name}</h2><p className="muted">{row.institution_type} · {row.location}</p></div>
              <span className="status-chip">{row.status}</span>
            </div>
            <p><b>School code:</b> {row.school_code}</p>
            <p><b>Official contact:</b> {row.official_contact || 'Not provided'}</p>
            <p><b>Institution ID:</b> {row.id}</p>
            <p><b>Registered:</b> {new Date(row.created_at).toLocaleDateString()}</p>
            <div className="button-row">
              {['approved', 'published'].includes(row.status) && <Button disabled={Boolean(busy)} onClick={() => void changeStatus(row, 'suspend')}>Suspend institution</Button>}
              {row.status === 'suspended' && <Button variant="primary" disabled={Boolean(busy)} onClick={() => void changeStatus(row, 'reactivate')}>Reactivate institution</Button>}
            </div>
          </Card>
        ))
      ) : visibleApplications.length === 0 ? <Card>No registration applications match this search.</Card> :
        visibleApplications.map((row) => (
          <Card key={row.id}>
            <div className="section-heading">
              <div><h2>{row.institution_name}</h2><p className="muted">{row.institution_type} · {row.location}</p></div>
              <span className="status-chip">{row.status}{row.verified ? ' · verified' : ''}</span>
            </div>
            <p><b>Applicant account:</b> {row.applicant_id}</p>
            <p><b>Official contact:</b> {row.official_contact}</p>
            <p><b>Submitted:</b> {new Date(row.submitted_at).toLocaleString()}</p>
            {row.decision_reason && <p><b>Decision reason:</b> {row.decision_reason}</p>}
            <div className="button-row">
              {['submitted', 'under_review'].includes(row.status) && <>
                {!row.verified && <Button disabled={Boolean(busy)} onClick={() => void review(row, 'verify')}>Record verification</Button>}
                {row.verified && <Button variant="primary" disabled={Boolean(busy)} onClick={() => void review(row, 'approve')}>Approve institution</Button>}
                <Button disabled={Boolean(busy)} onClick={() => void review(row, 'reject')}>Reject application</Button>
              </>}
              {row.status === 'approved' && <Button variant="primary" disabled={Boolean(busy)} onClick={() => void review(row, 'publish')}>Publish institution</Button>}
            </div>
          </Card>
        ))
      }
      <Card>
        <h2>Institution access and audit boundary</h2>
        <p>Institution suspension and reactivation are performed by a server-side Global Administrator function. Each transition records the actor, institution, previous status and resulting status in the platform audit log.</p>
        <p className="muted">Institution-owned users, academic records, materials and finance data remain scoped to their institution.</p>
      </Card>
    </div>
  );
}
