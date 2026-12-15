import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { getInstitutionAdminInstitutions } from '../../services/identity/auth';
import { requireSupabase } from '../../services/supabase/client';

type Institution = { id: string; name: string };
type HostelBlock = { id: string; institution_id: string; block_name: string; location: string; description: string; status: string };
type Hostel = { id: string; institution_id: string; block_id: string; hostel_name: string; capacity: number; location: string; status: string; institution_hostel_blocks?: { block_name: string } };
type Student = { student_id: string; admission_number: string; display_name: string };
type Allocation = { id: string; hostel_id: string; student_id: string; start_date: string; status: string; notes: string };
type ConditionLog = { id: string; hostel_id: string; condition_rating: string; issue_type: string; details: string; action_required: string; status: string; inspected_at: string };

export default function InstitutionHostelsWorkspace() {
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [institutionId, setInstitutionId] = useState('');
  const [blocks, setBlocks] = useState<HostelBlock[]>([]);
  const [hostels, setHostels] = useState<Hostel[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [logs, setLogs] = useState<ConditionLog[]>([]);
  const [capacityEdits, setCapacityEdits] = useState<Record<string,string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    void getInstitutionAdminInstitutions().then((rows) => {
      if (!active) return;
      setInstitutions(rows);
      if (rows.length === 1) setInstitutionId(rows[0].id);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Your school access could not be loaded.');
    });
    return () => { active = false; };
  }, []);

  const reload = useCallback(async () => {
    if (!institutionId) { setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const client = requireSupabase();
      const [blockRows, hostelRows, studentRows, allocationRows, logRows] = await Promise.all([
        client.from('institution_hostel_blocks').select('id,institution_id,block_name,location,description,status').eq('institution_id',institutionId).order('block_name'),
        client.from('institution_hostels').select('id,institution_id,block_id,hostel_name,capacity,location,status,institution_hostel_blocks(block_name)').eq('institution_id',institutionId).order('hostel_name'),
        client.rpc('list_hostel_eligible_students',{p_institution_id:institutionId}),
        client.from('institution_hostel_allocations').select('id,hostel_id,student_id,start_date,status,notes').eq('institution_id',institutionId).eq('status','active').order('allocated_at',{ascending:false}),
        client.from('institution_hostel_condition_logs').select('id,hostel_id,condition_rating,issue_type,details,action_required,status,inspected_at').eq('institution_id',institutionId).order('inspected_at',{ascending:false}).limit(100),
      ]);
      for (const result of [blockRows,hostelRows,studentRows,allocationRows,logRows]) if (result.error) throw result.error;
      setBlocks((blockRows.data ?? []) as HostelBlock[]);
      setHostels((hostelRows.data ?? []) as unknown as Hostel[]);
      setStudents((studentRows.data ?? []) as Student[]);
      setAllocations((allocationRows.data ?? []) as Allocation[]);
      setLogs((logRows.data ?? []) as ConditionLog[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Hostel records could not be loaded.');
    } finally { setLoading(false); }
  }, [institutionId]);
  useEffect(() => { void reload(); }, [reload]);

  async function createBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to add a hostel block.');
      const { error: insertError } = await client.from('institution_hostel_blocks').insert({
        institution_id: institutionId,
        block_name: String(values.get('blockName')).trim(),
        location: String(values.get('location') ?? '').trim(),
        description: String(values.get('description') ?? '').trim(),
        created_by: auth.user.id,
      });
      if (insertError) throw insertError;
      form.reset(); setNotice('Hostel block created.'); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The hostel block could not be created.'); }
    finally { setBusy(false); }
  }

  async function createHostel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const capacity = Number(values.get('capacity'));
      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) throw new Error('Hostel capacity must be a whole number between 1 and 100.');
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to add a hostel.');
      const { error: insertError } = await client.from('institution_hostels').insert({
        institution_id: institutionId,
        block_id: String(values.get('blockId')),
        hostel_name: String(values.get('hostelName')).trim(),
        capacity,
        location: String(values.get('hostelLocation') ?? '').trim(),
        created_by: auth.user.id,
      });
      if (insertError) throw insertError;
      form.reset(); setNotice('Hostel added to its block.'); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The hostel could not be added.'); }
    finally { setBusy(false); }
  }

  async function saveCapacity(hostel: Hostel) {
    const capacity = Number(capacityEdits[hostel.id] ?? hostel.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) {
      setError('Hostel capacity must be a whole number between 1 and 100.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: updateError } = await requireSupabase().from('institution_hostels')
        .update({capacity}).eq('id',hostel.id).eq('institution_id',institutionId);
      if (updateError) throw updateError;
      setCapacityEdits((current) => { const next = {...current}; delete next[hostel.id]; return next; });
      setNotice(`${hostel.hostel_name} capacity updated.`);
      await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Capacity could not be updated.'); }
    finally { setBusy(false); }
  }

  async function allocateStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to allocate accommodation.');
      const { error: insertError } = await client.from('institution_hostel_allocations').insert({
        institution_id: institutionId,
        hostel_id: String(values.get('hostelId')),
        student_id: String(values.get('studentId')),
        allocated_by: auth.user.id,
        notes: String(values.get('notes') ?? '').trim(),
      });
      if (insertError) throw insertError;
      form.reset(); setNotice('Student accommodation allocated. Hostel capacity was checked.'); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The student could not be allocated.'); }
    finally { setBusy(false); }
  }

  async function endAllocation(allocation: Allocation) {
    if (!window.confirm('End this student accommodation allocation?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: updateError } = await requireSupabase().from('institution_hostel_allocations')
        .update({status:'ended',end_date:new Date().toISOString().slice(0,10)})
        .eq('id',allocation.id).eq('institution_id',institutionId);
      if (updateError) throw updateError;
      setNotice('Accommodation allocation ended. The space is now available.'); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The allocation could not be ended.'); }
    finally { setBusy(false); }
  }

  async function recordCondition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to record a hostel inspection.');
      const { error: insertError } = await client.from('institution_hostel_condition_logs').insert({
        institution_id: institutionId,
        hostel_id: String(values.get('hostelId')),
        logged_by: auth.user.id,
        condition_rating: String(values.get('condition')),
        issue_type: String(values.get('issueType')),
        details: String(values.get('details')).trim(),
        action_required: String(values.get('actionRequired') ?? '').trim(),
      });
      if (insertError) throw insertError;
      form.reset(); setNotice('Hostel inspection recorded.'); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The inspection could not be recorded.'); }
    finally { setBusy(false); }
  }

  async function resolveLog(log: ConditionLog) {
    setBusy(true); setError(''); setNotice('');
    try {
      const client = requireSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Sign in to update an inspection log.');
      const { error: updateError } = await client.from('institution_hostel_condition_logs')
        .update({status:'resolved',resolved_by:auth.user.id,resolved_at:new Date().toISOString()})
        .eq('id',log.id).eq('institution_id',institutionId);
      if (updateError) throw updateError;
      setNotice('Inspection item marked as resolved.'); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The inspection log could not be updated.'); }
    finally { setBusy(false); }
  }

  const hostelName = (id: string) => hostels.find((item) => item.id === id)?.hostel_name ?? 'Hostel';
  const activeCount = (id: string) => allocations.filter((item) => item.hostel_id === id).length;
  const studentName = (id: string) => {
    const student = students.find((item) => item.student_id === id);
    return student ? `${student.display_name} · ${student.admission_number}` : 'Student record';
  };

  return <div className="module-workspace">
    <Eyebrow>STUDENT ACCOMMODATION</Eyebrow>
    <div className="section-heading">
      <div><h1>Hostel Management</h1><p className="muted">Organise blocks, manage hostel capacity, allocate students and keep inspection records.</p></div>
      <Button onClick={() => void reload()} disabled={loading}>Refresh</Button>
    </div>
    {institutions.length > 1 && <Card><label className="field-label">School<select value={institutionId} onChange={(event) => setInstitutionId(event.target.value)}><option value="">Choose a school</option>{institutions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></Card>}
    {error && <p className="identity-error" role="alert">{error}</p>}
    {notice && <p className="identity-success" role="status">{notice}</p>}
    {!institutionId && <EmptyState title="Choose your school">Select the institution whose accommodation you manage.</EmptyState>}
    {institutionId && <>
      <div className="grid two">
        <Card>
          <h2>Add a hostel block</h2>
          <form onSubmit={(event) => void createBlock(event)}>
            <label className="field-label">Block name<input name="blockName" required minLength={2} maxLength={100} placeholder="e.g. Block A"/></label>
            <label className="field-label">Location<input name="location" maxLength={200} placeholder="Campus location"/></label>
            <label className="field-label">Description<textarea name="description" rows={2} maxLength={2000}/></label>
            <Button type="submit" variant="primary" disabled={busy}>Create block</Button>
          </form>
        </Card>
        <Card>
          <h2>Add a hostel to a block</h2>
          <form onSubmit={(event) => void createHostel(event)}>
            <label className="field-label">Hostel block<select name="blockId" required defaultValue=""><option value="" disabled>Choose block</option>{blocks.map((item) => <option key={item.id} value={item.id}>{item.block_name}</option>)}</select></label>
            <label className="field-label">Hostel name or number<input name="hostelName" required maxLength={100} placeholder="e.g. Room 01"/></label>
            <label className="field-label">Student capacity<input name="capacity" type="number" min={1} max={100} step={1} defaultValue={4} required/><small className="muted">Default capacity is four students. Set a different limit for each hostel.</small></label>
            <label className="field-label">Location / floor<input name="hostelLocation" maxLength={200}/></label>
            <Button type="submit" variant="primary" disabled={busy || !blocks.length}>Add hostel</Button>
          </form>
        </Card>
      </div>

      <Card>
        <h2>Blocks and hostels</h2>
        {loading ? <p role="status">Loading accommodation records…</p> : blocks.length === 0
          ? <EmptyState title="No hostel blocks yet">Create a block, then add the individual hostels it contains.</EmptyState>
          : blocks.map((block) => <section className="top-gap" key={block.id}>
            <div className="section-heading"><div><h3>{block.block_name}</h3><small>{block.location || 'Location not recorded'} · {block.status}</small>{block.description && <p>{block.description}</p>}</div></div>
            {hostels.filter((hostel) => hostel.block_id === block.id).length === 0
              ? <p className="muted">No hostels have been added to this block.</p>
              : hostels.filter((hostel) => hostel.block_id === block.id).map((hostel) => <div className="list-row" key={hostel.id}>
                <div>
                  <b>{hostel.hostel_name}</b>
                  <small>{activeCount(hostel.id)} of {hostel.capacity} spaces occupied · {hostel.location || block.location || 'Location not recorded'} · {hostel.status}</small>
                  <label className="field-label">Capacity for this hostel<input type="number" min={1} max={100} step={1} value={capacityEdits[hostel.id] ?? String(hostel.capacity)} onChange={(event) => setCapacityEdits((current) => ({...current,[hostel.id]:event.target.value}))}/></label>
                </div>
                <Button disabled={busy} onClick={() => void saveCapacity(hostel)}>Save capacity</Button>
              </div>)}
          </section>)}
      </Card>

      <div className="grid two">
        <Card>
          <h2>Allocate accommodation</h2>
          <form onSubmit={(event) => void allocateStudent(event)}>
            <label className="field-label">Student<select name="studentId" required defaultValue=""><option value="" disabled>Choose verified student</option>{students.filter((student) => !allocations.some((allocation) => allocation.student_id === student.student_id)).map((student) => <option key={student.student_id} value={student.student_id}>{student.display_name} · {student.admission_number}</option>)}</select></label>
            <label className="field-label">Hostel<select name="hostelId" required defaultValue=""><option value="" disabled>Choose available hostel</option>{hostels.filter((hostel) => hostel.status === 'active' && activeCount(hostel.id) < hostel.capacity).map((hostel) => <option key={hostel.id} value={hostel.id}>{hostel.institution_hostel_blocks?.block_name ?? 'Block'} · {hostel.hostel_name} · {hostel.capacity-activeCount(hostel.id)} space(s) left</option>)}</select></label>
            <label className="field-label">Allocation note<textarea name="notes" rows={2} maxLength={1000}/></label>
            <Button type="submit" variant="primary" disabled={busy || !students.length || !hostels.some((hostel) => hostel.status === 'active' && activeCount(hostel.id) < hostel.capacity)}>Allocate student</Button>
          </form>
        </Card>
        <Card>
          <h2>Current allocations</h2>
          {allocations.length === 0 ? <p className="muted">No active hostel allocations.</p> : allocations.map((item) => <div className="list-row" key={item.id}><div><b>{studentName(item.student_id)}</b><small>{hostelName(item.hostel_id)} · From {item.start_date}</small></div><Button variant="secondary" disabled={busy} onClick={() => void endAllocation(item)}>End allocation</Button></div>)}
        </Card>
      </div>

      <div className="grid two">
        <Card>
          <h2>Record hostel condition</h2>
          <form onSubmit={(event) => void recordCondition(event)}>
            <label className="field-label">Hostel<select name="hostelId" required defaultValue=""><option value="" disabled>Choose hostel</option>{hostels.map((item) => <option key={item.id} value={item.id}>{item.institution_hostel_blocks?.block_name ?? 'Block'} · {item.hostel_name}</option>)}</select></label>
            <label className="field-label">Overall condition<select name="condition" defaultValue="good"><option value="good">Good</option><option value="fair">Fair</option><option value="poor">Poor</option><option value="unsafe">Unsafe — urgent attention</option></select></label>
            <label className="field-label">Inspection area<select name="issueType" defaultValue="general"><option value="general">General inspection</option><option value="cleanliness">Cleanliness</option><option value="water">Water supply</option><option value="electricity">Electricity</option><option value="sanitation">Sanitation</option><option value="furniture">Furniture</option><option value="safety">Safety and security</option><option value="maintenance">Repairs and maintenance</option><option value="other">Other</option></select></label>
            <label className="field-label">Inspection findings<textarea name="details" required minLength={5} maxLength={4000} rows={3}/></label>
            <label className="field-label">Action required<textarea name="actionRequired" maxLength={2000} rows={2}/></label>
            <Button type="submit" variant="primary" disabled={busy || !hostels.length}>Save inspection log</Button>
          </form>
        </Card>
        <Card>
          <h2>Hostel condition log</h2>
          {logs.length === 0 ? <p className="muted">No inspection records have been entered.</p> : logs.map((log) => <div className="list-row" key={log.id}>
            <div><b>{hostelName(log.hostel_id)} · {log.condition_rating.toUpperCase()}</b><small>{log.issue_type.replaceAll('_',' ')} · {new Date(log.inspected_at).toLocaleString()} · {log.status}</small><p>{log.details}</p>{log.action_required && <small>Action: {log.action_required}</small>}</div>
            {log.status !== 'resolved' && <Button disabled={busy} onClick={() => void resolveLog(log)}>Mark resolved</Button>}
          </div>)}
        </Card>
      </div>
    </>}
  </div>;
}
