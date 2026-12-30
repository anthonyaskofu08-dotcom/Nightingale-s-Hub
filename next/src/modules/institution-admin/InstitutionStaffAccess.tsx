import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import {
  createInstitutionStaffInvitation,
  getInstitutionStaffAccess,
  manageInstitutionStaffAppointment,
  getInstitutionStaffDirectory,
  getInstitutionStaffInvitations,
  revokeInstitutionStaffInvitation,
  type InstitutionStaffAccess as StaffResponsibility,
  type InstitutionStaffDirectoryEntry,
  type InstitutionStaffInvitation,
} from '../../services/identity/auth';

type Props = { institutionId: string; notify: (message: string) => void };
type Programme = { id: string; name: string };
type Appointment = StaffResponsibility['access_profile'];

const nonTeachingRoles: [Appointment,string][] = [
  ['registrar','Registrar / Receptionist'], ['finance_officer','Accountant'],
  ['librarian','Librarian'], ['ict_technician','ICT Technician'],
  ['student_affairs_officer','Student Affairs Officer'], ['matron','Matron'],
  ['procurement_officer','Procurement Officer'], ['human_resources_officer','Human Resource Officer'],
  ['secretary','Secretary'], ['stores_officer','Stores Officer'],
  ['maintenance_officer','Maintenance Officer'], ['security_officer','Security Officer'],
  ['groundskeeper','Groundskeeper'], ['driver','Driver'], ['fee_schedule_viewer','Fee Schedule Viewer'],
];

const teachingAppointments: [Appointment,string][] = [
  ['principal','Principal'], ['deputy_principal','Deputy Principal'],
  ['head_of_department','Head of Department'], ['examinations_officer','Examinations Officer'],
  ['clinical_instructor','Clinical Instructor'],
  ['clinical_placement_coordinator','Clinical Placement Coordinator'],
  ['skills_lab_instructor','Skills Laboratory Instructor'], ['research_coordinator','Research Coordinator'],
  ['quality_assurance_officer','Quality Assurance Officer'], ['ict_technician','ICT Technician'], ['fee_schedule_viewer','Fee Schedule Viewer'],
];

