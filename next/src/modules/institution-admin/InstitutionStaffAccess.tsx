import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import {
  createInstitutionStaffInvitation,
  getInstitutionStaffAccess,
  manageInstitutionStaffAccess,
  getInstitutionStaffDirectory,
  getInstitutionStaffInvitations,
  revokeInstitutionStaffInvitation,
  type InstitutionStaffAccess as StaffResponsibility,
  type InstitutionStaffDirectoryEntry,
  type InstitutionStaffInvitation,
} from '../../services/identity/auth';

type Props = { institutionId: string; notify: (message: string) => void };
type Programme = { id: string; name: string };

const nonTeachingRoles = [
  ['registrar','Receptionist'], ['head_of_department','Head of Department'],
  ['examinations_officer','Examinations Officer'], ['finance_officer','Accountant'],
  ['student_affairs_officer','Student Affairs Officer'], ['matron','Matron'],
  ['timetable_coordinator','Timetable Coordinator'],
] as const;

export default function InstitutionStaffAccess({ institutionId, notify }: Props) {
  const [directory, setDirectory] = useState<InstitutionStaffDirectoryEntry[]>([]);
  const [accessRows, setAccessRows] = useState<StaffResponsibility[]>([]);
  const [invitations, setInvitations] = useState<InstitutionStaffInvitation[]>([]);
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [staffCategory, setStaffCategory] = useState<'teaching'|'non_teaching'>('teaching');
  const [teachingRole, setTeachingRole] = useState<'tutor'|'lecturer'>('lecturer');
  const [accessProfile, setAccessProfile] = useState<string>('registrar');
  const [programmeId, setProgrammeId] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [department, setDepartment] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reload = async () => {
    const [staff, responsibilities, pending, programmeResult] = await Promise.all([
      getInstitutionStaffDirectory(institutionId),
      getInstitutionStaffAccess(institutionId),
      getInstitutionStaffInvitations(institutionId),
      requireSupabase().from('institution_programme_offerings').select('programme_id,programmes(name)').eq('institution_id',institutionId).eq('status','active'),
    ]);
    setDirectory(staff);
    setAccessRows(responsibilities);
    setInvitations(pending);
    if (programmeResult.error) throw programmeResult.error;
    setProgrammes((programmeResult.data ?? []).flatMap((row) => {
      const linked = row.programmes as {name:string}|{name:string}[]|null;
      const name = Array.isArray(linked) ? linked[0]?.name : linked?.name;
      return name ? [{id:row.programme_id,name}] : [];
    }));
  };

  useEffect(() => {
    let active=true;
    void reload().catch((cause:unknown) => { if(active)setError(cause instanceof Error ? cause.message : 'Staff directory could not be loaded.'); });
    return () => { active=false; };
  },[institutionId]);

  const invite = async (event:FormEvent<HTMLFormElement>) => {
    event.preventDefault();setBusy(true);setError('');
    try {
      const result=await createInstitutionStaffInvitation({
        institutionId,email,displayName,staffCategory,
        ...(staffCategory==='teaching'?{teachingRole}:{accessProfile:accessProfile as never}),
        department,jobTitle,
        ...(staffCategory==='non_teaching'&&accessProfile==='head_of_department'?{programmeId}:{}),
      });
      setEmail('');setDisplayName('');setDepartment('');setJobTitle('');setProgrammeId('');
      notify((result.status==='active'?'Staff access activated · ':'Invitation sent · ')+result.staffNumber);
      await reload();
    } catch(cause) { setError(cause instanceof Error ? cause.message : 'Staff invitation could not be sent.'); }
    finally {setBusy(false);}
  };

  const revokeResponsibility = async (row:StaffResponsibility) => {
    setBusy(true);setError('');
    try {
      await manageInstitutionStaffAccess({action:'revoke',institutionId,userId:row.user_id,accessProfile:row.access_profile});
      notify('Staff responsibility removed.');
      await reload();
    } catch(cause) { setError(cause instanceof Error ? cause.message : 'Responsibility could not be removed.'); }
    finally {setBusy(false);}
  };

  const revoke = async (item:InstitutionStaffInvitation) => {
    setBusy(true);setError('');
    try { await revokeInstitutionStaffInvitation(institutionId,item.id);notify('Staff invitation revoked.');await reload(); }
    catch(cause) { setError(cause instanceof Error ? cause.message : 'Invitation could not be revoked.'); }
    finally {setBusy(false);}
  };

  const teachingStaff=directory.filter((item)=>item.staff_category==='teaching'&&item.status!=='inactive');
  const nonTeachingStaff=directory.filter((item)=>item.staff_category==='non_teaching'&&item.status!=='inactive');
  const pendingTeaching=invitations.filter((item)=>item.staff_category==='teaching'&&item.status==='pending');
  const pendingNonTeaching=invitations.filter((item)=>item.staff_category==='non_teaching'&&item.status==='pending');

  const staffList=(title:string,rows:InstitutionStaffDirectoryEntry[],pending:InstitutionStaffInvitation[]) => (
    <Card><h2>{title}</h2>
      {rows.length===0&&pending.length===0?<p className="muted">No staff added yet.</p>:<>
        {rows.map((item)=><div className="list-row" key={item.user_id}><div><b>{item.display_name}</b><small>{item.staff_number} · {item.email}</small><small>{item.job_title||item.assigned_role?.replaceAll('_',' ')||'Staff'}{item.department?' · '+item.department:''} · {item.status}</small>{accessRows.filter((row)=>row.user_id===item.user_id&&row.status==='active').map((row)=><div className="button-row" key={row.id}><small>{row.role_title}</small><Button disabled={busy} onClick={()=>void revokeResponsibility(row)}>Remove responsibility</Button></div>)}</div></div>)}
        {pending.map((item)=><div className="list-row" key={item.id}><div><b>{item.email}</b><small>{item.staff_number} · {item.teaching_role??item.access_profile?.replaceAll('_',' ')}</small><small>Invitation pending · expires {new Date(item.expires_at).toLocaleDateString()}</small></div><Button disabled={busy} onClick={()=>void revoke(item)}>Revoke</Button></div>)}
      </>}
    </Card>
  );

  return <>
    <Card><h2>Add staff member</h2><form onSubmit={(event)=>void invite(event)}>
      <label className="field-label">Full name<input value={displayName} onChange={(event)=>setDisplayName(event.target.value)} autoComplete="name" required maxLength={160}/></label>
      <label className="field-label">Email address<input type="email" value={email} onChange={(event)=>setEmail(event.target.value)} autoComplete="email" required/></label>
      <label className="field-label">Staff category<select value={staffCategory} onChange={(event)=>setStaffCategory(event.target.value as 'teaching'|'non_teaching')}><option value="teaching">Teaching Staff</option><option value="non_teaching">Non-Teaching Staff</option></select></label>
      {staffCategory==='teaching'?<label className="field-label">Role<select value={teachingRole} onChange={(event)=>setTeachingRole(event.target.value as 'tutor'|'lecturer')}><option value="lecturer">Lecturer</option><option value="tutor">Tutor</option></select></label>:<label className="field-label">Role<select value={accessProfile} onChange={(event)=>{setAccessProfile(event.target.value);setProgrammeId('');}}>{nonTeachingRoles.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
      {staffCategory==='non_teaching'&&accessProfile==='head_of_department'&&<label className="field-label">Programme<select value={programmeId} onChange={(event)=>setProgrammeId(event.target.value)} required><option value="">Choose programme</option>{programmes.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      <label className="field-label">Department<input value={department} onChange={(event)=>setDepartment(event.target.value)} maxLength={120}/></label>
      <label className="field-label">Job title<input value={jobTitle} onChange={(event)=>setJobTitle(event.target.value)} maxLength={80}/></label>
      {error&&<div className="identity-error" role="alert">{error}</div>}
      <Button variant="primary" type="submit" disabled={busy||!institutionId||(staffCategory==='non_teaching'&&accessProfile==='head_of_department'&&!programmeId)}>{busy?'Sending invitation…':'Send invitation'}</Button>
    </form></Card>
    {staffList('Teaching Staff',teachingStaff,pendingTeaching)}
    {staffList('Non-Teaching Staff',nonTeachingStaff,pendingNonTeaching)}
  </>;
}
