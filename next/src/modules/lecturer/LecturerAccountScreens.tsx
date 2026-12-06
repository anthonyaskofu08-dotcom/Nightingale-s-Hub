import { useEffect, useState } from 'react';
import type { ScreenId } from '../../data/models';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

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
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void requireSupabase()
      .from('tutor_authorizations')
      .select('id,subject_name,programme_id,status,institutions(name)')
      .eq('status', 'active')
      .order('subject_name')
      .then(({ data, error: queryError }) => {
        if (!active) return;
        if (queryError) setError(queryError.message);
        else setAuthorizations(data ?? []);
      });
    return () => { active = false; };
  }, []);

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
      )}

      {screen === 'profile' && (
        <Card>
          <h2>{displayName}</h2>
          <p className="muted">Your institution manages staff details and subject access.</p>
        </Card>
      )}

      {screen === 'students-activity' && (
        <Card>
          <h2>Student activity</h2>
          <p className="muted">This workspace is not connected. Student records are not displayed until class and subject scope is configured.</p>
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
