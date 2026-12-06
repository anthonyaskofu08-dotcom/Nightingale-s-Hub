import { useEffect, useState, type FormEvent } from 'react';
import {
  assignmentRepository,
  MAX_ASSIGNMENT_FILE_SIZE,
  type Assignment,
  type AssignmentReview,
  type AssignmentSubmission,
} from '../../services/repositories/assignmentRepository';

type WorkspaceRole = 'student' | 'lecturer';

interface AssignmentWorkspaceProps {
  role: WorkspaceRole;
}

function formatDate(value: string | null): string {
  if (!value) return 'No deadline';
  return new Date(value).toLocaleString();
}

function Status({ value }: { value: string }) {
  const colours: Record<string, string> = {
    draft: '#64748b',
    published: '#0d9488',
    submitted: '#2563eb',
    late: '#d97706',
    returned: '#ea580c',
    graded: '#16a34a',
    closed: '#64748b',
    archived: '#64748b',
  };
  const colour = colours[value] ?? '#64748b';
  return (
    <span style={{
      background: `${colour}18`, color: colour, padding: '5px 10px',
      borderRadius: 20, fontSize: 12, fontWeight: 700, textTransform: 'capitalize',
    }}>
      {value}
    </span>
  );
}

const panelStyle = {
  background: 'var(--surface, #ffffff)',
  border: '1px solid var(--border, #e2e8f0)',
  borderRadius: 14,
  padding: 20,
  marginBottom: 18,
};

const fieldStyle = {
  width: '100%',
  padding: '11px 12px',
  border: '1px solid var(--border, #cbd5e1)',
  borderRadius: 8,
  font: 'inherit',
  boxSizing: 'border-box' as const,
  background: 'var(--surface, #ffffff)',
  color: 'var(--text, #0f172a)',
};

const buttonStyle = {
  padding: '11px 16px',
  border: 0,
  borderRadius: 8,
  background: '#176b83',
  color: '#ffffff',
  fontWeight: 700,
  cursor: 'pointer',
};

