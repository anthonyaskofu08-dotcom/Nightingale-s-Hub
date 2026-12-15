import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import InstitutionAssessmentPlanSettings from './InstitutionAssessmentPlanSettings';
import {
  loadInstitutionGradingSettings,
  saveInstitutionGradingScheme,
  type InstitutionGradingScheme,
} from '../../services/supabase/institutionGrading';

type BandDraft = {
  minimum: string;
  maximum: string;
  grade: string;
  classification: string;
  outcome: 'pass' | 'fail';
};
type RoundingMode = 'whole_number' | 'one_decimal' | 'two_decimals';

const blankBand = (): BandDraft => ({
  minimum: '', maximum: '', grade: '', classification: '', outcome: 'fail',
});
const scopeKey = (row: Pick<InstitutionGradingScheme, 'programme_id' | 'learning_level_id'>) =>
  `${row.programme_id ?? 'institution'}:${row.learning_level_id ?? 'all'}`;
const today = () => new Date().toISOString().slice(0, 10);

export default function InstitutionGradingSettings({ institutionId }: { institutionId: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadInstitutionGradingSettings>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<InstitutionGradingScheme | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [schemeName, setSchemeName] = useState('');
  const [programmeId, setProgrammeId] = useState('');
  const [learningLevelId, setLearningLevelId] = useState('');
  const [roundingMode, setRoundingMode] = useState<RoundingMode>('two_decimals');
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const [bands, setBands] = useState<BandDraft[]>([blankBand()]);

  const reload = useCallback(async () => {
    if (!institutionId) { setData(null); setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      const loaded = await loadInstitutionGradingSettings(institutionId);
      setData(loaded);
      if (loaded.schemes.length === 0) setFormOpen(true);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Grading settings could not be loaded.'); }
    finally { setLoading(false); }
  }, [institutionId]);

  useEffect(() => { void reload(); }, [reload]);

  const effectiveSchemeIds = useMemo(() => {
    const effective = new Map<string, string>();
    const rows = [...(data?.schemes ?? [])]
      .filter((scheme) => scheme.effective_from <= today())
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from) || b.version - a.version);
    for (const scheme of rows) {
      const key = scopeKey(scheme);
      if (!effective.has(key)) effective.set(key, scheme.id);
    }
    return new Set(effective.values());
  }, [data]);

  const latestSchemes = useMemo(() => {
    const latest = new Map<string, InstitutionGradingScheme>();
    for (const scheme of [...(data?.schemes ?? [])].sort((a, b) => b.version - a.version)) {
      const key = scopeKey(scheme);
      if (!latest.has(key)) latest.set(key, scheme);
    }
    return [...latest.values()].sort((a, b) => a.scheme_name.localeCompare(b.scheme_name));
  }, [data]);

  const startNew = () => {
    setEditing(null);
    setSchemeName('');
    setProgrammeId('');
    setLearningLevelId('');
    setRoundingMode('two_decimals');
    setEffectiveFrom(today());
    setBands([blankBand()]);
    setFormOpen(true);
    setError('');
    setMessage('');
  };

  const startVersion = (scheme: InstitutionGradingScheme) => {
    setEditing(scheme);
    setSchemeName(scheme.scheme_name);
    setProgrammeId(scheme.programme_id ?? '');
    setLearningLevelId(scheme.learning_level_id ?? '');
    setRoundingMode(scheme.rounding_mode);
    setEffectiveFrom(scheme.effective_from > today() ? scheme.effective_from : today());
    setBands([...scheme.institution_grading_bands]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((band) => ({
        minimum: String(band.minimum_percentage),
        maximum: String(band.maximum_percentage),
        grade: band.grade_label,
        classification: band.classification ?? '',
        outcome: band.outcome,
      })));
    setFormOpen(true);
    setError('');
    setMessage('');
  };

  const updateBand = (index: number, field: keyof BandDraft, value: string) => {
    setBands((current) => current.map((band, i) => i === index ? { ...band, [field]: value } as BandDraft : band));
  };

  const validateBands = () => {
    const parsed = bands.map((band, index) => ({
      minimum: Number(band.minimum),
      maximum: Number(band.maximum),
      grade: band.grade.trim(),
      classification: band.classification.trim(),
      outcome: band.outcome,
      sort_order: index,
    }));
    if (parsed.some((band) => !band.grade || !Number.isFinite(band.minimum) || !Number.isFinite(band.maximum)
      || band.minimum < 0 || band.maximum > 100 || band.maximum < band.minimum
      || Math.abs(band.minimum * 100 - Math.round(band.minimum * 100)) > 0.000001 || Math.abs(band.maximum * 100 - Math.round(band.maximum * 100)) > 0.000001)) {
      throw new Error('Complete every grade band using valid marks from 0 to 100, to two decimal places.');
    }
    parsed.sort((a, b) => a.minimum - b.minimum);
    if (parsed[0]?.minimum !== 0 || parsed[parsed.length - 1]?.maximum !== 100) {
      throw new Error('Grade bands must cover the complete range from 0 to 100.');
    }
    for (let i = 1; i < parsed.length; i += 1) {
      if (Math.abs(parsed[i].minimum - (parsed[i - 1].maximum + 0.01)) > 0.000001) {
        throw new Error('Grade bands must not overlap or leave gaps. Make each next minimum 0.01 above the previous maximum.');
      }
    }
    return parsed.map((band, index) => ({
      minimum_percentage: band.minimum,
      maximum_percentage: band.maximum,
      grade_label: band.grade,
      classification: band.classification,
      outcome: band.outcome,
      sort_order: index,
    }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (!schemeName.trim()) throw new Error('Enter a name for this grading scheme.');
      if (learningLevelId && !programmeId) throw new Error('Choose a programme before choosing a learning level.');
      const rules = validateBands();
      await saveInstitutionGradingScheme({
        institutionId,
        schemeName: schemeName.trim(),
        programmeId: programmeId || null,
        learningLevelId: learningLevelId || null,
        roundingMode,
        effectiveFrom,
        bands: rules,
      });
      setMessage(editing ? 'A new grading scheme version has been saved.' : 'Grading scheme saved.');
      setFormOpen(false);
      setEditing(null);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The grading scheme could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const programmeOptions = data?.programmes ?? [];
  const levelOptions = (data?.levels ?? []).filter((level) => level.programme_id === programmeId);

  return <section className="institution-grading-settings">
    <Eyebrow>INSTITUTION ACADEMIC SETTINGS</Eyebrow>\n    <InstitutionAssessmentPlanSettings institutionId={institutionId} />
    <div className="section-heading">
      <div>
        <h2>Grading system</h2>
        <p className="muted">Set the grading rules used by this institution. Each edit creates a new version and preserves earlier versions.</p>
      </div>
      <Button variant="primary" onClick={startNew} disabled={loading || busy}>Add grading scheme</Button>
    </div>
    {error && <p className="identity-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {loading ? <Card><p role="status">Loading grading settings…</p></Card> : latestSchemes.length === 0 ? (
      <Card><EmptyState title="No grading scheme configured">Create the institution's first grading scheme before publishing academic results.</EmptyState></Card>
    ) : latestSchemes.map((scheme) => {
      const effective = scheme.effective_from <= today();
      const scope = scheme.learning_level_id
        ? `${programmeOptions.find((item) => item.id === scheme.programme_id)?.name ?? 'Programme'} · ${data?.levels.find((item) => item.id === scheme.learning_level_id)?.name ?? 'Learning level'}`
        : scheme.programme_id
          ? programmeOptions.find((item) => item.id === scheme.programme_id)?.name ?? 'Programme'
          : 'All programmes';
      return <Card key={scheme.id}>
        <div className="section-heading">
          <div>
            <h3>{scheme.scheme_name}</h3>
            <p className="muted">{scope} · Version {scheme.version} · Effective {scheme.effective_from}</p>
          </div>
          <span className="status-chip">{effective ? 'Effective' : 'Scheduled'}</span>
        </div>
        <div className="table-wrap"><table>
          <thead><tr><th>Grade</th><th>Mark range</th><th>Classification</th><th>Outcome</th></tr></thead>
          <tbody>{[...scheme.institution_grading_bands].sort((a, b) => a.sort_order - b.sort_order).map((band) =>
            <tr key={band.id}><td>{band.grade_label}</td><td>{band.minimum_percentage}–{band.maximum_percentage}%</td><td>{band.classification || '—'}</td><td>{band.outcome === 'pass' ? 'Pass' : 'Fail'}</td></tr>
          )}</tbody>
        </table></div>
        <div className="button-row">
          <Button onClick={() => startVersion(scheme)} disabled={busy}>Edit grading scheme</Button>
          <span className="muted">Rounding: {scheme.rounding_mode.replace('_', ' ')}</span>
        </div>
      </Card>;
    })}
    {formOpen && <Card>
      <div className="section-heading">
        <div><h3>{editing ? `Create version ${editing.version + 1}` : 'Configure grading scheme'}</h3><p className="muted">Enter the exact grading scale used by the school. Nightingale's Hub does not impose default grade boundaries.</p></div>
        <Button type="button" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</Button>
      </div>
      <form onSubmit={(event) => void submit(event)}>
        <label className="field-label">Scheme name<input value={schemeName} onChange={(event) => setSchemeName(event.target.value)} maxLength={100} required placeholder="e.g. Diploma in Nursing grading" /></label>
        <label className="field-label">Applies to programme<select value={programmeId} onChange={(event) => { setProgrammeId(event.target.value); setLearningLevelId(''); }}><option value="">All programmes</option>{programmeOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {programmeId && <label className="field-label">Learning level (optional)<select value={learningLevelId} onChange={(event) => setLearningLevelId(event.target.value)}><option value="">All levels in this programme</option>{levelOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        <div className="grid two">
          <label className="field-label">Rounding rule<select value={roundingMode} onChange={(event) => setRoundingMode(event.target.value as RoundingMode)}><option value="whole_number">Nearest whole number</option><option value="one_decimal">One decimal place</option><option value="two_decimals">Two decimal places</option></select></label>
          <label className="field-label">Effective from<input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} required /></label>
        </div>
        <div className="section-heading"><h4>Grade bands</h4><Button type="button" onClick={() => setBands((current) => [...current, blankBand()])} disabled={busy}>Add grade band</Button></div>
        {bands.map((band, index) => <div className="panel" key={index}>
          <div className="grid two">
            <label className="field-label">Grade label<input value={band.grade} onChange={(event) => updateBand(index, 'grade', event.target.value)} required maxLength={20} placeholder="e.g. A" /></label>
            <label className="field-label">Classification<input value={band.classification} onChange={(event) => updateBand(index, 'classification', event.target.value)} maxLength={60} placeholder="e.g. Distinction" /></label>
            <label className="field-label">Minimum percentage<input type="number" value={band.minimum} onChange={(event) => updateBand(index, 'minimum', event.target.value)} min="0" max="100" step="0.01" required /></label>
            <label className="field-label">Maximum percentage<input type="number" value={band.maximum} onChange={(event) => updateBand(index, 'maximum', event.target.value)} min="0" max="100" step="0.01" required /></label>
          </div>
          <div className="button-row">
            <label className="field-label">Result outcome<select value={band.outcome} onChange={(event) => updateBand(index, 'outcome', event.target.value)}><option value="pass">Pass</option><option value="fail">Fail</option></select></label>
            <Button type="button" disabled={busy || bands.length === 1} onClick={() => setBands((current) => current.filter((_, i) => i !== index))}>Remove band</Button>
          </div>
        </div>)}
        <p className="muted">Bands must cover 0–100%, without overlaps or gaps. A saved version is retained permanently; later edits create another version.</p>
        <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Save grading scheme'}</Button>
      </form>
    </Card>}
    {data?.schemes && data.schemes.length > latestSchemes.length && <Card>
      <h3>Previous versions</h3>
      {data.schemes.filter((scheme) => !latestSchemes.some((latest) => latest.id === scheme.id)).map((scheme) =>
        <div className="list-row" key={scheme.id}><div><b>{scheme.scheme_name} · Version {scheme.version}</b><small>Effective from {scheme.effective_from} · Saved {new Date(scheme.created_at).toLocaleDateString()}</small></div><span className="status-chip">{effectiveSchemeIds.has(scheme.id) ? "Effective" : "Historical version"}</span></div>
      )}
    </Card>}
  </section>;
}
