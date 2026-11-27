
import { useState } from 'react';
import type { FormEvent, ChangeEvent } from 'react';
import type { ScreenId, StudentPathway } from '../../data/models';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';

type Note = {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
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
  const [notes, setNotes] = useState<Note[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const title =
    screen === 'overview'
      ? 'Student dashboard'
      : screen === 'workspace'
        ? 'Academic workspace'
        : screen === 'profile'
          ? 'My profile'
          : 'Learning activity';

  const createNote = (event: FormEvent<HTMLFormElement>) => {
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

    const note: Note = {
      id: `${Date.now()}-${notes.length}`,
      title: noteTitle,
      content,
      updatedAt: new Date().toISOString(),
    };

    setNotes((current) => [note, ...current]);
    form.reset();
    setBusy(false);
    setMessage('Your note has been added to this workspace.');
    notify('Study note added.');
  };

  const removeNote = (noteId: string) => {
    setNotes((current) => current.filter((note) => note.id !== noteId));
    setMessage('The note has been removed from this workspace.');
    setError('');
    notify('Study note removed.');
  };

  const saveProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const cleanedName = profileName.trim();

    if (!cleanedName) {
      setError('Enter your display name.');
      return;
    }

    setProfileName(cleanedName);
    setMessage('Your display name has been updated in this session.');
    setError('');
    notify('Display name updated.');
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

            <div className="programme-mark">
              {pathway === 'independent' ? 'Independent' : 'Institutional'}
            </div>
          </Card>

          <Card>
            <h2>Programme and academic level</h2>
            <p className="muted">
              Your programme, academic level, year of study and institution
              will appear here once your academic records are connected.
            </p>
          </Card>

          <Card>
            <h2>Personal workspace</h2>
            <p>
              Use your Academic Workspace to organise personal study notes
              and keep track of your learning work.
            </p>
          </Card>
        </>
      )}

      {screen === 'workspace' && (
        <>
          <Card>
            <h2>My study notes</h2>
            <p>
              Create and organise personal notes while studying. These
              workspace notes are separate from institution-owned learning
              materials and central library contributions.
            </p>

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
                {notes.length} {notes.length === 1 ? 'note' : 'notes'} in
                this session
              </p>
            </div>
          </div>

          {notes.length === 0 ? (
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

                  <Button onClick={() => removeNote(note.id)}>
                    Delete
                  </Button>
                </div>

                <p className="workspace-note">{note.content}</p>
              </Card>
            ))
          )}

          <p className="identity-small">
            Notes currently remain in this open session. Persistent private
            storage will be connected during the backend integration stage.
          </p>
        </>
      )}

      {screen === 'profile' && (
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

            <Button
              variant="primary"
              type="submit"
              disabled={busy}
            >
              Save profile
            </Button>
          </form>

          <p className="identity-small">
            Your verified account details and academic pathway will be
            connected to your profile during account integration.
          </p>
        </Card>
      )}

      {screen === 'activity' && (
        <>
          <Card>
            <h2>Learning activity</h2>
            <p>
              Your learning history will show activity such as resources
              opened, topics studied, examinations attempted, assignments
              submitted and learning progress.
            </p>
          </Card>

          <Card>
            <h2>Activity tracking</h2>
            <p className="muted">
              Activity records will appear here when the learning modules
              are connected to the student activity system.
            </p>
          </Card>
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
