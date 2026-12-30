import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Portal } from '../../data/models';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Announcement = { id: string; institution_id: string; title: string; body: string; audience: 'students'|'staff'|'all'; status: 'draft'|'published'; published_at: string|null; created_at: string };
type AdminInstitution = { id: string; name: string };
const audiences: Record<Announcement['audience'],string> = { students: 'Students', staff: 'Teaching and administration staff', all: 'All institution members' };

export default function AnnouncementsWorkspace({ role, staffAccessProfiles = [] }: { role: Portal; staffAccessProfiles?: string[] }) {
  const [rows,setRows]=useState<Announcement[]>([]); const [institutions,setInstitutions]=useState<AdminInstitution[]>([]); const [loading,setLoading]=useState(true); const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const [notice,setNotice]=useState('');
  const [canManage,setCanManage]=useState(false);
  const reload=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const client=requireSupabase();
      const {data:announcements,error:queryError}=await client.from('institution_announcements').select('id,institution_id,title,body,audience,status,published_at,created_at').order('created_at',{ascending:false}).limit(100);
      if(queryError)throw queryError;
      setRows((announcements??[]) as Announcement[]);
      let manager=false;
      if(role==='admin'){
        const {data:auth,error:authError}=await client.auth.getUser();
        if(authError)throw authError;
        if(!auth.user)throw new Error('Sign in to manage institution announcements.');
        const {data:roles,error:roleError}=await client.from('role_assignments').select('institution_id').eq('user_id',auth.user.id).eq('role','institution_admin').eq('status','active').not('institution_id','is',null);
        if(roleError)throw roleError;
        const staffRows=staffAccessProfiles.includes('student_affairs_officer')
          ? await client.from('institution_staff_access').select('institution_id').eq('user_id',auth.user.id).eq('access_profile','student_affairs_officer').eq('status','active')
          : {data:[],error:null};
        if(staffRows.error)throw staffRows.error;
        const ids=[...new Set([
          ...(roles??[]).map((row)=>row.institution_id as string),
          ...(staffRows.data??[]).map((row)=>row.institution_id as string),
        ])];
        manager=ids.length>0;
        if(ids.length){
          const {data:tenants,error:tenantError}=await client.from('institutions').select('id,name').in('id',ids).order('name');
          if(tenantError)throw tenantError;
          setInstitutions((tenants??[]) as AdminInstitution[]);
        }else setInstitutions([]);
      }else setInstitutions([]);
      setCanManage(manager);
    }catch(cause){
      setCanManage(false);setInstitutions([]);
      setError(cause instanceof Error?cause.message:'Announcements could not be loaded.');
    }finally{setLoading(false);}
  },[role,staffAccessProfiles]);
  useEffect(()=>{void reload();},[reload]);
  async function create(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=event.currentTarget;const values=new FormData(form);setBusy(true);setError('');setNotice('');try{const client=requireSupabase();const {data:auth,error:authError}=await client.auth.getUser();if(authError)throw authError;if(!auth.user)throw new Error('Sign in to create an announcement.');const {error:insertError}=await client.from('institution_announcements').insert({institution_id:String(values.get('institutionId')),title:String(values.get('title')).trim(),body:String(values.get('body')).trim(),audience:String(values.get('audience')),created_by:auth.user.id,updated_by:auth.user.id});if(insertError)throw insertError;form.reset();setNotice('Announcement draft saved.');await reload();}catch(cause){setError(cause instanceof Error?cause.message:'Announcement could not be saved.');}finally{setBusy(false);}}
  async function publish(row:Announcement){setBusy(true);setError('');setNotice('');try{const client=requireSupabase();const {data:auth,error:authError}=await client.auth.getUser();if(authError)throw authError;if(!auth.user)throw new Error('Sign in to publish this announcement.');const {error:updateError}=await client.from('institution_announcements').update({status:'published',updated_by:auth.user.id}).eq('id',row.id).eq('status','draft');if(updateError)throw updateError;setNotice('Announcement published to its selected audience.');await reload();}catch(cause){setError(cause instanceof Error?cause.message:'Announcement could not be published.');}finally{setBusy(false);}}
  return <div className="module-workspace"><Eyebrow>INSTITUTION ANNOUNCEMENTS</Eyebrow><div className="section-heading"><div><h1>Announcements</h1><p className="muted">Institution messages are visible only to active members in their selected audience.</p></div><Button onClick={()=>void reload()} disabled={loading}>Refresh</Button></div>{error&&<p role="alert" className="identity-error">{error}</p>}{notice&&<p role="status" className="identity-success">{notice}</p>}
    {canManage&&<Card><h2>Draft an announcement</h2><form onSubmit={(event)=>void create(event)}><label className="field-label">Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Choose an institution you administer</option>{institutions.map((row)=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label className="field-label">Title<input name="title" required minLength={2} maxLength={200}/></label><label className="field-label">Audience<select name="audience" defaultValue="all"><option value="students">Students</option><option value="staff">Teaching and administration staff</option><option value="all">All institution members</option></select></label><label className="field-label">Message<textarea name="body" required minLength={1} maxLength={10000} rows={6}/></label><Button variant="primary" type="submit" disabled={busy||institutions.length===0}>Save draft</Button></form></Card>}
    <Card><h2>{canManage?'Drafts and published announcements':'Published announcements'}</h2>{loading?<p role="status">Loading announcements…</p>:rows.length===0?<EmptyState title="No announcements">Published institution announcements will appear here.</EmptyState>:rows.map((row)=><article className="list-row" key={row.id}><div><Eyebrow>{audiences[row.audience]} · {row.status}</Eyebrow><strong>{row.title}</strong><p>{row.body}</p><small>{row.published_at?`Published ${new Date(row.published_at).toLocaleString()}`:`Draft · ${new Date(row.created_at).toLocaleString()}`}</small></div>{canManage&&row.status==='draft'&&<Button variant="primary" disabled={busy} onClick={()=>void publish(row)}>Publish</Button>}</article>)}</Card>
  </div>;
}
