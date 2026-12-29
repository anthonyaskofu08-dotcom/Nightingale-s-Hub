import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';
import { getInstitutionAdminInstitutions, getMyInstitutionStaffAccess } from '../../services/identity/auth';

type Report = { id:string; institution_id:string; submitted_by:string; appointment:string; title:string; reporting_period:string; report_body:string; status:'submitted'|'reviewed'|'returned'; reviewer_notes:string|null; submitted_at:string; };

export default function InstitutionStaffReports(){
  const [institutions,setInstitutions]=useState<{id:string;name:string}[]>([]);
  const [institutionId,setInstitutionId]=useState('');
  const [appointments,setAppointments]=useState<{access_profile:string;role_title:string}[]>([]);
  const [canReview,setCanReview]=useState(false);
  const [isTutor,setIsTutor]=useState(false);
  const [reports,setReports]=useState<Report[]>([]);
  const [userId,setUserId]=useState('');
  const [editingReportId,setEditingReportId]=useState<string|null>(null);
  const [editTitle,setEditTitle]=useState('');
  const [editPeriod,setEditPeriod]=useState('');
  const [editBody,setEditBody]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);

  const reload=useCallback(async()=>{
    const [scopes,staffAccess,user]=await Promise.all([
      getInstitutionAdminInstitutions(),getMyInstitutionStaffAccess(),requireSupabase().auth.getUser()
    ]);
    if(user.error)throw user.error;
    setUserId(user.data.user?.id??'');
    setInstitutions(scopes);
    if(!institutionId&&scopes.length)setInstitutionId(scopes[0].id);
    const active=staffAccess.filter(row=>row.status==='active');
    setAppointments(active.map(row=>({access_profile:row.access_profile,role_title:row.role_title})));
    const roles=await requireSupabase().from('role_assignments').select('role').eq('user_id',user.data.user?.id??'').eq('status','active');
    if(roles.error)throw roles.error;
    setCanReview((roles.data??[]).some(row=>row.role==='institution_admin')||active.some(row=>['principal','deputy_principal'].includes(row.access_profile)));
    setIsTutor((roles.data??[]).some(row=>row.role==='tutor'));
  },[institutionId]);

  useEffect(()=>{void reload().catch(cause=>setError(cause instanceof Error?cause.message:'Staff reporting access could not be loaded.'));},[reload]);
  const loadReports=useCallback(async()=>{
    if(!institutionId)return;
    const {data,error:queryError}=await requireSupabase().from('institution_staff_reports')
      .select('id,institution_id,submitted_by,appointment,title,reporting_period,report_body,status,reviewer_notes,submitted_at')
      .eq('institution_id',institutionId).order('submitted_at',{ascending:false}).limit(100);
    if(queryError)throw queryError;
    setReports((data??[]) as Report[]);
  },[institutionId]);
  useEffect(()=>{void loadReports().catch(cause=>setError(cause instanceof Error?cause.message:'Reports could not be loaded.'));},[loadReports]);

  const submit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const form=event.currentTarget;const values=new FormData(form);
    setBusy(true);setError('');setNotice('');
    try{
      const {data:user,error:userError}=await requireSupabase().auth.getUser();if(userError||!user.user)throw userError??new Error('Sign in to submit a report.');
      const {error:insertError}=await requireSupabase().from('institution_staff_reports').insert({
        institution_id:institutionId,submitted_by:user.user.id,appointment:String(values.get('appointment')),
        title:String(values.get('title')).trim(),reporting_period:String(values.get('period')??'').trim(),
        report_body:String(values.get('body')).trim(),status:'submitted',
      });
      if(insertError)throw insertError;
      form.reset();setNotice('Report submitted for institutional review.');await loadReports();
    }catch(cause){setError(cause instanceof Error?cause.message:'Report could not be submitted.');}
    finally{setBusy(false);}
  };

  const saveRevision=async(event:FormEvent<HTMLFormElement>,reportId:string)=>{
    event.preventDefault();setBusy(true);setError('');setNotice('');
    try{
      const {error:rpcError}=await requireSupabase().rpc('resubmit_institution_staff_report',{
        p_report_id:reportId,p_title:editTitle,p_reporting_period:editPeriod,p_report_body:editBody,
      });
      if(rpcError)throw rpcError;
      setEditingReportId(null);setNotice('Revised report resubmitted for review.');await loadReports();
    }catch(cause){setError(cause instanceof Error?cause.message:'Report revision could not be submitted.');}
    finally{setBusy(false);}
  };

  const review=async(reportId:string,status:'reviewed'|'returned')=>{
    const notes=window.prompt(status==='reviewed'?'Optional review note':'Explain what needs attention before resubmission.');
    if(status==='returned'&&!notes?.trim())return;
    setBusy(true);setError('');setNotice('');
    try{const {error:rpcError}=await requireSupabase().rpc('review_institution_staff_report',{p_report_id:reportId,p_status:status,p_reviewer_notes:notes??''});if(rpcError)throw rpcError;setNotice(status==='reviewed'?'Report marked as reviewed.':'Report returned to its author.');await loadReports();}
    catch(cause){setError(cause instanceof Error?cause.message:'Report review could not be completed.');}
    finally{setBusy(false);}
  };

  const options=[...(isTutor?[{access_profile:'tutor',role_title:'Tutor'}]:[]),...appointments];
  return <div className="module-workspace">
    <h1>Institutional Reports</h1>
    {error&&<p role="alert" className="identity-error">{error}</p>}{notice&&<p role="status" className="identity-success">{notice}</p>}
    {institutions.length>1&&<label className="field-label">Institution<select value={institutionId} onChange={event=>setInstitutionId(event.target.value)}>{institutions.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    <Card><h2>Submit a report</h2><form onSubmit={event=>void submit(event)}>
      <label className="field-label">Submitting as<select name="appointment" required>{options.map(item=><option key={item.access_profile} value={item.access_profile}>{item.role_title}</option>)}</select></label>
      <label className="field-label">Report title<input name="title" required minLength={3} maxLength={180}/></label>
      <label className="field-label">Reporting period<input name="period" placeholder="e.g. December 2026"/></label>
      <label className="field-label">Report<textarea name="body" required minLength={30} maxLength={30000} rows={10} placeholder="Write your report, activities, findings, challenges and recommendations."/></label>
      <Button type="submit" variant="primary" disabled={busy||!institutionId}>{busy?'Submitting…':'Submit report'}</Button>
    </form></Card>
    <Card><h2>{canReview?'Institutional report submissions':'My submitted reports'}</h2>
      {reports.length===0?<EmptyState title="No reports submitted">There are no reports to display.</EmptyState>:reports.map(report=><article className="panel" key={report.id}>
        <div className="section-heading"><div><h3>{report.title}</h3><p className="muted">{report.appointment.replaceAll('_',' ')} · {report.reporting_period||'No period specified'}</p></div><span className="status-chip">{report.status}</span></div>
        <p style={{whiteSpace:'pre-wrap'}}>{report.report_body}</p>{report.reviewer_notes&&<p className="muted">Review: {report.reviewer_notes}</p>}
        <small>{new Date(report.submitted_at).toLocaleString()}</small>
        {canReview&&report.status==='submitted'&&<div className="button-row"><Button disabled={busy} onClick={()=>void review(report.id,'reviewed')}>Mark reviewed</Button><Button variant="secondary" disabled={busy} onClick={()=>void review(report.id,'returned')}>Return for revision</Button></div>}
        {report.status==='returned'&&report.submitted_by===userId&&editingReportId!==report.id&&<Button disabled={busy} onClick={()=>{setEditingReportId(report.id);setEditTitle(report.title);setEditPeriod(report.reporting_period);setEditBody(report.report_body);}}>Revise report</Button>}
        {editingReportId===report.id&&<form onSubmit={(event)=>void saveRevision(event,report.id)}>
          <label className="field-label">Report title<input value={editTitle} onChange={event=>setEditTitle(event.target.value)} required minLength={3} maxLength={180}/></label>
          <label className="field-label">Reporting period<input value={editPeriod} onChange={event=>setEditPeriod(event.target.value)}/></label>
          <label className="field-label">Report<textarea value={editBody} onChange={event=>setEditBody(event.target.value)} required minLength={30} maxLength={30000} rows={10}/></label>
          <div className="button-row"><Button type="submit" variant="primary" disabled={busy}>Resubmit report</Button><Button type="button" variant="secondary" disabled={busy} onClick={()=>setEditingReportId(null)}>Cancel</Button></div>
        </form>}
      </article>)}
    </Card>
  </div>;
}
