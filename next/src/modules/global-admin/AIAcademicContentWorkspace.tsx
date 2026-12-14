import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Question = {
  id: string; prompt: string; question_type: string;
  options: Array<{ label: string; text: string }>;
  correct_answer: unknown; model_answer: string; marking_scheme: Array<{ criterion: string; marks: number; guidance?: string }>;
  explanation: string; subject: string | null; unit_name: string | null; topic: string | null;
  difficulty: string; marks: number; origin: string; generation_provider: string | null;
  review_status: string; created_at: string;
};

export default function AIAcademicContentWorkspace({ onBack }: { onBack: () => void }) {
  const [provider, setProvider] = useState<'openai' | 'gemini'>('openai');
  const [contentType, setContentType] = useState<'notes' | 'questions'>('notes');
  const [subject, setSubject] = useState('');
  const [unit, setUnit] = useState('');
  const [topic, setTopic] = useState('');
  const [programmeLevel, setProgrammeLevel] = useState('Diploma and degree nursing');
  const [count, setCount] = useState(5);
  const [instructions, setInstructions] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [generatedNote, setGeneratedNote] = useState<{ title: string; id: string } | null>(null);
  const [questionText, setQuestionText] = useState('');
  const [savingQuestion, setSavingQuestion] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const result = await requireSupabase().functions.invoke('generate-academic-content', { body: { action: 'list_questions' } });
      if (result.error) throw result.error;
      if (result.data?.error) throw new Error(result.data.error);
      setQuestions(Array.isArray(result.data?.questions) ? result.data.questions as Question[] : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The question bank could not be loaded.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGenerating(true); setError(''); setMessage(''); setGeneratedNote(null);
    try {
      const result = await requireSupabase().functions.invoke('generate-academic-content', {
        body: { action: 'generate', provider, contentType, subject, unit, topic, programmeLevel,
          count: contentType === 'questions' ? count : undefined, instructions },
      });
      if (result.error) {
        const context = (result.error as { context?: { error?: string; message?: string } }).context;
        throw new Error(context?.error || context?.message || result.error.message);
      }
      if (result.data?.error) throw new Error(result.data.error);
      if (contentType === 'notes' && result.data?.resource) {
        setGeneratedNote({ title: result.data.resource.title, id: result.data.resource.id });
      }
      setMessage(result.data?.message || 'Generation completed.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Academic content generation failed.');
    } finally { setGenerating(false); }
  }

  async function addQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (questionText.trim().length < 10) {
      setError('Enter a complete question (at least 10 characters).');
      return;
    }
    setSavingQuestion(true); setError(''); setMessage('');
    try {
      const result = await requireSupabase().functions.invoke('generate-academic-content', {
        body: { action: 'add_question', prompt: questionText.trim() },
      });
      if (result.error) {
        const context = (result.error as { context?: { error?: string; message?: string } }).context;
        throw new Error(context?.error || context?.message || result.error.message);
      }
      if (result.data?.error) throw new Error(result.data.error);
      setMessage(result.data?.message || 'Question added to the central bank.');
      setQuestionText('');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The question could not be saved.');
    } finally { setSavingQuestion(false); }
  }

  async function reviewQuestion(question: Question, status: 'approved' | 'published' | 'rejected') {
    setError(''); setMessage('');
    try {
      const result = await requireSupabase().functions.invoke('generate-academic-content', {
        body: { action: 'review_question', questionId: question.id, status },
      });
      if (result.error) throw result.error;
      if (result.data?.error) throw new Error(result.data.error);
      setMessage('Question review status updated.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Question review could not be saved.');
    }
  }

  return (
    <div className="module-workspace">
      <div className="button-row">
        <Button variant="secondary" onClick={onBack}>Back to Content Management</Button>
        <Button variant="secondary" onClick={() => void reload()} disabled={loading}>Refresh question bank</Button>
      </div>
      <Eyebrow>OPENAI · GOOGLE GEMINI · CENTRAL KNOWLEDGE ENGINE</Eyebrow>
      <h1>AI Content and Assessment Engine</h1>
      <p className="muted">Generate nursing notes, questions, model answers and marking schemes. Generated questions enter the central bank automatically. Notes remain drafts until their checks are complete.</p>
      <Card>
        <h2>Add one question</h2>
        <p className="muted">Enter the question only. Nightingale will identify its type and likely subject, generate a suggested answer and marking scheme, and check for duplicates.</p>
        <form onSubmit={(event) => void addQuestion(event)}>
          <label className="field-label" htmlFor="platform-question-prompt">Question</label>
          <textarea id="platform-question-prompt" className="field-input" rows={4} maxLength={5000}
            value={questionText} onChange={(event) => setQuestionText(event.target.value)}
            placeholder="Type or paste the nursing question here…" required minLength={10} />
          <div className="button-row">
            <Button type="submit" variant="primary" disabled={savingQuestion || questionText.trim().length < 10}>
              {savingQuestion ? 'Saving question…' : 'Save Question'}
            </Button>
          </div>
        </form>
      </Card>
      <Card>
        <h2>Generate academic content</h2>
        <form onSubmit={(event) => void generate(event)}>
          <div className="field-grid">
            <label className="field-label">AI provider
              <select className="field-input" value={provider} onChange={(event) => setProvider(event.target.value as 'openai' | 'gemini')}>
                <option value="openai">OpenAI</option><option value="gemini">Google Gemini</option>
              </select>
            </label>
            <label className="field-label">Content type
              <select className="field-input" value={contentType} onChange={(event) => setContentType(event.target.value as 'notes' | 'questions')}>
                <option value="notes">Nursing notes</option><option value="questions">Questions and marking schemes</option>
              </select>
            </label>
            <label className="field-label">Programme level
              <input className="field-input" value={programmeLevel} maxLength={100} onChange={(event) => setProgrammeLevel(event.target.value)} required />
            </label>
            <label className="field-label">Subject
              <input className="field-input" value={subject} maxLength={160} onChange={(event) => setSubject(event.target.value)} placeholder="e.g. Medical-Surgical Nursing" required />
            </label>
            <label className="field-label">Unit
              <input className="field-input" value={unit} maxLength={160} onChange={(event) => setUnit(event.target.value)} placeholder="e.g. Fundamentals of Nursing" required />
            </label>
            <label className="field-label">Topic
              <input className="field-input" value={topic} maxLength={240} onChange={(event) => setTopic(event.target.value)} placeholder="e.g. Infection prevention and control" required />
            </label>
            {contentType === 'questions' && <label className="field-label">Number of questions (1–20)
              <input className="field-input" type="number" min={1} max={20} value={count} onChange={(event) => setCount(Math.max(1, Math.min(20, Number(event.target.value) || 1)))} />
            </label>}
          </div>
          <label className="field-label">Additional instructions (optional)
            <textarea className="field-input" rows={3} maxLength={2000} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="Specify learning outcomes, examination style or areas to emphasise." />
          </label>
          <div className="button-row"><Button type="submit" variant="primary" disabled={generating}>
            {generating ? 'Generating…' : contentType === 'notes' ? 'Generate nursing notes' : 'Generate questions and marking schemes'}
          </Button></div>
        </form>
        {error && <p role="alert" className="form-error">{error}</p>}
        {message && <p role="status" className="muted">{message}</p>}
        {generatedNote && <div className="identity-success"><b>{generatedNote.title}</b><p>Saved as an unpublished Nursing Catalogue draft. Resource ID: {generatedNote.id}</p></div>}
      </Card>
      <div className="section-heading"><div><Eyebrow>PLATFORM-WIDE QUESTION BANK</Eyebrow><h2>Central Question Bank</h2></div><span className="status-chip">{questions.length} questions</span></div>
      {loading ? <Card>Loading central questions…</Card> : questions.length === 0 ? <Card>No central questions have been collected or generated yet.</Card> : questions.map((question) => (
        <Card key={question.id}>
          <div className="section-heading"><span className="status-chip">{question.review_status}</span><span className="muted"> · {question.origin} · {question.generation_provider || 'platform'} · {question.difficulty} · {question.marks} marks</span></div>
          <h3>{question.prompt}</h3>
          <p className="muted">{[question.subject, question.unit_name, question.topic].filter(Boolean).join(' · ')}</p>
          {question.options?.length > 0 && <ol>{question.options.map((option, index) => <li key={index}>{option.label ? option.label + '. ' : ''}{option.text}</li>)}</ol>}
          {question.correct_answer !== null && question.correct_answer !== undefined && <p><b>Correct answer:</b> {typeof question.correct_answer === 'string' ? question.correct_answer : JSON.stringify(question.correct_answer)}</p>}
          {question.model_answer && <p><b>Model answer:</b> {question.model_answer}</p>}
          {question.marking_scheme?.length > 0 && <div><b>Marking scheme</b><ul>{question.marking_scheme.map((item, index) => <li key={index}>{item.criterion} — {item.marks} marks{item.guidance ? ' (' + item.guidance + ')' : ''}</li>)}</ul></div>}
          {question.explanation && <p><b>Explanation:</b> {question.explanation}</p>}
          <div className="button-row">
            {question.review_status !== 'approved' && question.review_status !== 'published' && <Button variant="secondary" onClick={() => void reviewQuestion(question, 'approved')}>Approve</Button>}
            {question.review_status === 'approved' && <Button variant="primary" onClick={() => void reviewQuestion(question, 'published')}>Publish to central bank</Button>}
            {question.review_status !== 'rejected' && <Button variant="secondary" onClick={() => void reviewQuestion(question, 'rejected')}>Reject</Button>}
          </div>
        </Card>
      ))}
    </div>
  );
}
