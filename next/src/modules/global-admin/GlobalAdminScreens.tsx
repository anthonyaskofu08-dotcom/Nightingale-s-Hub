
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { ScreenId } from '../../data/models';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import {
  manageAcademicCatalogue,
  reviewInstitutionalRecovery,
} from '../../services/identity/auth';
import ShortsWorkspace from '../shared/ShortsWorkspace';
import KnowledgeLibraryAdmin from './KnowledgeLibraryAdmin';
import AIAcademicContentWorkspace from './AIAcademicContentWorkspace';
import AccountManagement from './AccountManagement';
import InstitutionManagement from './InstitutionManagement';
import RegisteredUsers from './RegisteredUsers';
import ModuleWorkspace from '../shared/ModuleWorkspace';
import { PlatformAuditWorkspace, PlatformSupportWorkspace } from './PlatformGovernanceWorkspace';

type Registration = {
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

export default function GlobalAdminScreens({
  screen,
  notify,
}: {
  screen: ScreenId;
  notify: (message: string) => void;
}) {
  const [rows, setRows] = useState<Registration[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const reload = async () => {
    const client = requireSupabase();

    const [applications, checks] = await Promise.all([
      client
        .from('institution_registrations')
        .select(
          'id,applicant_id,institution_name,institution_type,location,official_contact,status,institution_id,submitted_at,decision_reason',
        )
        .order('submitted_at', { ascending: false })
        .limit(200),
      client
        .from('institution_verification_records')
        .select('registration_id,result'),
    ]);

    if (applications.error) throw applications.error;
    if (checks.error) throw checks.error;

    const verified = new Set(
      (checks.data ?? [])
        .filter((row) => row.result === 'verified')
        .map((row) => row.registration_id),
    );

    setRows(
      (applications.data ?? []).map((row) => ({
        ...row,
        verified: verified.has(row.id),
      })),
    );
  };

  useEffect(() => {
    if (
      screen === 'content-management' ||
      screen === 'institutions' ||
      screen === 'platform-analytics' ||
      screen === 'catalogue-admin' ||
      screen === 'recovery-cases'
    ) {
      return;
    }

    void reload().catch((cause: unknown) =>
      setError(
        cause instanceof Error
          ? cause.message
          : 'Institution applications could not be loaded.',
      ),
    );
  }, [screen]);

  const review = async (
    row: Registration,
    action: 'verify' | 'approve' | 'reject' | 'publish',
  ) => {
    const reason =
      action === 'reject'
        ? window.prompt('Enter the decision reason for the audit record:')
        : '';

    if (action === 'reject' && reason === null) return;

    const evidenceMethod =
      action === 'verify'
        ? window.prompt(
            'Describe the official verification method completed by the reviewer:',
          )
        : '';

    const evidenceReference =
      action === 'verify'
        ? window.prompt(
            'Enter a minimal evidence reference for the restricted audit record (do not paste document contents):',
          )
        : '';

    if (
      action === 'verify' &&
      (!evidenceMethod?.trim() || !evidenceReference?.trim())
    ) {
      return;
    }

    setBusy(row.id);
    setError('');

    try {
      const { error: fnError } = await requireSupabase().functions.invoke(
        'review-institution-registration',
        {
          body: {
            registrationId: row.id,
            action,
            reason: action === 'verify' ? evidenceReference : reason,
            evidenceMethod,
          },
        },
      );

      if (fnError) throw fnError;

      await reload();

      notify(
        action === 'approve'
          ? 'Institution approved. Administrator access is now scoped to that institution.'
          : action === 'publish'
            ? 'Institution published.'
            : action === 'verify'
              ? 'Institution verification recorded.'
              : 'Institution registration rejected.',
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Review action could not be completed.',
      );
    } finally {
      setBusy('');
    }
  };

  if (screen === 'users') {
    return <AccountManagement />;
  }

  if (screen === 'institutions') {
    return <InstitutionManagement notify={notify} />;
  }

  if (screen === 'platform-analytics') {
    return <RegisteredUsers />;
  }

  if (screen === 'content-management') {
    return <ContentManagement />;
  }

  if (screen === 'catalogue-admin') {
    return <AcademicCatalogue notify={notify} />;
  }

  if (screen === 'recovery-cases') {
    return <ExceptionalRecoveryCases notify={notify} />;
  }

  if (screen !== 'registrations') {
    return (
      <>
        <Eyebrow>GLOBAL ADMINISTRATION</Eyebrow>
        <h1>Platform governance</h1>
        <p className="muted">
          Global administrator role is provisioned outside public
          registration and enforced by server-side permissions.
        </p>

        <div className="stats">
          <div className="stat">
            <small>Pending review</small>
            <strong>
              {
                rows.filter((row) =>
                  ['submitted', 'under_review'].includes(row.status),
                ).length
              }
            </strong>
          </div>

          <div className="stat">
            <small>Verified applications</small>
            <strong>
              {
                rows.filter(
                  (row) =>
                    row.verified &&
                    ['submitted', 'under_review'].includes(row.status),
                ).length
              }
            </strong>
          </div>

          <div className="stat">
            <small>Approved applications</small>
            <strong>
              {rows.filter((row) => row.status === 'approved').length}
            </strong>
          </div>
        </div>

        <Card>
          Use Institution Review to examine submissions. Approving an
          application grants one scoped institution administrator account;
          publishing is a separate action.
        </Card>
      </>
    );
  }

  return (
    <>
      <Eyebrow>PLATFORM GOVERNANCE</Eyebrow>
      <h1>Institution applications</h1>
      <p className="muted">
        Record the completion of external institution verification before
        approval. Approval grants scoped administration. Publication is a
        separate step.
      </p>

      {error && (
        <div className="identity-error" role="alert">
          {error}
        </div>
      )}

      {rows.length === 0 ? (
        <Card>No institution applications have been submitted.</Card>
      ) : (
        rows.map((row) => (
          <Card key={row.id}>
            <div className="section-heading">
              <div>
                <h2>{row.institution_name}</h2>
                <p className="muted">
                  {row.institution_type} / {row.location}
                </p>
              </div>
              <span className="status-chip">
                {row.status}
                {row.verified ? ' / verified' : ''}
              </span>
            </div>

            <p>
              <b>Applicant:</b> {row.applicant_id}
            </p>
            <p>
              <b>Official contact:</b> {row.official_contact}
            </p>
            <p>
              <b>Submitted:</b>{' '}
              {new Date(row.submitted_at).toLocaleString()}
            </p>

            {row.decision_reason && (
              <p>
                <b>Decision reason:</b> {row.decision_reason}
              </p>
            )}

            <div className="button-row">
              {(row.status === 'submitted' ||
                row.status === 'under_review') && (
                <>
                  {!row.verified && (
                    <Button
                      disabled={busy === row.id}
                      onClick={() => void review(row, 'verify')}
                    >
                      Record verification completed
                    </Button>
                  )}

                  {row.verified && (
                    <Button
                      variant="primary"
                      disabled={busy === row.id}
                      onClick={() => void review(row, 'approve')}
                    >
                      Approve institution and administrator
                    </Button>
                  )}

                  <Button
                    disabled={busy === row.id}
                    onClick={() => void review(row, 'reject')}
                  >
                    Reject application
                  </Button>
                </>
              )}

              {row.status === 'approved' && (
                <Button
                  variant="primary"
                  disabled={busy === row.id}
                  onClick={() => void review(row, 'publish')}
                >
                  Publish institution
                </Button>
              )}
            </div>
          </Card>
        ))
      )}
    </>
  );
}

type RecoveryCase = {
  id: string;
  institution_id: string;
  record_id: string;
  account_type: string;
  requested_by: string;
  verification_method: string;
  case_reference: string;
  status: string;
  created_at: string;
  issued_at: string | null;
  failed_at: string | null;
  failure_code: string | null;
};

function ExceptionalRecoveryCases({
  notify,
}: {
  notify: (message: string) => void;
}) {
  const [rows, setRows] = useState<RecoveryCase[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const reload = async () => {
    const { data, error: queryError } = await requireSupabase()
      .from('institutional_recovery_requests')
      .select(
        'id,institution_id,record_id,account_type,requested_by,verification_method,case_reference,status,created_at,issued_at,failed_at,failure_code',
      )
      .order('created_at', { ascending: false })
      .limit(200);

    if (queryError) throw queryError;

    setRows((data ?? []) as RecoveryCase[]);
  };

  useEffect(() => {
    void reload().catch((cause: unknown) =>
      setError(
        cause instanceof Error
          ? cause.message
          : 'Recovery cases could not be loaded.',
      ),
    );
  }, []);

  const act = async (
    row: RecoveryCase,
    action: 'escalate' | 'close',
  ) => {
    const evidenceMethod = window.prompt(
      'Enter the exceptional review method:',
    );

    if (!evidenceMethod?.trim()) return;

    const evidenceReference = window.prompt(
      'Enter a minimal case reference; do not paste document contents:',
    );

    if (!evidenceReference?.trim()) return;

    setBusy(row.id);
    setError('');

    try {
      await reviewInstitutionalRecovery(
        row.id,
        action,
        evidenceMethod.trim(),
        evidenceReference.trim(),
      );

      await reload();

      notify(
        action === 'escalate'
          ? 'Recovery case escalated for exceptional review.'
          : 'Exceptional recovery case closed and audited.',
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Recovery case could not be updated.',
      );
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <Eyebrow>EXCEPTIONAL ACCOUNT RECOVERY</Eyebrow>
      <h1>Recovery cases</h1>
      <p className="muted">
        Routine recovery is issued by an authorised institution administrator
        after official identity checks. Use this queue only for disputed,
        suspicious or otherwise exceptional cases.
      </p>

      {error && (
        <div className="identity-error" role="alert">
          {error}
        </div>
      )}

      {rows.length === 0 ? (
        <Card>No recovery requests are recorded.</Card>
      ) : (
        rows.map((row) => (
          <Card key={row.id}>
            <div className="section-heading">
              <div>
                <h2>
                  {row.account_type} recovery / {row.status}
                </h2>
                <p className="muted">
                  Request {row.id} / institution {row.institution_id}
                </p>
              </div>
              <span className="status-chip">{row.status}</span>
            </div>

            <p>
              <b>Official record:</b> {row.record_id}
            </p>
            <p>
              <b>Identity-check method:</b> {row.verification_method}
            </p>
            <p>
              <b>Case reference:</b> {row.case_reference}
            </p>
            <p>
              <b>Requested:</b>{' '}
              {new Date(row.created_at).toLocaleString()}
            </p>

            {row.failure_code && (
              <p>
                <b>Generation outcome:</b> {row.failure_code}
              </p>
            )}

            <div className="button-row">
              {['pending', 'issued', 'failed'].includes(row.status) && (
                <Button
                  disabled={busy === row.id}
                  onClick={() => void act(row, 'escalate')}
                >
                  Escalate exceptional case
                </Button>
              )}

              {row.status === 'escalated' && (
                <Button
                  variant="primary"
                  disabled={busy === row.id}
                  onClick={() => void act(row, 'close')}
                >
                  Close reviewed case
                </Button>
              )}
            </div>
          </Card>
        ))
      )}
    </>
  );
}

function AcademicCatalogue({
  notify,
}: {
  notify: (message: string) => void;
}) {
  const [programmes, setProgrammes] = useState<
    { id: string; name: string; active: boolean }[]
  >([]);

  const [levels, setLevels] = useState<
    { id: string; name: string; sort_order: number; active: boolean }[]
  >([]);
  const [units, setUnits] = useState<{ id: string; code: string; name: string; subject_area: string; programme_id: string; learning_level_id: string; default_year_of_study: number | null; active: boolean }[]>([]);

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    const client = requireSupabase();

    const [p, l, u] = await Promise.all([
      client
        .from('programmes')
        .select('id,name,active')
        .order('name'),
      client
        .from('learning_levels')
        .select('id,name,sort_order,active')
        .order('sort_order'),
      client.from('academic_units').select('id,code,name,subject_area,programme_id,learning_level_id,default_year_of_study,active').order('code'),
    ]);

    if (p.error) throw p.error;
    if (l.error) throw l.error;
    if (u.error && !['PGRST205', '42P01'].includes(u.error.code ?? '')) throw u.error;

    setProgrammes(p.data ?? []);
    setLevels(l.data ?? []);
    setUnits(u.error ? [] : (u.data ?? []));
  };

  const submitUnit = async (event: FormEvent) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const values = new FormData(form);
    setBusy(true); setError('');
    try {
      const { data: auth, error: authError } = await requireSupabase().auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to manage the academic catalogue.');
      const { error: insertError } = await requireSupabase().from('academic_units').insert({
        code: String(values.get('code')).trim().toUpperCase(), name: String(values.get('unitName')).trim(),
        subject_area: String(values.get('subjectArea') ?? '').trim(), description: String(values.get('description') ?? '').trim(),
        programme_id: String(values.get('programmeId')), learning_level_id: String(values.get('levelId')),
        default_year_of_study: Number(values.get('year')), created_by: auth.user.id,
      });
      if (insertError) throw insertError;
      await reload(); form.reset(); notify('Academic unit added to the central catalogue.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Academic unit could not be added.'); }
    finally { setBusy(false); }
  };

  const toggleUnit = async (id: string, active: boolean) => {
    setBusy(true); setError('');
    try {
      const { error: updateError } = await requireSupabase().from('academic_units').update({ active: !active, updated_at: new Date().toISOString() }).eq('id', id);
      if (updateError) throw updateError;
      await reload(); notify(active ? 'Academic unit deactivated.' : 'Academic unit reactivated.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Academic unit could not be changed.'); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    void reload().catch((cause: unknown) =>
      setError(
        cause instanceof Error
          ? cause.message
          : 'Academic catalogue could not be loaded.',
      ),
    );
  }, []);

  const submit = async (
    event: FormEvent,
    kind: 'programme' | 'level',
  ) => {
    event.preventDefault();

    const form = event.currentTarget as HTMLFormElement;
    const data = new FormData(form);

    setBusy(true);
    setError('');

    try {
      await manageAcademicCatalogue({
        kind,
        action: 'add',
        name: String(data.get('name')),
        sortOrder: Number(data.get('sortOrder') ?? 0),
      });

      await reload();
      form.reset();
      notify('Academic catalogue item added.');
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Catalogue item could not be added.',
      );
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (
    kind: 'programme' | 'level',
    id: string,
    active: boolean,
  ) => {
    setBusy(true);
    setError('');

    try {
      await manageAcademicCatalogue({
        kind,
        action: active ? 'deactivate' : 'activate',
        id,
      });

      await reload();

      notify(
        active
          ? 'Catalogue item deactivated.'
          : 'Catalogue item reactivated.',
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Catalogue item could not be changed.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Eyebrow>PLATFORM ACADEMIC GOVERNANCE</Eyebrow>
      <h1>Academic catalogue</h1>
      <p className="muted">
        Enter owner-approved programme and academic-level names. These values
        feed student registration and institution offerings; this screen
        does not create or invent curriculum structures.
      </p>

      {error && (
        <div className="identity-error" role="alert">
          {error}
        </div>
      )}

      <div className="grid two">
        <Card>
          <h2>Programmes</h2>

          <form onSubmit={(e) => void submit(e, 'programme')}>
            <Field
              name="name"
              label="Approved programme name"
              required
            />
            <Button variant="primary" type="submit" disabled={busy}>
              Add programme
            </Button>
          </form>

          {programmes.map((item) => (
            <div className="list-row" key={item.id}>
              <div>
                <b>{item.name}</b>
                <small>{item.active ? 'Active' : 'Inactive'}</small>
              </div>

              <Button
                disabled={busy}
                onClick={() =>
                  void toggle('programme', item.id, item.active)
                }
              >
                {item.active ? 'Deactivate' : 'Reactivate'}
              </Button>
            </div>
          ))}
        </Card>

        <Card>
          <h2>Academic levels</h2>

          <form onSubmit={(e) => void submit(e, 'level')}>
            <Field
              name="name"
              label="Approved academic-level name"
              required
            />
            <Field name="sortOrder" label="Display order" />

            <Button variant="primary" type="submit" disabled={busy}>
              Add level
            </Button>
          </form>

          {levels.map((item) => (
            <div className="list-row" key={item.id}>
              <div>
                <b>{item.name}</b>
                <small>
                  Order {item.sort_order} /{' '}
                  {item.active ? 'Active' : 'Inactive'}
                </small>
              </div>

              <Button
                disabled={busy}
                onClick={() =>
                  void toggle('level', item.id, item.active)
                }
              >
                {item.active ? 'Deactivate' : 'Reactivate'}
              </Button>
            </div>
          ))}
        </Card>
      </div>

      <Card>
        <h2>Academic units</h2>
        <p>Publish approved units against programme and academic-level records. Institutions can then offer them for a term and cohort.</p>
        <form onSubmit={(event) => void submitUnit(event)}>
          <div className="grid two"><Field name="code" label="Unit code" required/><Field name="unitName" label="Unit name" required/></div>
          <div className="grid two"><label className="field-label">Programme<select name="programmeId" required defaultValue=""><option value="" disabled>Choose active programme</option>{programmes.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field-label">Academic level<select name="levelId" required defaultValue=""><option value="" disabled>Choose active level</option>{levels.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
          <div className="grid two"><Field name="subjectArea" label="Subject area"/><label className="field-label">Default year of study<input type="number" name="year" min="1" max="10" defaultValue="1" required/></label></div>
          <Field name="description" label="Description"/>
          <Button variant="primary" type="submit" disabled={busy || !programmes.some((item) => item.active) || !levels.some((item) => item.active)}>Add academic unit</Button>
        </form>
        {units.map((item) => <div className="list-row" key={item.id}><div><b>{item.code} / {item.name}</b><small>{item.subject_area} / {item.active ? 'Active' : 'Inactive'}</small></div><Button disabled={busy} onClick={() => void toggleUnit(item.id, item.active)}>{item.active ? 'Deactivate' : 'Reactivate'}</Button></div>)}
      </Card>

      <Card>
        <p>
          Deactivation hides an item from new registration and institution
          setup. Existing student records and enrolments are retained.
        </p>
      </Card>
    </>
  );
}

function Field(p: {
  name: string;
  label: string;
  required?: boolean;
}) {
  return (
    <label className="field-label">
      {p.label}
      <input
        name={p.name}
        required={p.required}
        type={p.name === 'sortOrder' ? 'number' : 'text'}
        min={p.name === 'sortOrder' ? 0 : undefined}
      />
    </label>
  );
}

type ContentArea = {
  id: string;
  name: string;
  description: string;
  access: string;
};

function ContentManagement() {
  const [search, setSearch] = useState('');
  const [activeArea, setActiveArea] = useState<string | null>(null);

  const areas: ContentArea[] = [
    {
      id: 'ai-engine',
      name: 'AI Content and Assessment Engine',
      description: 'Generate nursing notes, questions, model answers and marking schemes with OpenAI or Google Gemini.',
      access: 'Generated content remains unpublished until authorised academic review.',
    },
    {
      id: 'shorts',
      name: 'Nightingale Shorts',
      description:
        'Educational videos, moderation outcomes, contributors and publication status.',
      access:
        'Public educational media; original uploads remain protected in private storage.',
    },
    {
      id: 'materials',
      name: 'Student and Lecturer Materials',
      description:
        'Study notes, documents and teaching materials uploaded by platform users.',
      access:
        'Private student materials retain their privacy boundaries. Administrative access requires an authorised, audited process.',
    },
    {
      id: 'catalogue',
      name: 'Nursing Catalogue',
      description:
        'Central learning resources organised by programme, level, subject, unit and topic.',
      access:
        'Manage platform-owned catalogue resources and their publication status.',
    },
    {
      id: 'publications',
      name: 'Publications, Books and Articles',
      description:
        'Nightingale publications, books, journals, research papers and article records.',
      access:
        'Publication and withdrawal decisions must respect source rights and permissions.',
    },
    {
      id: 'questions',
      name: 'Questions and Question Banks',
      description:
        'Question collections, practice assessments, examination content and marking resources.',
      access:
        'Assessment records and marking materials require role-scoped access.',
    },
    {
      id: 'cases',
      name: 'Clinical Case Studies',
      description:
        'Clinical scenarios, case-based exercises and associated learning resources.',
      access:
        'Clinical content must be reviewed before publication and must not expose identifiable patient information.',
    },
  ];

  const visible = areas.filter((area) =>
    `${area.name} ${area.description}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const selectedArea = areas.find(
    (area) => area.id === activeArea,
  );

  if (activeArea === 'shorts') {
    return (
      <div className="module-workspace">
        <div className="button-row">
          <Button
            variant="secondary"
            onClick={() => setActiveArea(null)}
          >
            Back to Content Management
          </Button>
        </div>

        <ShortsWorkspace role="global_admin" />
      </div>
    );
  }

  if (activeArea === 'catalogue' || activeArea === 'resource-review') {
    return <KnowledgeLibraryAdmin onBack={() => setActiveArea(null)} />;
  }

  if (activeArea === 'audit-log') return <PlatformAuditWorkspace/>;
  if (activeArea === 'system-activity') return <PlatformAuditWorkspace activityOnly/>;
  if (activeArea === 'support') return <PlatformSupportWorkspace/>;

  if (activeArea === 'ai-engine' || activeArea === 'questions') {
    return <AIAcademicContentWorkspace onBack={() => setActiveArea(null)} />;
  }

  if (activeArea === 'publications' || activeArea === 'cases') {
    return (
      <div className="module-workspace">
        <div className="button-row">
          <Button variant="secondary" onClick={() => setActiveArea(null)}>
            Back to Content Management
          </Button>
        </div>
        <ModuleWorkspace
          screen={activeArea === 'publications' ? 'publications' : 'case-studies'}
          portal="global_admin"
          onNavigate={() => setActiveArea(null)}
        />
      </div>
    );
  }

  if (selectedArea) {
    return (
      <>
        <div className="button-row">
          <Button variant="secondary" onClick={() => setActiveArea(null)}>
            Back to Content Management
          </Button>
        </div>
        <Eyebrow>PLATFORM CONTENT GOVERNANCE</Eyebrow>
        <h1>{selectedArea.name}</h1>
        <p className="muted">{selectedArea.description}</p>
        <Card>
          <h2>Access and management boundary</h2>
          <p>{selectedArea.access}</p>
          {activeArea === 'materials' ? (
            <>
              <p><b>Private student materials are not available to global administrators.</b></p>
              <p className="muted">Student uploads and extracted learning content remain owner-scoped. Institution-owned teaching materials remain within their institution's authorised workspace. No global browsing or content extraction is permitted from this screen.</p>
            </>
          ) : (
            <>
              <p><b>Institution-owned assessment and question-bank records remain institution-scoped.</b></p>
              <p className="muted">Global administrators do not receive access to institutional examination questions, answer keys, student attempts or marking data through this content directory. Institution administrators and authorised lecturers manage those records within their own scope.</p>
            </>
          )}
        </Card>
      </>
    );
  }

  return (
    <>
      <Eyebrow>PLATFORM-WIDE CONTENT GOVERNANCE</Eyebrow>
      <h1>Content Management</h1>
      <p className="muted">
        Central oversight of educational content across Nightingale's Hub.
        Manage platform content while preserving contributor attribution,
        privacy boundaries and audit records.
      </p>

      <Card>
        <label
          className="field-label"
          htmlFor="content-management-search"
        >
          Find a content area
        </label>

        <input
          id="content-management-search"
          className="field-input"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search videos, materials, publications, questions..."
        />
      </Card>

      <div className="grid two">
        {visible.map((area) => (
          <Card key={area.id}>
            <Eyebrow>CONTENT AREA</Eyebrow>
            <h2>{area.name}</h2>
            <p className="muted">{area.description}</p>
            <p>
              <b>Access boundary:</b> {area.access}
            </p>

            <Button
              variant="primary"
              onClick={() => setActiveArea(area.id)}
            >
              Open {area.name}
            </Button>
          </Card>
        ))}
      </div>

      {visible.length === 0 && (
        <Card>No content areas match your search.</Card>
      )}

      <Card>
        <h2>Platform management and audit</h2>
        <p>
          Content records should identify contributors, account types,
          submission dates and current statuses wherever available.
          Administrative edits, removals, moderation decisions and
          exceptional access must be auditable.
        </p>
      </Card>
    </>
  );
}
