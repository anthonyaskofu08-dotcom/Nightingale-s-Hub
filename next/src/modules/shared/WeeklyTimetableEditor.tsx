import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, EmptyState } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import type { Portal } from '../../data/models';
import './WeeklyTimetableEditor.css';
import { validateTimetableGrid } from './timetableGrid';

type Period = { start: string; end: string };
type Entry = { dayIndex: number; periodIndex: number; span: number; title: string; classGroup: string; unitOfferingId: string | null };
type Timetable = {
  id: string; institution_id: string; programme_id: string; academic_term_id: string;
  title: string; days: string[]; periods: Period[]; entries: Entry[]; status: 'draft'|'published'|'archived';
  published_at: string | null; created_by: string;
  programmes?: { name: string } | null;
  institution_academic_terms?: { academic_year: string; semester: string } | null;
};
type Programme = { programme_id: string; programmes: { name: string } };
type Term = { id: string; academic_year: string; semester: string };
type Offering = { id: string; programme_id: string; academic_term_id: string; class_name: string | null; academic_units: { code: string; name: string } };

const DEFAULT_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const DEFAULT_PERIODS: Period[] = [
  { start: '08:00', end: '09:00' }, { start: '09:00', end: '10:00' },
  { start: '10:30', end: '11:30' }, { start: '11:30', end: '12:30' },
  { start: '13:30', end: '14:30' }, { start: '14:30', end: '15:30' },
];
function blankTimetable(): Pick<Timetable, 'title'|'days'|'periods'|'entries'> {
  return { title: 'Department timetable', days: [...DEFAULT_DAYS], periods: DEFAULT_PERIODS.map((item) => ({ ...item })), entries: [] };
}
function safeArray<T>(value: unknown, fallback: T[]): T[] {
  return Array.isArray(value) ? value as T[] : fallback;
}
function formatTerm(term?: { academic_year: string; semester: string } | null) {
  return term ? term.academic_year + ' · ' + term.semester : '';
}