export default function InstitutionStaffAccess({ institutionId, notify }: Props) {
  const [directory, setDirectory] = useState<InstitutionStaffDirectoryEntry[]>([]);
  const [accessRows, setAccessRows] = useState<StaffResponsibility[]>([]);
  const [invitations, setInvitations] = useState<InstitutionStaffInvitation[]>([]);
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [staffCategory, setStaffCategory] = useState<'teaching'|'non_teaching'>('teaching');
  const [accessProfile, setAccessProfile] = useState<Appointment>('registrar');
  const [selectedAppointments, setSelectedAppointments] = useState<Appointment[]>([]);
  const [programmeId, setProgrammeId] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [department, setDepartment] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [assignedAppointment, setAssignedAppointment] = useState<Record<string,string>>({});
  const [assignedProgramme, setAssignedProgramme] = useState<Record<string,string>>({});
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
      const appointments=selectedAppointments.map((appointment)=>({
        appointment,
        ...(appointment==='head_of_department'?{programmeId}:{}),
      }));
      const result=await createInstitutionStaffInvitation({
        institutionId,email,displayName,staffCategory,
        ...(staffCategory==='teaching'?{teachingRole:'tutor' as const}:{accessProfile}),
        appointments,department,jobTitle,
      });
      setEmail('');setDisplayName('');setDepartment('');setJobTitle('');setProgrammeId('');setSelectedAppointments([]);
      notify((result.status==='active'?'Staff access activated · ':'Invitation sent · ')+result.staffNumber);
      await reload();
    } catch(cause) { setError(cause instanceof Error ? cause.message : 'Staff invitation could not be sent.'); }
    finally {setBusy(false);}
  };

  const assignAppointment = async (item:InstitutionStaffDirectoryEntry) => {
    const appointment=assignedAppointment[item.user_id] as Appointment|undefined;
    if(!appointment)return;
    const scope=appointment==='head_of_department'?assignedProgramme[item.user_id]:'';
    if(appointment==='head_of_department'&&!scope){setError('Choose a programme for the Head of Department appointment.');return;}
    setBusy(true);setError('');
    try {
      if(appointment==='fee_schedule_viewer'){const {error:e}=await requireSupabase().rpc('manage_institution_fee_schedule_viewer',{p_action:'grant',p_institution_id:institutionId,p_user_id:item.user_id});if(e)throw e;}else{await manageInstitutionStaffAppointment({action:'grant',institutionId,userId:item.user_id,appointment,programmeId:scope||null});}
      notify('Staff appointment assigned.');
      setAssignedAppointment(current=>({...current,[item.user_id]:''}));
      setAssignedProgramme(current=>({...current,[item.user_id]:''}));
      await reload();
    } catch(cause) {setError(cause instanceof Error?cause.message:'Appointment could not be assigned.');}
    finally {setBusy(false);}
  };

  const revokeResponsibility = async (row:StaffResponsibility) => {
    if(!window.confirm('Remove '+row.role_title+' from this staff member?'))return;
    setBusy(true);setError('');
    try {
      if(row.access_profile==='fee_schedule_viewer'){const {error:e}=await requireSupabase().rpc('manage_institution_fee_schedule_viewer',{p_action:'revoke',p_institution_id:institutionId,p_user_id:row.user_id});if(e)throw e;}else{await manageInstitutionStaffAppointment({action:'revoke',institutionId,userId:row.user_id,appointment:row.access_profile});}
      notify('Staff appointment removed.');
      await reload();
    } catch(cause) { setError(cause instanceof Error ? cause.message : 'Appointment could not be removed.'); }
    finally {setBusy(false);}
  };

  const revoke = async (item:InstitutionStaffInvitation) => {
    if(!window.confirm('Revoke the pending invitation for '+item.email+'?'))return;
    setBusy(true);setError('');
    try { await revokeInstitutionStaffInvitation(institutionId,item.id);notify('Staff invitation revoked.');await reload(); }
    catch(cause) { setError(cause instanceof Error ? cause.message : 'Invitation could not be revoked.'); }
    finally {setBusy(false);}
  };

  const teachingStaff=directory.filter((item)=>item.staff_category==='teaching'&&item.status==='active');
  const nonTeachingStaff=directory.filter((item)=>item.staff_category==='non_teaching'&&item.status==='active');
  const pendingTeaching=invitations.filter((item)=>item.staff_category==='teaching'&&item.status==='pending');
  const pendingNonTeaching=invitations.filter((item)=>item.staff_category==='non_teaching'&&item.status==='pending');
  const choices=(staffCategory==='teaching'?teachingAppointments:nonTeachingRoles).filter(([key])=>key!=='fee_schedule_viewer');

  const staffList=(title:string,rows:InstitutionStaffDirectoryEntry[],pending:InstitutionStaffInvitation[]) => (
    <Card><h2>{title}</h2>
      {rows.length===0&&pending.length===0?<p className="muted">No staff added yet.</p>:<>
        {rows.map((item)=>{
          const available=item.staff_category==='teaching'?teachingAppointments:nonTeachingRoles;
          const current=accessRows.filter((row)=>row.user_id===item.user_id&&row.status==='active');
          const selected=assignedAppointment[item.user_id]??'';
          return <div className="list-row" key={item.user_id}><div>
            <b>{item.display_name}</b><small>{item.staff_number} · {item.email}</small>
            <small>{item.staff_category==='teaching'?'Tutor':item.job_title||item.assigned_role?.replaceAll('_',' ')||'Non-Teaching Staff'}{item.department?' · '+item.department:''} · {item.status}</small>
            {current.map((row)=><div className="button-row" key={row.id}><small>{row.role_title}{row.programme_id?' · '+(programmes.find((p)=>p.id===row.programme_id)?.name??'Assigned programme'):''}</small><Button disabled={busy} onClick={()=>void revokeResponsibility(row)}>Remove appointment</Button></div>)}
            <div className="button-row">
              <select aria-label={'Additional appointment for '+item.display_name} value={selected} onChange={(event)=>setAssignedAppointment(current=>({...current,[item.user_id]:event.target.value}))}>
                <option value="">Add appointment</option>
                {available.filter(([key])=>!current.some((row)=>row.access_profile===key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}
              </select>
              {selected==='head_of_department'&&<select aria-label="HOD programme" value={assignedProgramme[item.user_id]??''} onChange={(event)=>setAssignedProgramme(current=>({...current,[item.user_id]:event.target.value}))}><option value="">Choose programme</option>{programmes.map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}</select>}
              <Button disabled={busy||!selected} onClick={()=>void assignAppointment(item)}>Assign</Button>
            </div>
          </div></div>;
        })}
        {pending.map((item)=><div className="list-row" key={item.id}><div><b>{item.email}</b><small>{item.staff_number} · {item.staff_category==='teaching'?'Tutor':item.access_profile?.replaceAll('_',' ')}</small><small>Invitation pending · expires {new Date(item.expires_at).toLocaleDateString()}</small></div><Button disabled={busy} onClick={()=>void revoke(item)}>Revoke</Button></div>)}
      </>}
    </Card>
  );

  return <>
    <Card><h2>Add staff member</h2><form onSubmit={(event)=>void invite(event)}>
      <label className="field-label">Full name<input value={displayName} onChange={(event)=>setDisplayName(event.target.value)} autoComplete="name" required maxLength={160}/></label>
      <label className="field-label">Email address<input type="email" value={email} onChange={(event)=>setEmail(event.target.value)} autoComplete="email" required/></label>
      <label className="field-label">Staff category<select value={staffCategory} onChange={(event)=>{setStaffCategory(event.target.value as 'teaching'|'non_teaching');setSelectedAppointments([]);setProgrammeId('');}}><option value="teaching">Teaching Staff</option><option value="non_teaching">Non-Teaching Staff</option></select></label>
      {staffCategory==='teaching'?<p className="field-label">Primary role <b>Tutor</b></p>:<label className="field-label">Primary appointment<select value={accessProfile} onChange={(event)=>setAccessProfile(event.target.value as Appointment)}>{nonTeachingRoles.filter(([value])=>value!=='fee_schedule_viewer').map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
      <fieldset className="field-label"><legend>Additional appointments</legend>
        {choices.map(([value,label])=><label className="checkbox-row" key={value}><input type="checkbox" checked={selectedAppointments.includes(value)} onChange={(event)=>setSelectedAppointments(current=>event.target.checked?[...current,value]:current.filter((item)=>item!==value))}/>{label}</label>)}
      </fieldset>
      {staffCategory==='teaching'&&selectedAppointments.includes('head_of_department')&&<label className="field-label">HOD programme<select value={programmeId} onChange={(event)=>setProgrammeId(event.target.value)} required><option value="">Choose programme</option>{programmes.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      <label className="field-label">Department<input value={department} onChange={(event)=>setDepartment(event.target.value)} maxLength={120}/></label>
      <label className="field-label">Job title (optional)<input value={jobTitle} onChange={(event)=>setJobTitle(event.target.value)} maxLength={80}/></label>
      {error&&<div className="identity-error" role="alert">{error}</div>}
      <Button variant="primary" type="submit" disabled={busy||!institutionId||(staffCategory==='teaching'&&selectedAppointments.includes('head_of_department')&&!programmeId)}>{busy?'Sending invitation…':'Send invitation'}</Button>
    </form></Card>
    {staffList('Teaching Staff',teachingStaff,pendingTeaching)}
    {staffList('Non-Teaching Staff',nonTeachingStaff,pendingNonTeaching)}
  </>;
}