export default function AssignmentWorkspace({ role }: AssignmentWorkspaceProps) {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [submissions, setSubmissions] = useState<AssignmentSubmission[]>([]);
  const [mySubmissions, setMySubmissions] = useState<AssignmentSubmission[]>([]);
  const [reviews, setReviews] = useState<AssignmentReview[]>([]);
  const [selectedAssignment, setSelectedAssignment] = useState<Assignment | null>(null);
  const [selectedSubmission, setSelectedSubmission] = useState<AssignmentSubmission | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [downloadLoading, setDownloadLoading] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [instructions, setInstructions] = useState('');
  const [institutionId, setInstitutionId] = useState('');
  const [programmeId, setProgrammeId] = useState('');
  const [levelId, setLevelId] = useState('');
  const [year, setYear] = useState('');
  const [deadline, setDeadline] = useState('');
  const [allowLate, setAllowLate] = useState(false);

  const [submissionText, setSubmissionText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [score, setScore] = useState('');
  const [maxScore, setMaxScore] = useState('100');
  const [feedback, setFeedback] = useState('');

  async function loadAssignments() {
    setLoading(true);
    setError('');
    try {
      const result = role === 'lecturer'
        ? await assignmentRepository.listLecturerAssignments()
        : await assignmentRepository.listStudentAssignments();
      setAssignments(result);

      if (role === 'student') {
        const own = await assignmentRepository.listMySubmissions();
        setMySubmissions(own);
        const released = await assignmentRepository.listMyReleasedReviews(own.map((item) => item.id));
        setReviews(released);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load assignments.');
    } finally {
      setLoading(false);
    }
  }

  async function loadSubmissions(assignmentId: string) {
    try {
      const result = await assignmentRepository.listAssignmentSubmissions(assignmentId);
      setSubmissions(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load submissions.');
    }
  }

  useEffect(() => {
    setSelectedAssignment(null);
    setSelectedSubmission(null);
    setSubmissions([]);
    setMessage('');
    setError('');
    void loadAssignments();
    // role selects which portal data is loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(''); setMessage('');
    try {
      await assignmentRepository.createAssignment({
        institution_id: institutionId.trim(),
        programme_id: programmeId.trim(),
        learning_level_id: levelId.trim(),
        title: title.trim(),
        subject_name: subject.trim(),
        instructions: instructions.trim(),
        year_of_study: year.trim() || null,
        due_at: deadline ? new Date(deadline).toISOString() : null,
        allow_late_submissions: allowLate,
      });
      setTitle(''); setSubject(''); setInstructions('');
      setInstitutionId(''); setProgrammeId(''); setLevelId('');
      setYear(''); setDeadline(''); setAllowLate(false);
      setMessage('Assignment saved as a draft.');
      await loadAssignments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create assignment.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish(id: string) {
    setSaving(true); setError(''); setMessage('');
    try {
      await assignmentRepository.publishAssignment(id);
      setMessage('Assignment published successfully.');
      await loadAssignments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish assignment.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSelectAssignment(assignment: Assignment) {
    setSelectedAssignment(assignment);
    setSelectedSubmission(null);
    setSubmissions([]);
    if (role === 'lecturer') await loadSubmissions(assignment.id);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedAssignment) return;
    if (!file && !submissionText.trim()) {
      setError('Attach a PDF/Word document or enter your work.');
      return;
    }
    setSaving(true); setError(''); setMessage('');
    try {
      await assignmentRepository.submitAssignment({
        assignment_id: selectedAssignment.id,
        submitted_text: submissionText.trim() || null,
        file,
      });
      setSubmissionText(''); setFile(null);
      const fileInput = document.getElementById('assignment-submission-file') as HTMLInputElement | null;
      if (fileInput) fileInput.value = '';
      setMessage('Your assignment has been submitted successfully.');
      await loadAssignments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit assignment.');
    } finally {
      setSaving(false);
    }
  }

  async function handleGrade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSubmission) return;
    setSaving(true); setError(''); setMessage('');
    try {
      await assignmentRepository.gradeSubmission({
        submission_id: selectedSubmission.id,
        score: Number(score),
        max_score: Number(maxScore),
        feedback: feedback.trim() || null,
        release: true,
      });
      setMessage('Grade and feedback released to the student.');
      setScore(''); setFeedback('');
      if (selectedAssignment) await loadSubmissions(selectedAssignment.id);
      setSelectedSubmission(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to grade submission.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReturn() {
    if (!selectedSubmission || !feedback.trim()) {
      setError('Please provide feedback before returning work.');
      return;
    }
    setSaving(true); setError(''); setMessage('');
    try {
      await assignmentRepository.returnSubmission(selectedSubmission.id, feedback.trim());
      setMessage('Work returned to the student for corrections.');
      setFeedback('');
      if (selectedAssignment) await loadSubmissions(selectedAssignment.id);
      setSelectedSubmission(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to return submission.');
    } finally {
      setSaving(false);
    }
  }

  async function openSubmissionFile(submission: AssignmentSubmission) {
    if (!submission.file_path) return;
    setDownloadLoading(submission.id); setError('');
    try {
      const url = await assignmentRepository.getSubmissionDownloadUrl(submission.file_path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open submitted document.');
    } finally {
      setDownloadLoading(null);
    }
  }

  const selectedAssignmentSubmissions = mySubmissions.filter(
    (item) => item.assignment_id === selectedAssignment?.id,
  );

  return (
    <div style={{ width: '100%', maxWidth: 1100, margin: '0 auto' }}>
      <div style={{ marginBottom: 24 }}>
        <div style={{ color: '#0d9488', fontSize: 12, fontWeight: 800, letterSpacing: 1.5 }}>
          {role === 'lecturer' ? 'TEACHING WORKSPACE' : 'ACADEMIC SUPPORT'}
        </div>
        <h2 style={{ margin: '8px 0', fontSize: 25 }}>
          {role === 'lecturer' ? 'Assignment Support' : 'Assignment Research Centre'}
        </h2>
        <p style={{ color: 'var(--muted, #64748b)', margin: 0 }}>
          {role === 'lecturer'
            ? 'Create assignments, review student submissions and provide academic feedback.'
            : 'Receive assignments, submit your work and track academic feedback and results.'}
        </p>
      </div>

      {message && <div role="status" style={{ ...panelStyle, color: '#15803d' }}>{message}</div>}
      {error && <div role="alert" style={{ ...panelStyle, color: '#dc2626' }}>{error}</div>}

      {role === 'lecturer' && (
        <section style={panelStyle}>
          <h3 style={{ marginTop: 0 }}>Create a new assignment</h3>
          <p style={{ color: 'var(--muted, #64748b)', fontSize: 13 }}>
            Enter the institution, programme and learning-level IDs used by your institution. We will replace these technical fields with authorised selections when we connect the institutional academic catalogue.
          </p>
          <form onSubmit={handleCreate}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              <input style={fieldStyle} placeholder="Institution ID" value={institutionId} onChange={(e) => setInstitutionId(e.target.value)} required />
              <input style={fieldStyle} placeholder="Programme ID" value={programmeId} onChange={(e) => setProgrammeId(e.target.value)} required />
              <input style={fieldStyle} placeholder="Learning level ID" value={levelId} onChange={(e) => setLevelId(e.target.value)} required />
              <input style={fieldStyle} placeholder="Assignment title" value={title} onChange={(e) => setTitle(e.target.value)} required />
              <input style={fieldStyle} placeholder="Subject name" value={subject} onChange={(e) => setSubject(e.target.value)} required />
              <input style={fieldStyle} placeholder="Year of study (optional)" value={year} onChange={(e) => setYear(e.target.value)} />
              <label>Submission deadline
                <input style={{ ...fieldStyle, marginTop: 6 }} type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
              </label>
            </div>
            <textarea style={{ ...fieldStyle, marginTop: 14, minHeight: 130, resize: 'vertical' }} placeholder="Assignment instructions and requirements..." value={instructions} onChange={(e) => setInstructions(e.target.value)} required />
            <label style={{ display: 'flex', gap: 9, alignItems: 'center', margin: '14px 0' }}>
              <input type="checkbox" checked={allowLate} onChange={(e) => setAllowLate(e.target.checked)} />
              Allow late submissions
            </label>
            <button style={buttonStyle} disabled={saving} type="submit">{saving ? 'Saving...' : 'Save assignment draft'}</button>
          </form>
        </section>
      )}

      <section style={panelStyle}>
        <h3 style={{ marginTop: 0 }}>{role === 'lecturer' ? 'Your assignments' : 'Assignments received'}</h3>
        {loading ? <p>Loading assignments...</p> : assignments.length === 0 ? (
          <p style={{ color: 'var(--muted, #64748b)' }}>No assignments available yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {assignments.map((assignment) => (
              <div key={assignment.id} style={{ border: '1px solid var(--border, #e2e8f0)', borderRadius: 10, padding: 15 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                  <div><strong>{assignment.title}</strong><p style={{ margin: '6px 0', color: 'var(--muted, #64748b)' }}>{assignment.subject_name}</p></div>
                  <Status value={assignment.status} />
                </div>
                <p style={{ fontSize: 13 }}>Deadline: {formatDate(assignment.due_at)}</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9 }}>
                  <button style={buttonStyle} type="button" onClick={() => void handleSelectAssignment(assignment)}>
                    {role === 'lecturer' ? 'Manage submissions' : 'View assignment'}
                  </button>
                  {role === 'lecturer' && assignment.status === 'draft' && (
                    <button style={{ ...buttonStyle, background: '#0d9488' }} type="button" disabled={saving} onClick={() => void handlePublish(assignment.id)}>
                      Publish assignment
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {selectedAssignment && (
        <section style={panelStyle}>
          <h3>{selectedAssignment.title}</h3>
          <Status value={selectedAssignment.status} />
          <p style={{ whiteSpace: 'pre-wrap' }}>{selectedAssignment.instructions}</p>
          <p><strong>Deadline:</strong> {formatDate(selectedAssignment.due_at)}</p>

          {role === 'student' && (
            <>
              <form onSubmit={handleSubmit}>
                <h4>Submit your assignment</h4>
                <textarea style={{ ...fieldStyle, minHeight: 180, resize: 'vertical' }} placeholder="You may enter your completed work here..." value={submissionText} onChange={(e) => setSubmissionText(e.target.value)} />
                <div style={{ margin: '12px 0' }}>
                  <label>Attach PDF, DOC or DOCX (maximum 10 MB)
                    <input
                      id="assignment-submission-file"
                      style={{ display: 'block', marginTop: 8 }}
                      type="file"
                      accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                  {file && <p style={{ fontSize: 13 }}>{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</p>}
                  <p style={{ color: 'var(--muted, #64748b)', fontSize: 12 }}>Maximum file size: {(MAX_ASSIGNMENT_FILE_SIZE / 1024 / 1024).toFixed(0)} MB. Files are stored privately.</p>
                </div>
                <button style={buttonStyle} type="submit" disabled={saving}>
                  {saving ? 'Uploading and submitting...' : 'Submit assignment'}
                </button>
              </form>

              <div style={{ marginTop: 24 }}>
                <h4>Your submission history</h4>
                {selectedAssignmentSubmissions.length === 0 ? <p>No submissions for this assignment yet.</p> : (
                  <div style={{ display: 'grid', gap: 10 }}>
                    {selectedAssignmentSubmissions.map((submission) => {
                      const submissionReviews = reviews.filter((review) => review.submission_id === submission.id);
                      return (
                        <div key={submission.id} style={{ border: '1px solid var(--border, #e2e8f0)', borderRadius: 9, padding: 13 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                            <strong>Attempt {submission.attempt_number}</strong>
                            <Status value={submission.status} />
                          </div>
                          <p style={{ fontSize: 13 }}>Submitted: {formatDate(submission.submitted_at)}</p>
                          {submission.file_path && <p>{submission.original_filename}</p>}
                          {submissionReviews.map((review) => (
                            <div key={review.id} style={{ background: 'var(--surface-secondary, #f1f5f9)', borderRadius: 8, padding: 12, marginTop: 10 }}>
                              <strong>{review.score !== null && review.max_score !== null ? `Grade: ${review.score} / ${review.max_score}` : 'Lecturer feedback'}</strong>
                              {review.feedback && <p style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{review.feedback}</p>}
                              <p style={{ fontSize: 12, color: 'var(--muted, #64748b)' }}>Released: {formatDate(review.released_at)}</p>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {role === 'lecturer' && (
            <>
              <h4>Student submissions</h4>
              {submissions.length === 0 ? <p>No submissions received yet.</p> : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {submissions.map((submission) => (
                    <div key={submission.id} style={{ border: '1px solid var(--border, #e2e8f0)', padding: 13, borderRadius: 9 }}>
                      <strong>Student: {submission.student_id}</strong>
                      <p>Attempt {submission.attempt_number}</p>
                      <Status value={submission.status} />
                      <p style={{ fontSize: 13 }}>Submitted: {formatDate(submission.submitted_at)}</p>
                      {submission.original_filename && <p>Document: {submission.original_filename}</p>}
                      {submission.file_path && (
                        <button type="button" style={{ ...buttonStyle, marginRight: 8 }} disabled={downloadLoading === submission.id} onClick={() => void openSubmissionFile(submission)}>
                          {downloadLoading === submission.id ? 'Preparing download...' : 'Download submission'}
                        </button>
                      )}
                      <button style={buttonStyle} type="button" onClick={() => { setSelectedSubmission(submission); setScore(''); setFeedback(''); }}>
                        Mark submission
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {selectedSubmission && (
                <form onSubmit={handleGrade} style={{ marginTop: 20 }}>
                  <h4>Mark student submission</h4>
                  <div style={{ background: 'var(--surface-secondary, #f1f5f9)', borderRadius: 9, padding: 14, whiteSpace: 'pre-wrap' }}>
                    {selectedSubmission.submitted_text || 'No written submission text. Download the attached document to review it.'}
                  </div>
                  {selectedSubmission.file_path && <p>Use “Download submission” above to review the attached document before grading.</p>}
                  <input style={{ ...fieldStyle, marginTop: 12 }} type="number" min="0" step="0.01" placeholder="Student score" value={score} onChange={(e) => setScore(e.target.value)} required />
                  <input style={{ ...fieldStyle, marginTop: 10 }} type="number" min="0.01" step="0.01" placeholder="Maximum score" value={maxScore} onChange={(e) => setMaxScore(e.target.value)} required />
                  <textarea style={{ ...fieldStyle, marginTop: 10, minHeight: 110 }} placeholder="Feedback for the student..." value={feedback} onChange={(e) => setFeedback(e.target.value)} />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
                    <button style={buttonStyle} type="submit" disabled={saving}>{saving ? 'Releasing...' : 'Release grade'}</button>
                    <button style={{ ...buttonStyle, background: '#ea580c' }} type="button" disabled={saving || !feedback.trim()} onClick={() => void handleReturn()}>
                      Return for corrections
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
