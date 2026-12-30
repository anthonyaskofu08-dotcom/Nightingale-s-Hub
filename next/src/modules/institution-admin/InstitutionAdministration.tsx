import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { ScreenId } from '../../data/models';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import { getInstitutionAdminInstitutions, getInstitutionProfile, getInstitutionProgrammeData, manageInstitutionProgramme, saveInstitutionProfile } from '../../services/identity/auth';
import { requireSupabase } from '../../services/supabase/client';
import InstitutionAcademicManagement from './InstitutionAcademicManagement';
import InstitutionGradingSettings from './InstitutionGradingSettings';
import HeadOfDepartmentResults from './HeadOfDepartmentResults';
import RegistrarFeeStatements from './RegistrarFeeStatements';

type InstitutionChoice = { id: string; name: string };
export default function InstitutionAdministration({ screen, notify, staffAccessProfiles = [], onNavigate }: { screen: ScreenId; notify: (message: string) => void; staffAccessProfiles?: string[]; onNavigate: (screen: ScreenId) => void }) {
  const [institutions, setInstitutions] = useState<InstitutionChoice[]>([]); const [institutionId, setInstitutionId] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<{ id: string; name: string; institution_type: string; location: string; official_contact: string; school_code: string; status: string } | null>(null);
  const [programmes, setProgrammes] = useState<{ catalogue: { id: string; name: string }[]; offerings: { id: string; programme_id: string; status: string; programmes: { name: string } | { name: string }[] | null }[] }>({ catalogue: [], offerings: [] });
  const [levels, setLevels] = useState<{ id: string; name: string; sort_order: number; active: boolean }[]>([]);
  const [summary, setSummary] = useState<{ students: number | null; tutors: number | null; programmes: number | null }>({ students: 0, tutors: 0, programmes: 0 });
  const canSeeStudentCount = staffAccessProfiles.length === 0 || staffAccessProfiles.includes('registrar') || staffAccessProfiles.includes('student_affairs_officer');
  const canSeeStaffCount = staffAccessProfiles.length === 0 || staffAccessProfiles.includes('head_of_department');
  const canSeeProgrammeCount = staffAccessProfiles.length === 0 || staffAccessProfiles.includes('head_of_department');

  useEffect(() => { void getInstitutionAdminInstitutions().then((items) => { setInstitutions(items); if (items.length === 1) setInstitutionId(items[0].id); }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Institution access could not be loaded.')); }, []);
  const reload = async () => {
    if (!institutionId) return;
    setError('');
    if (screen === 'profile' || screen === 'overview') setProfile(await getInstitutionProfile(institutionId));
    if (screen === 'programmes') setProgrammes(await getInstitutionProgrammeData(institutionId));
    if (screen === 'overview') {
      const client = requireSupabase();
      const [students, tutors, offerings] = await Promise.all([
        canSeeStudentCount ? client.from('institutional_records').select('id',{ count:'exact',head:true }).eq('institution_id',institutionId).eq('account_type','student') : Promise.resolve(null),
        canSeeStaffCount ? client.from('institutional_records').select('id',{ count:'exact',head:true }).eq('institution_id',institutionId).eq('account_type','tutor') : Promise.resolve(null),
        canSeeProgrammeCount ? client.from('institution_programme_offerings').select('id',{ count:'exact',head:true }).eq('institution_id',institutionId).eq('status','active') : Promise.resolve(null),
      ]);
      if (students?.error || tutors?.error || offerings?.error) throw new Error('Institution summary could not be loaded.');
      setSummary({
        students: students ? students.count ?? 0 : null,
        tutors: tutors ? tutors.count ?? 0 : null,
        programmes: offerings ? offerings.count ?? 0 : null,
      });
    }
    if (screen === 'academics') { const { data, error: queryError } = await requireSupabase().from('learning_levels').select('id,name,sort_order,active').order('sort_order'); if (queryError) throw queryError; setLevels(data ?? []); }
  };
  useEffect(() => { void reload().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Institution information could not be loaded.')); }, [screen, institutionId, canSeeStudentCount, canSeeStaffCount, canSeeProgrammeCount]);
  const saveProfile = async (event: FormEvent) => { event.preventDefault(); const data = new FormData(event.currentTarget as HTMLFormElement); setBusy(true); setError(''); try { await saveInstitutionProfile({ institutionId, location: String(data.get('location')), officialContact: String(data.get('officialContact')) }); await reload(); notify('Institution profile updated and audited.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Profile could not be saved.'); } finally { setBusy(false); } };
  const manageOffering = async (event: FormEvent) => { event.preventDefault(); const data = new FormData(event.currentTarget as HTMLFormElement); setBusy(true); setError(''); try { await manageInstitutionProgramme({ institutionId, action: 'add', programmeId: String(data.get('programmeId')) }); await reload(); (event.currentTarget as HTMLFormElement).reset(); notify('Programme offering added.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Programme offering could not be added.'); } finally { setBusy(false); } };
  const toggleOffering = async (offeringId: string, active: boolean) => { setBusy(true); setError(''); try { await manageInstitutionProgramme({ institutionId, offeringId, action: active ? 'deactivate' : 'activate' }); await reload(); notify(active ? 'Programme offering deactivated.' : 'Programme offering reactivated.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Programme offering could not be changed.'); } finally { setBusy(false); } };

  const title = screen === 'overview' ? 'Institution dashboard' : screen === 'profile' ? 'Institution profile' : screen === 'academics' ? 'Academic settings' : 'Programme offerings';
  return <><Eyebrow>INSTITUTION ADMINISTRATION</Eyebrow><h1>{title}</h1><Card><label className="field-label">Institution<select value={institutionId} onChange={(e) => setInstitutionId(e.target.value)} required><option value="">Choose institution</option>{institutions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></Card>{error && <div className="identity-error" role="alert">{error}</div>}
    {screen === 'overview' && profile && <><Card><div><Eyebrow>APPROVED INSTITUTION · {profile.status.toUpperCase()}</Eyebrow><h2>{profile.name}</h2><p>{profile.location} · {profile.official_contact}</p><p><b>School sign-in code:</b> {profile.school_code || 'Will appear after school staff setup is applied.'}</p></div></Card><div className="stats">
      {summary.students !== null && <div className="stat"><small>Student records</small><strong>{summary.students}</strong></div>}
      {summary.tutors !== null && <div className="stat"><small>Teaching staff</small><strong>{summary.tutors}</strong></div>}
      {summary.programmes !== null && <div className="stat"><small>Active programmes</small><strong>{summary.programmes}</strong></div>}
    </div><Card>Manage programme offerings, official records and invitations from the navigation.{staffAccessProfiles.length === 0 && <div className="button-row"><Button variant="secondary" onClick={() => onNavigate('academic-years')}>Academic Years</Button><Button variant="secondary" onClick={() => onNavigate('intakes')}>Intakes and Cohorts</Button><Button variant="secondary" onClick={() => onNavigate('institution-analytics')}>Institution Analytics</Button></div>}</Card></>}
    {screen === 'profile' && profile && <Card><div className="section-heading"><div><h2>{profile.name}</h2><p className="muted">{profile.institution_type} · {profile.status}</p></div></div><form onSubmit={(e) => void saveProfile(e)}><Field name="location" label="Institution location" defaultValue={profile.location} required/><Field name="officialContact" label="Official contact email" defaultValue={profile.official_contact} required/><Button variant="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save institution profile'}</Button></form><div className="callout">Institution name and verification status are controlled by the platform review process. Share the school code with authorised staff; each person must also use their own staff number and password.</div><Button type="button" disabled={!profile.school_code} onClick={() => { void navigator.clipboard.writeText(profile.school_code).then(() => notify('School code copied.')).catch(() => setError('The school code could not be copied.')); }}>Copy school code</Button></Card>}
    {screen === 'programmes' && <><Card><h2>Published platform programmes</h2><p>Choose the programmes your institution offers. Programme catalogue entries are maintained by global academic governance.</p><form onSubmit={(e) => void manageOffering(e)}><label className="field-label">Add programme<select name="programmeId" required><option value="">Choose active programme</option>{programmes.catalogue.filter((item) => !programmes.offerings.some((offering) => offering.programme_id === item.id && offering.status === 'active')).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><Button variant="primary" type="submit" disabled={busy || !institutionId || !programmes.catalogue.length}>{busy ? 'Saving…' : 'Add programme offering'}</Button></form></Card><Card><h2>Institution programme offerings</h2>{programmes.offerings.length === 0 ? <p className="muted">No programme offerings are configured yet.</p> : programmes.offerings.map((item) => <div className="list-row" key={item.id}><div><b>{(Array.isArray(item.programmes) ? item.programmes[0]?.name : item.programmes?.name) ?? 'Programme name unavailable'}</b><small>{item.status === 'active' ? 'Active' : 'Inactive'}</small></div><Button disabled={busy} onClick={() => void toggleOffering(item.id,item.status === 'active')}>{item.status === 'active' ? 'Deactivate' : 'Reactivate'}</Button></div>)}</Card></>}
    {screen === 'academics' && <>{staffAccessProfiles.includes('head_of_department') && <HeadOfDepartmentResults institutionId={institutionId}/>}{!staffAccessProfiles.includes('head_of_department') && <><InstitutionGradingSettings institutionId={institutionId}/><Card><h2>Platform academic levels</h2><p className="muted">Academic levels are shared catalogue values maintained by global academic governance. They are not institution-specific curriculum rules.</p>{levels.filter((item) => item.active).length === 0 ? <p className="muted">No active academic levels are configured yet.</p> : levels.filter((item) => item.active).map((item) => <div className="list-row" key={item.id}><div><b>{item.name}</b><small>Display order {item.sort_order}</small></div></div>)}</Card><InstitutionAcademicManagement institutionId={institutionId}/></>}{staffAccessProfiles.includes('registrar') && <RegistrarFeeStatements institutionId={institutionId}/>}</>}
  </>;
}

function Field(p: { name: string; label: string; required?: boolean; defaultValue?: string }) { return <label className="field-label">{p.label}<input name={p.name} defaultValue={p.defaultValue} required={p.required}/></label>; }