export default function WeeklyTimetableEditor({ role, institutionId }: { role: Portal; institutionId?: string }) {
  const [institution, setInstitution] = useState<{ id: string; name: string } | null>(null);
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [timetables, setTimetables] = useState<Timetable[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedProgramme, setSelectedProgramme] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('');
  const [draft, setDraft] = useState(blankTimetable);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const [isSchoolAdmin, setIsSchoolAdmin] = useState(false);
  const [publishableProgrammes, setPublishableProgrammes] = useState<string[]>([]);
  const [editableProgrammes, setEditableProgrammes] = useState<string[]>([]);
  const [isInstitutionWideReader, setIsInstitutionWideReader] = useState(false);

  const selectedOfferingOptions = useMemo(
    () => offerings.filter((item) => item.programme_id === selectedProgramme && item.academic_term_id === selectedTerm),
    [offerings, selectedProgramme, selectedTerm],
  );

  const reload = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      let targetInstitution = institutionId ?? '';
      if (!targetInstitution) {
        const { data: roles, error: roleError } = await client.from('role_assignments')
          .select('institution_id').eq('user_id', auth.user?.id ?? '').eq('status', 'active').not('institution_id', 'is', null);
        if (roleError) throw roleError;
        const ids = [...new Set((roles ?? []).map((row) => row.institution_id).filter(Boolean))] as string[];
        if (ids.length === 1) targetInstitution = ids[0];
      }
      if (!targetInstitution) {
        setInstitution(null); setTimetables([]); setProgrammes([]); setTerms([]); setOfferings([]); setSelectedId('');
        setIsSchoolAdmin(false); setPublishableProgrammes([]); setEditableProgrammes([]); setIsInstitutionWideReader(false);
        return;
      }
      const [institutionResult, programmeResult, termResult, offeringResult, timetableResult, permissionResult, appointmentResult, allocationResult, enrolmentResult] = await Promise.all([
        client.from('institutions').select('id,name').eq('id', targetInstitution).maybeSingle(),
        client.from('institution_programme_offerings').select('programme_id,programmes(name)').eq('institution_id', targetInstitution).eq('status', 'active'),
        client.from('institution_academic_terms').select('id,academic_year,semester').eq('institution_id', targetInstitution).order('starts_on', { ascending: false }),
        client.from('institution_unit_offerings').select('id,programme_id,academic_term_id,class_name,academic_units(code,name)').eq('institution_id', targetInstitution).eq('status', 'active'),
        client.from('institution_weekly_timetables').select('id,institution_id,programme_id,academic_term_id,title,days,periods,entries,status,published_at,created_by,programmes(name),institution_academic_terms(academic_year,semester)').eq('institution_id', targetInstitution).order('updated_at', { ascending: false }),
        client.from('role_assignments').select('role').eq('user_id', auth.user?.id ?? '').eq('institution_id', targetInstitution).eq('status', 'active'),
        client.from('institution_staff_access').select('access_profile,programme_id').eq('user_id', auth.user?.id ?? '').eq('institution_id', targetInstitution).eq('status', 'active'),
        client.from('lecturer_unit_allocations').select('unit_offering_id,institution_unit_offerings(programme_id)').eq('institution_id', targetInstitution).eq('lecturer_id', auth.user?.id ?? '').eq('status', 'active'),
        client.from('student_unit_enrolments').select('unit_offering_id,institution_unit_offerings(programme_id)').eq('institution_id', targetInstitution).eq('student_id', auth.user?.id ?? '').eq('status', 'enrolled'),
      ]);
      if (institutionResult.error) throw institutionResult.error;
      if (programmeResult.error) throw programmeResult.error;
      if (termResult.error) throw termResult.error;
      if (offeringResult.error) throw offeringResult.error;
      if (timetableResult.error) throw timetableResult.error;
      if (permissionResult.error) throw permissionResult.error;
      if (appointmentResult.error) throw appointmentResult.error;
      if (allocationResult.error) throw allocationResult.error;
      if (enrolmentResult.error) throw enrolmentResult.error;
      const isAdmin = (permissionResult.data ?? []).some((row) => row.role === 'institution_admin');
      const profiles = appointmentResult.data ?? [];
      const hodIds = profiles.filter((row) => row.access_profile === 'head_of_department').map((row) => row.programme_id).filter((id): id is string => Boolean(id));
      const isWideReader = role === 'global_admin' || profiles.some((row) => row.access_profile === 'principal' || row.access_profile === 'deputy_principal');
      const linkedProgrammeIds = (rows: { institution_unit_offerings: { programme_id: string } | { programme_id: string }[] | null }[]) => rows.flatMap((row) => {
        const linked = row.institution_unit_offerings;
        return Array.isArray(linked) ? linked.map((item) => item.programme_id) : linked?.programme_id ? [linked.programme_id] : [];
      });
      const allocatedIds = linkedProgrammeIds((allocationResult.data ?? []) as unknown as { institution_unit_offerings: { programme_id: string } | { programme_id: string }[] | null }[]);
      const enrolledIds = linkedProgrammeIds((enrolmentResult.data ?? []) as unknown as { institution_unit_offerings: { programme_id: string } | { programme_id: string }[] | null }[]);
      const allProgrammes = (programmeResult.data ?? []) as unknown as Programme[];
      const visibleIds = isAdmin || isWideReader ? allProgrammes.map((item) => item.programme_id)
        : role === 'student' ? enrolledIds : hodIds.length ? hodIds : allocatedIds;
      const uniqueVisibleIds = [...new Set(visibleIds)];
      const visibleProgrammes = allProgrammes.filter((item) => uniqueVisibleIds.includes(item.programme_id));
      setIsSchoolAdmin(isAdmin);
      setIsInstitutionWideReader(isWideReader);
      setPublishableProgrammes(hodIds);
      setEditableProgrammes(isAdmin ? allProgrammes.map((item) => item.programme_id) : [...new Set([...hodIds, ...allocatedIds])]);
      setInstitution(institutionResult.data as { id: string; name: string } | null);
      setProgrammes(visibleProgrammes);
      setTerms((termResult.data ?? []) as Term[]);
      setOfferings((offeringResult.data ?? []) as unknown as Offering[]);
      const rows = (timetableResult.data ?? []).map((row) => ({
        ...row, days: safeArray<string>(row.days, DEFAULT_DAYS),
        periods: safeArray<Period>(row.periods, []), entries: safeArray<Entry>(row.entries, []),
      })) as unknown as Timetable[];
      setTimetables(rows);
      setSelectedId((current) => current || rows[0]?.id || '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Timetables could not be loaded.');
    } finally { setLoading(false); }
  }, [institutionId]);

  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    if (!selectedId) return;
    const item = timetables.find((row) => row.id === selectedId);
    if (!item) return;
    setSelectedProgramme(item.programme_id);
    setSelectedTerm(item.academic_term_id);
    setDraft({ title: item.title, days: [...item.days], periods: item.periods.map((period) => ({ ...period })), entries: item.entries.map((entry) => ({ ...entry })) });
    setEditing(false);
  }, [selectedId, timetables]);

  function updateDraft(patch: Partial<typeof draft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }
  function updateEntry(dayIndex: number, periodIndex: number, patch: Partial<Entry>) {
    setDraft((current) => {
      const existing = current.entries.find((entry) => entry.dayIndex === dayIndex && entry.periodIndex === periodIndex);
      const entries = existing
        ? current.entries.map((entry) => entry === existing ? { ...entry, ...patch } : entry)
        : [...current.entries, { dayIndex, periodIndex, span: 1, title: '', classGroup: '', unitOfferingId: null, ...patch }];
      return { ...current, entries: entries.filter((entry) => entry.title.trim() || entry.classGroup.trim() || entry.unitOfferingId) };
    });
  }
  function addDay() {
    if (draft.days.length < 7) updateDraft({ days: [...draft.days, 'Day ' + (draft.days.length + 1)] });
  }
  function removeDay(index: number) {
    updateDraft({
      days: draft.days.filter((_, i) => i !== index),
      entries: draft.entries.filter((entry) => entry.dayIndex !== index).map((entry) => ({ ...entry, dayIndex: entry.dayIndex > index ? entry.dayIndex - 1 : entry.dayIndex })),
    });
  }
  function addPeriod() {
    if (draft.periods.length >= 16) return;
    const last = draft.periods[draft.periods.length - 1];
    const [hour, minute] = (last?.end ?? '08:00').split(':').map(Number);
    const startMinutes = hour * 60 + minute + 10;
    const endMinutes = Math.min(startMinutes + 60, 23 * 60 + 59);
    const toTime = (value: number) => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');
    updateDraft({ periods: [...draft.periods, { start: toTime(startMinutes), end: toTime(endMinutes) }] });
  }
  function removePeriod(index: number) {
    updateDraft({
      periods: draft.periods.filter((_, i) => i !== index),
      entries: draft.entries.filter((entry) => entry.periodIndex + entry.span <= index || entry.periodIndex > index)
        .map((entry) => ({ ...entry, periodIndex: entry.periodIndex > index ? entry.periodIndex - 1 : entry.periodIndex })),
    });
  }

  async function saveDraft() {
    setBusy(true); setError(''); setNotice('');
    try {
      if (!institution?.id || !selectedProgramme || !selectedTerm) throw new Error('Choose a programme and academic term.');
      const validationError = validateTimetableGrid(draft.days, draft.periods, draft.entries);
      if (validationError) throw new Error(validationError);
      const result = await requireSupabase().rpc('save_institution_weekly_timetable_draft', {
        p_timetable_id: selectedId || null, p_institution_id: institution.id,
        p_programme_id: selectedProgramme, p_academic_term_id: selectedTerm,
        p_title: draft.title, p_days: draft.days, p_periods: draft.periods, p_entries: draft.entries,
      });
      if (result.error) throw result.error;
      const savedId = String(result.data);
      setNotice('Draft saved.'); setSelectedId(savedId); await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Draft could not be saved.');
    } finally { setBusy(false); }
  }

  async function publish() {
    if (!selectedId) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: publishError } = await requireSupabase().rpc('publish_institution_weekly_timetable', { p_timetable_id: selectedId });
      if (publishError) throw publishError;
      setNotice('Timetable published.'); await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Timetable could not be published.');
    } finally { setBusy(false); }
  }

  const selected = timetables.find((item) => item.id === selectedId);
  const canStart = (role === 'admin' || role === 'lecturer') && Boolean(institution?.id) && (isSchoolAdmin || editableProgrammes.length > 0);
  const canEdit = editing && (selected?.status === 'draft' || !selectedId) && (isSchoolAdmin || editableProgrammes.includes(selectedProgramme));
  const canPublish = Boolean(selectedId && selected?.status === 'draft' && (isSchoolAdmin || publishableProgrammes.includes(selected.programme_id)));

  return <Card>
    <div className="section-heading timetable-section-heading">
      <div><h2>Weekly timetable</h2><p className="muted">Days run down the page. Time intervals run across the top.</p></div>
      <div className="button-row">
        <Button onClick={() => window.print()} variant="secondary" disabled={!selected}>Print A4</Button>
        {canStart && <Button onClick={() => {
          setSelectedId(''); setSelectedProgramme(''); setSelectedTerm('');
          setDraft(blankTimetable()); setEditing(true);
        }} variant="primary">Create timetable</Button>}
      </div>
    </div>
    {error && <p className="identity-error" role="alert">{error}</p>}
    {notice && <p className="identity-success" role="status">{notice}</p>}
    {loading ? <p role="status">Loading weekly timetable…</p> : !institution ? (
      <EmptyState title="Choose an institution">An institution must be selected before a weekly timetable can be displayed.</EmptyState>
    ) : <>
      <div className="timetable-toolbar">
        <label className="field-label">Timetable
          <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
            <option value="">New timetable</option>
            {timetables.map((item) => <option key={item.id} value={item.id}>{item.title + ' · ' + (item.programmes?.name ?? '') + ' · ' + item.status}</option>)}
          </select>
        </label>
        <label className="field-label">Department / programme
          <select value={selectedProgramme} onChange={(event) => { setSelectedProgramme(event.target.value); setSelectedId(''); setDraft(blankTimetable()); setEditing(true); }}>
            <option value="">Choose programme</option>
            {programmes.map((item) => <option key={item.programme_id} value={item.programme_id}>{item.programmes.name}</option>)}
          </select>
        </label>
        <label className="field-label">Academic year / semester
          <select value={selectedTerm} onChange={(event) => { setSelectedTerm(event.target.value); setSelectedId(''); setDraft(blankTimetable()); setEditing(true); }}>
            <option value="">Choose term</option>
            {terms.map((item) => <option key={item.id} value={item.id}>{item.academic_year + ' · ' + item.semester}</option>)}
          </select>
        </label>
      </div>
      {selected && <div className="timetable-meta"><strong>{selected.title}</strong><span>{selected.programmes?.name} · {formatTerm(selected.institution_academic_terms)}</span><span>{selected.status === 'published' ? 'Published ' + (selected.published_at ? new Date(selected.published_at).toLocaleDateString() : '') : 'Draft'}</span></div>}
      {!selected && canStart && editing && <label className="field-label timetable-title">Timetable title
        <input value={draft.title} maxLength={160} onChange={(event) => updateDraft({ title: event.target.value })}/>
      </label>}
      {!selected && !canStart && timetables.length === 0 && <EmptyState title="No published timetable">Your programme timetable will appear here after it is published.</EmptyState>}
      {selected && selected.status !== 'published' && role === 'student' && <EmptyState title="No published timetable">This timetable has not been published.</EmptyState>}
      {(selected || (canStart && editing && selectedProgramme && selectedTerm)) && <>
        <div className="timetable-actions">
          {selected?.status === 'draft' && !editing && canStart && <Button onClick={() => setEditing(true)} variant="secondary">Edit draft</Button>}
          {canEdit && <>
            <Button onClick={addDay} variant="secondary" disabled={draft.days.length >= 7}>Add day</Button>
            <Button onClick={addPeriod} variant="secondary" disabled={draft.periods.length >= 16}>Add time interval</Button>
            <Button onClick={() => void saveDraft()} variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Save draft'}</Button>
          </>}
          {canPublish && <Button onClick={() => void publish()} disabled={busy} variant="primary">Publish timetable</Button>}
        </div>
        <div className="timetable-print-area">
          <header className="timetable-print-header">
            <h1>{institution.name}</h1>
            <h2>{selected?.programmes?.name ?? programmes.find((item) => item.programme_id === selectedProgramme)?.programmes.name ?? 'Department'}</h2>
            <p>{formatTerm(selected?.institution_academic_terms ?? terms.find((item) => item.id === selectedTerm) ?? null)}</p>
            <p>Publication date: {selected?.published_at ? new Date(selected.published_at).toLocaleDateString() : 'Not yet published'}</p>
          </header>
          {canEdit && <label className="field-label timetable-title">Timetable title
            <input value={draft.title} maxLength={160} onChange={(event) => updateDraft({ title: event.target.value })}/>
          </label>}
          <div className="timetable-grid-wrap">
            <table className="timetable-grid">
              <thead><tr><th>Day</th>{draft.periods.map((period, index) => <th key={index}>
                {canEdit ? <div className="timetable-period-edit">
                  <input aria-label={'Interval ' + (index + 1) + ' starts'} type="time" value={period.start} onChange={(event) => updateDraft({ periods: draft.periods.map((item, i) => i === index ? { ...item, start: event.target.value } : item) })}/>
                  <span>–</span>
                  <input aria-label={'Interval ' + (index + 1) + ' ends'} type="time" value={period.end} onChange={(event) => updateDraft({ periods: draft.periods.map((item, i) => i === index ? { ...item, end: event.target.value } : item) })}/>
                  {draft.periods.length > 1 && <button type="button" className="timetable-remove" onClick={() => removePeriod(index)} aria-label="Remove interval">×</button>}
                </div> : <>{period.start}–{period.end}</>}
              </th>)}</tr></thead>
              <tbody>{draft.days.map((day, dayIndex) => <tr key={dayIndex}>
                <th>{canEdit ? <div className="timetable-day-edit"><input aria-label="Day name" value={day} maxLength={24} onChange={(event) => updateDraft({ days: draft.days.map((item, i) => i === dayIndex ? event.target.value : item) })}/>{draft.days.length > 1 && <button type="button" className="timetable-remove" onClick={() => removeDay(dayIndex)} aria-label="Remove day">×</button>}</div> : day}</th>
                {draft.periods.map((period, periodIndex) => {
                  const covering = draft.entries.find((entry) => entry.dayIndex === dayIndex && entry.periodIndex <= periodIndex && entry.periodIndex + entry.span > periodIndex);
                  if (covering && covering.periodIndex !== periodIndex) return null;
                  const entry = draft.entries.find((item) => item.dayIndex === dayIndex && item.periodIndex === periodIndex);
                  const span = entry?.span ?? 1;
                  const offering = selectedOfferingOptions.find((item) => item.id === entry?.unitOfferingId);
                  return <td key={periodIndex} colSpan={span}>
                    {canEdit ? <div className="timetable-cell-edit">
                      <input aria-label="Session or subject" value={entry?.title ?? ''} placeholder="Add session" maxLength={160} onChange={(event) => updateEntry(dayIndex, periodIndex, { title: event.target.value })}/>
                      <input aria-label="Class or group" value={entry?.classGroup ?? ''} placeholder="Class / group" maxLength={100} onChange={(event) => updateEntry(dayIndex, periodIndex, { classGroup: event.target.value })}/>
                      <select aria-label="Unit offering" value={entry?.unitOfferingId ?? ''} onChange={(event) => updateEntry(dayIndex, periodIndex, { unitOfferingId: event.target.value || null })}>
                        <option value="">No unit selected</option>
                        {selectedOfferingOptions.map((item) => <option key={item.id} value={item.id}>{item.academic_units.code + ' · ' + item.academic_units.name + (item.class_name ? ' · ' + item.class_name : '')}</option>)}
                      </select>
                      <label className="timetable-span-label">Merge intervals
                        <select value={span} onChange={(event) => updateEntry(dayIndex, periodIndex, { span: Number(event.target.value) })}>
                          {Array.from({ length: draft.periods.length - periodIndex }, (_, i) => i + 1).map((value) => <option key={value} value={value}>{value}</option>)}
                        </select>
                      </label>
                      <div className="timetable-cell-content timetable-print-cell">
                        <strong>{entry?.title || offering?.academic_units.name || '—'}</strong>
                        {entry?.classGroup && <small>{entry.classGroup}</small>}
                        {offering && <small>{offering.academic_units.code}</small>}
                      </div>
                    </div> : <div className="timetable-cell-content">
                      <strong>{entry?.title || offering?.academic_units.name || '—'}</strong>
                      {entry?.classGroup && <small>{entry.classGroup}</small>}
                      {offering && <small>{offering.academic_units.code}</small>}
                    </div>}
                  </td>;
                })}
              </tr>)}</tbody>
            </table>
          </div>
        </div>
      </>}
      {canEdit && <div className="timetable-actions"><Button onClick={addDay} variant="secondary" disabled={draft.days.length >= 7}>Add day</Button><Button onClick={addPeriod} variant="secondary" disabled={draft.periods.length >= 16}>Add time interval</Button><Button onClick={() => void saveDraft()} variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Save draft'}</Button></div>}
      {timetables.length === 0 && !editing && <EmptyState title="No timetable available">A published timetable will appear here.</EmptyState>}
    </>}
  </Card>;
}
