import { useCallback, useEffect, useState } from 'react';
import { Button, Card } from '../../components/ui/Primitives';
import {
  loadInstitutionGradingSettings,
  saveInstitutionGradingScheme,
  type InstitutionGradingScheme,
} from '../../services/supabase/institutionGrading';

type GradeRow = {
  grade: 'A' | 'B' | 'C' | 'D';
  classification: string;
  minimum: string;
  maximum: string;
  outcome: 'pass' | 'fail';
};

const DEFAULT_GRADES: GradeRow[] = [
  { grade: 'A', classification: 'Distinction', minimum: '75', maximum: '100', outcome: 'pass' },
  { grade: 'B', classification: 'Credit', minimum: '65', maximum: '74', outcome: 'pass' },
  { grade: 'C', classification: 'Pass', minimum: '50', maximum: '64', outcome: 'pass' },
  { grade: 'D', classification: 'Fail', minimum: '0', maximum: '49', outcome: 'fail' },
];

const today = () => new Date().toISOString().slice(0, 10);

export default function InstitutionGradingSettings({ institutionId }: { institutionId: string }) {
  const [scheme, setScheme] = useState<InstitutionGradingScheme | null>(null);
  const [grades, setGrades] = useState<GradeRow[]>(DEFAULT_GRADES.map((row) => ({ ...row })));
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const reload = useCallback(async () => {
    if (!institutionId) { setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      const result = await loadInstitutionGradingSettings(institutionId);
      const current = result.schemes
        .filter((item) => item.programme_id === null && item.learning_level_id === null)
        .sort((a, b) => b.version - a.version)[0] ?? null;
      setScheme(current);
      if (current) {
        const saved = [...current.institution_grading_bands].sort((a, b) => a.sort_order - b.sort_order);
        if (saved.length === 4) {
          const byGrade = new Map(saved.map((row) => [row.grade_label, row]));
          setGrades(DEFAULT_GRADES.map((base) => {
            const row = byGrade.get(base.grade);
            return row ? {
              grade: base.grade,
              classification: row.classification || base.classification,
              minimum: String(row.minimum_percentage),
              maximum: String(row.maximum_percentage),
              outcome: base.grade === 'D' ? 'fail' : 'pass',
            } : { ...base };
          }));
        } else {
          setGrades(DEFAULT_GRADES.map((row) => ({ ...row })));
        }
      } else {
        setGrades(DEFAULT_GRADES.map((row) => ({ ...row })));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The grading scale could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [institutionId]);

  useEffect(() => { void reload(); }, [reload]);

  const update = (index: number, field: 'classification' | 'minimum' | 'maximum', value: string) => {
    setGrades((current) => current.map((row, i) => i === index ? { ...row, [field]: value } : row));
  };

  const save = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (grades.length !== 4 || grades.some((row, index) => row.grade !== DEFAULT_GRADES[index].grade)) {
        throw new Error('The grading scale must contain exactly grades A, B, C and D.');
      }
      const parsed = grades.map((row) => ({
        ...row,
        minimum: Number(row.minimum),
        maximum: Number(row.maximum),
      }));
      if (parsed.some((row) => !row.classification.trim()
        || !Number.isInteger(row.minimum) || !Number.isInteger(row.maximum)
        || row.minimum < 0 || row.maximum > 100 || row.minimum > row.maximum)) {
        throw new Error('Enter a classification and valid whole-number percentage boundaries for every grade.');
      }
      const ascending = [...parsed].sort((a, b) => a.minimum - b.minimum);
      if (ascending[0].minimum !== 0 || ascending[ascending.length - 1].maximum !== 100) {
        throw new Error('The four grades must cover the full range from 0% to 100%.');
      }
      for (let i = 1; i < ascending.length; i += 1) {
        if (ascending[i].minimum !== ascending[i - 1].maximum + 1) {
          throw new Error('Grade ranges must have no gaps or overlaps. Each next minimum must be one mark above the previous maximum.');
        }
      }
      if (parsed[0].maximum !== 100 || parsed[1].maximum >= parsed[0].minimum
        || parsed[2].maximum >= parsed[1].minimum || parsed[3].maximum >= parsed[2].minimum) {
        throw new Error('Set the A, B, C and D ranges in descending grade order.');
      }
      await saveInstitutionGradingScheme({
        institutionId,
        schemeName: 'Institution-wide grading scale',
        roundingMode: 'whole_number',
        effectiveFrom: today(),
        bands: parsed.map((row, index) => ({
          minimum_percentage: row.minimum,
          maximum_percentage: row.maximum,
          grade_label: row.grade,
          classification: row.classification.trim(),
          outcome: row.outcome,
          sort_order: index,
        })),
      });
      setMessage('Institution-wide grading scale saved.');
      setEditing(false);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The grading scale could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return <section className="institution-grading-settings">
    <div className="section-heading">
      <div>
        <h2>Institution grading scale</h2>
        <p className="muted">One grading scale applies across the entire institution.</p>
      </div>
      {!editing && <Button variant="primary" onClick={() => { setEditing(true); setMessage(''); }} disabled={loading || busy}>
        {scheme ? 'Edit grading scale' : 'Set grading scale'}
      </Button>}
    </div>
    {error && <p className="identity-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {loading ? <Card><p role="status">Loading grading scale…</p></Card> : <Card>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Grade</th><th>Classification</th><th>Lowest percentage</th><th>Highest percentage</th></tr></thead>
          <tbody>
            {grades.map((row, index) => <tr key={row.grade}>
              <td><b>{row.grade}</b></td>
              <td>{editing
                ? <input aria-label={`Grade ${row.grade} classification`} value={row.classification} onChange={(event) => update(index, 'classification', event.target.value)} maxLength={60} required />
                : row.classification}</td>
              <td>{editing
                ? <input aria-label={`Grade ${row.grade} lowest percentage`} type="number" min="0" max="100" step="1" value={row.minimum} onChange={(event) => update(index, 'minimum', event.target.value)} required />
                : `${row.minimum}%`}</td>
              <td>{editing
                ? <input aria-label={`Grade ${row.grade} highest percentage`} type="number" min="0" max="100" step="1" value={row.maximum} onChange={(event) => update(index, 'maximum', event.target.value)} required />
                : `${row.maximum}%`}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {editing && <div className="button-row">
        <Button onClick={() => { setEditing(false); void reload(); }} disabled={busy}>Cancel</Button>
        <Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save grading scale'}</Button>
      </div>}
    </Card>}
  </section>;
}
