
import { useEffect, useState } from 'react';
import type { FormEvent, ChangeEvent } from 'react';
import type { ScreenId, StudentPathway } from '../../data/models';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import {
  createStudentWorkspaceNote,
  deleteStudentWorkspaceNote,
  listStudentWorkspaceNotes,
  type StudentWorkspaceNote,
} from '../../services/supabase/studentWorkspace';
import { requireSupabase } from '../../services/supabase/client';
import { listMyLearningActivity, type LearningActivity } from '../../services/supabase/learningActivity';
import { listApprovedLearningResources, type ApprovedLearningResource } from '../../services/supabase/studentLibrary';
import { getNightingaleShortUrl, listNightingaleShorts, type NightingaleShort } from '../../services/supabase/nightingaleShorts';
import StudentFeeStatementWorkspace from './StudentFeeStatementWorkspace';

type StudentProfileSummary = {
  admission_number: string | null;
  programme_name: string | null;
  academic_level: string | null;
  year_of_study: string | null;
  current_semester?: string | null;
  institution_name: string | null;
  fee_account_reference: string | null;
  total_fees: number | null;
  total_fees_paid: number | null;
  outstanding_balance: number | null;
};

export default function StudentAccountScreens({
  screen,
  pathway,
  displayName,
  notify,
}: {
  screen: ScreenId;
  pathway: StudentPathway;
  displayName: string;
  notify: (message: string) => void;
}) {
  const [profileName, setProfileName] = useState(displayName);
  const [notes, setNotes] = useState<StudentWorkspaceNote[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [activity, setActivity] = useState<LearningActivity[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [featuredShort, setFeaturedShort] = useState<NightingaleShort | null>(null);
  const [featuredShortUrl, setFeaturedShortUrl] = useState('');
  const [featuredTopic, setFeaturedTopic] = useState<ApprovedLearningResource | null>(null);
  const [studentProfile, setStudentProfile] = useState<StudentProfileSummary | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [progressSummary, setProgressSummary] = useState<{ releasedResults: number; averageScore: number | null }>({ releasedResults: 0, averageScore: null });

  useEffect(() => {
    setProfileName(displayName);
  }, [displayName]);

  useEffect(() => {
    setError('');
    setMessage('');
    if (screen !== 'workspace') return;
    let active = true;
    setLoadingNotes(true);
    void listStudentWorkspaceNotes()
      .then((records) => { if (active) setNotes(records); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Your study notes could not be loaded.');
      })
      .finally(() => { if (active) setLoadingNotes(false); });
    return () => { active = false; };
  }, [screen]);

  useEffect(() => {
    if (screen !== 'overview') return;
    let active = true;
    setOverviewLoading(true);
    setFeaturedShortUrl('');
    void Promise.allSettled([
      listMyLearningActivity(),
      listApprovedLearningResources(),
      listNightingaleShorts('student'),
      requireSupabase().rpc('get_my_assessment_results', { p_assessment_id: null }).then(({ data, error: resultError }) => {
        if (resultError) throw resultError;
        return (data ?? []) as { published_at: string | null; score: number | null; total_marks: number }[];
      }),
    ]).then(async ([eventsResult, resourcesResult, shortsResult, resultsResult]) => {
      if (!active) return;
      if (eventsResult.status === 'fulfilled') setActivity(eventsResult.value);
      else setActivity([]);
      const resources = resourcesResult.status === 'fulfilled' ? resourcesResult.value : [];
      const topic = resources.length
        ? resources[Math.floor(Math.random() * resources.length)]
        : null;
      setFeaturedTopic(topic);
      const results = resultsResult.status === 'fulfilled'
        ? resultsResult.value.filter((row) => row.published_at && row.score !== null && Number(row.total_marks) > 0)
        : [];
      const percentages = results.map((row) => Number(row.score) / Number(row.total_marks) * 100);
      setProgressSummary({
        releasedResults: results.length,
        averageScore: percentages.length ? percentages.reduce((sum, value) => sum + value, 0) / percentages.length : null,
      });
      const shorts = shortsResult.status === 'fulfilled' ? shortsResult.value : [];
      const featured = shorts
        .filter((item) => item.moderationStatus === 'approved' && item.publishedAt && !item.removedAt)
        .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))[0] ?? null;
      setFeaturedShort(featured);
      if (featured) {
        try {
          const url = await getNightingaleShortUrl(featured.storagePath);
          if (active) setFeaturedShortUrl(url);
        } catch {
          if (active) setFeaturedShortUrl('');
        }
      }
      if (active && (eventsResult.status === 'rejected' || resourcesResult.status === 'rejected' || shortsResult.status === 'rejected' || resultsResult.status === 'rejected')) {
        setError('Some overview information could not be refreshed. Other available learning information is still shown.');
      }
    }).finally(() => {
      if (active) setOverviewLoading(false);
    });
    return () => { active = false; };
  }, [screen]);

  useEffect(() => {
    if (screen !== 'profile') return;
    let active = true;
    setLoadingProfile(true);
    setError('');
    void Promise.resolve(requireSupabase().rpc('get_my_student_profile')).then(({ data, error: profileError }) => {
      if (profileError) throw profileError;
      const row = Array.isArray(data) ? data[0] : data;
      if (active) setStudentProfile(row ? row as StudentProfileSummary : null);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Your academic profile could not be loaded.');
    }).finally(() => {
      if (active) setLoadingProfile(false);
    });
    return () => { active = false; };
  }, [screen]);

  useEffect(() => {
    if (screen !== 'activity') return;
    let active = true;
    setLoadingActivity(true);
    setError('');
    void listMyLearningActivity()
      .then((items) => { if (active) setActivity(items); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Learning activity could not be loaded.'); })
      .finally(() => { if (active) setLoadingActivity(false); });
    return () => { active = false; };
  }, [screen]);

  const title =
    screen === 'overview'
      ? 'Overview'
      : screen === 'workspace'
        ? 'Academic workspace'
        : screen === 'profile'
          ? 'My profile'
          : 'Learning activity';

  const createNote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const form = event.currentTarget;
    const values = new FormData(form);
    const noteTitle = String(values.get('title') ?? '').trim();
    const content = String(values.get('content') ?? '').trim();

    if (!noteTitle || !content) {
      setError('Enter a title and some note content before saving.');
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const note = await createStudentWorkspaceNote({ title: noteTitle, content });
      setNotes((current) => [note, ...current]);
      form.reset();
      setMessage('Study note saved.');
      notify('Study note saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Study note could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const removeNote = async (noteId: string) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await deleteStudentWorkspaceNote(noteId);
      setNotes((current) => current.filter((note) => note.id !== noteId));
      setMessage('Study note deleted.');
      notify('Study note deleted.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Study note could not be deleted.');
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanedName = profileName.trim();
    if (!cleanedName) {
      setError('Enter your display name.');
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { error: updateError } = await requireSupabase().auth.updateUser({
        data: { display_name: cleanedName },
      });
      if (updateError) throw updateError;
      setProfileName(cleanedName);
      setMessage('Your display name has been saved.');
      notify('Display name saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your profile could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Eyebrow>
        {pathway === 'independent'
          ? 'INDEPENDENT LEARNER'
          : 'INSTITUTIONAL STUDENT'}
      </Eyebrow>

      <h1>{title}</h1>

      {error && (
        <div className="identity-error" role="alert">
          {error}
        </div>
      )}

      {message && (
        <div className="identity-success" role="status">
          {message}
        </div>
      )}

      {screen === 'overview' && (
        <>
          <p className="muted">
            Your learning account and academic pathway.
          </p>

          <Card className="welcome-card">
            <div>
              <Eyebrow>YOUR ACCOUNT</Eyebrow>
              <h2>Welcome, {profileName || 'student'}</h2>
              <p>
                {pathway === 'independent'
                  ? 'Your independent learning pathway is active. You can access learning without joining an institution.'
                  : 'Your account is set up for institutional learning.'}
              </p>
            </div>
          </Card>

          <Card>
            <h2>Learning progress</h2>
            {overviewLoading ? <p role="status">Loading released assessment progressâ€¦</p> : (
              <div className="stats">
                <div className="stat"><small>Released results</small><strong>{progressSummary.releasedResults}</strong></div>
                <div className="stat"><small>Average released score</small><strong>{progressSummary.averageScore === null ? 'â€”' : `${progressSummary.averageScore.toFixed(1)}%`}</strong></div>
              </div>
            )}
          </Card>

          <Card>
            <h2>Your recent learning</h2>
            {overviewLoading ? <p role="status">Loading your learning activityâ€¦</p> :
              activity.length === 0 ? <EmptyState title="No recent activity">Your completed learning and academic activity will appear here.</EmptyState> :
              activity.slice(0, 5).map((item) => (
                <article className="list-row" key={item.id}>
                  <div><strong>{item.title}</strong><small>{item.activity_type.replaceAll('_', ' ')} Â· {new Date(item.occurred_at).toLocaleString()}</small></div>
                </article>
              ))}
          </Card>

          <Card>
            <h2>Featured from Nightingale Shorts</h2>
            {overviewLoading ? <p role="status">Loading featured learning videoâ€¦</p> :
              featuredShort && featuredShortUrl ? (
                <>
                  <video controls playsInline preload="metadata" src={featuredShortUrl} style={{ width: '100%', maxHeight: 420, borderRadius: 12, background: '#10243a' }} />
                  <h3>{featuredShort.title}</h3>
                  {featuredShort.description && <p className="muted">{featuredShort.description}</p>}
                </>
              ) : <EmptyState title="No featured video available">Approved nursing and healthcare videos will appear here when published.</EmptyState>}
          </Card>

          <Card>
            <h2>Explore a nursing topic</h2>
            {overviewLoading ? <p role="status">Selecting a topic from the Libraryâ€¦</p> :
              featuredTopic ? (
                <>
                  <Eyebrow>{featuredTopic.subject || featuredTopic.resource_type.replaceAll('_', ' ')}</Eyebrow>
                  <h3>{featuredTopic.title}</h3>
                  <p>{featuredTopic.summary}</p>
                  <p className="muted">{featuredTopic.content_markdown.slice(0, 900)}{featuredTopic.content_markdown.length > 900 ? 'â€¦' : ''}</p>
                </>
              ) : <EmptyState title="No published topic available">Published academic resources will appear here when they are available in your Library.</EmptyState>}
          </Card>
        </>
      )}

      {screen === 'workspace' && (
        <>
          <Card>
            <h2>My study notes</h2>
            <p className="muted">Notes are private to your account.</p>

            <form onSubmit={createNote}>
              <Field
                name="title"
                label="Note title"
                required
              />

              <label className="field-label">
                Note content
                <textarea
                  name="content"
                  rows={6}
                  maxLength={20000}
                  placeholder="Write your personal study notes here..."
                  required
                />
              </label>

              <Button
                variant="primary"
                type="submit"
                disabled={busy}
              >
                {busy ? 'Saving...' : 'Add study note'}
              </Button>
            </form>
          </Card>

          <div className="section-heading">
            <div>
              <h2>Your notes</h2>
              <p className="muted">
                {notes.length} {notes.length === 1 ? 'note' : 'notes'}
              </p>
            </div>
          </div>

          {loadingNotes ? (
            <Card><p className="muted" role="status">Loading your notes...</p></Card>
          ) : notes.length === 0 ? (
            <Card>
              <h2>No study notes yet</h2>
              <p className="muted">
                Your notes will appear here when you create them.
              </p>
            </Card>
          ) : (
            notes.map((note) => (
              <Card key={note.id}>
                <div className="section-heading">
                  <div>
                    <h2>{note.title}</h2>
                    <p className="muted">
                      Updated {new Date(note.updatedAt).toLocaleString()}
                    </p>
                  </div>

                    <Button disabled={busy} onClick={() => void removeNote(note.id)}>
                    Delete
                  </Button>
                </div>

                <p className="workspace-note">{note.content}</p>
              </Card>
            ))
          )}

        </>
      )}

      {screen === 'profile' && (
        <>
          <Card>
            <h2>Profile details</h2>
            <form onSubmit={saveProfile}>
              <Field
                name="displayName"
                label="Display name"
                value={profileName}
                onChange={(event) => setProfileName(event.target.value)}
                required
              />
              <Button variant="primary" type="submit" disabled={busy}>
                Save profile
              </Button>
            </form>
            <p className="identity-small">Your display name is saved to your account.</p>
          </Card>

          <Card>
            <h2>Academic and admission details</h2>
            {loadingProfile ? <p role="status">Loading your verified academic recordâ€¦</p> :
              studentProfile ? (
                <div className="grid two">
                  <div><small className="muted">Admission number</small><strong>{studentProfile.admission_number || 'Not assigned'}</strong></div>
                  <div><small className="muted">Programme / course</small><strong>{studentProfile.programme_name || 'Not recorded'}</strong></div>
                  <div><small className="muted">Academic level</small><strong>{studentProfile.academic_level || 'Not recorded'}</strong></div>
                  <div><small className="muted">Year of study</small><strong>{studentProfile.year_of_study || 'Not recorded'}</strong></div>
                  <div><small className="muted">Current semester</small><strong>{studentProfile.current_semester || 'Not recorded in academic record'}</strong></div>
                  {pathway === 'institutional' && <div><small className="muted">Institution</small><strong>{studentProfile.institution_name || 'Not recorded'}</strong></div>}
                </div>
              ) : <EmptyState title="Academic record unavailable">Your programme, admission number and year of study will appear here when your verified registration record is available.</EmptyState>}
          </Card>

          {pathway === 'institutional' && (
            <>
              <Card>
                <h2>School fees summary</h2>
                {loadingProfile ? <p role="status">Loading your fee balanceâ€¦</p> :
                  studentProfile ? (
                    <>
                      <div className="stats">
                        <div className="stat"><small>Total fees charged</small><strong>{new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(studentProfile.total_fees === null ? 'Not available' : new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(studentProfile.total_fees)))}</strong></div>
                        <div className="stat"><small>Total fees paid</small><strong>{new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(studentProfile.total_fees_paid === null ? 'Not available' : new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(studentProfile.total_fees_paid)))}</strong></div>
                        <div className="stat"><small>Outstanding balance</small><strong>{new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(studentProfile.outstanding_balance === null ? 'Not available' : new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(studentProfile.outstanding_balance)))}</strong></div>
                      </div>
                      <p className="muted">Fee account/reference: {studentProfile.fee_account_reference || 'Not assigned by institution'}</p>
                    </>
                  ) : <p className="muted">Fee information is unavailable until your student record is linked.</p>}
              </Card>
              <StudentFeeStatementWorkspace />
            </>
          )}
        </>
      )}

      {screen === 'activity' && (
        <>
          <Card>
            <h2>Learning activity</h2>
            <p>Your private learning history records published resources opened, assignments submitted, feedback released and assessment results released.</p>
          </Card>
          {error&&<p role="alert" className="identity-error">{error}</p>}
          {loadingActivity?<Card><p role="status">Loading your learning activityâ€¦</p></Card>:activity.length===0?<EmptyState title="No learning activity recorded yet">Open an approved catalogue resource, submit coursework or review a released result to begin your private activity history.</EmptyState>:<>
            <div className="stats"><div className="stat"><small>Recent learning events</small><strong>{activity.length}</strong></div><div className="stat"><small>Resources opened</small><strong>{activity.filter((item)=>item.activity_type==='resource_opened').length}</strong></div><div className="stat"><small>Coursework and result events</small><strong>{activity.filter((item)=>item.activity_type!=='resource_opened').length}</strong></div></div>
            <Card><h2>Recent activity</h2>{activity.map((item)=><article className="list-row" key={item.id}><div><strong>{item.title}</strong><small>{item.activity_type.replaceAll('_',' ')} Â· {new Date(item.occurred_at).toLocaleString()}</small></div></article>)}</Card>
          </>}
        </>
      )}
    </>
  );
}

function Field({
  name,
  label,
  required,
  value,
  onChange,
}: {
  name: string;
  label: string;
  required?: boolean;
  value?: string;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <label className="field-label">
      {label}
      <input
        name={name}
        required={required}
        value={value}
        onChange={onChange}
      />
    </label>
  );
}
