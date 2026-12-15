import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type Row={attendance_id:string;user_id:string;display_name:string;participant_role:string;joined_at:string;left_at:string|null;duration_seconds:number};
export default function ClassAttendancePanel({sessionId,independentClassId,title}:{sessionId?:string;independentClassId?:string;title:string}){
  const [rows,setRows]=useState<Row[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const client=requireSupabase();
      if (independentClassId) {
        const {data,error:e}=await client.rpc('get_independent_class_attendance',{p_class_id:independentClassId});
        if(e)throw e;
        setRows((data??[]) as Row[]);
      } else if (sessionId) {
        const {data,error:e}=await client.rpc('get_class_session_attendance',{p_session_id:sessionId});
        if(e)throw e;
        setRows((data??[]) as Row[]);
      } else {
        throw new Error('A class is required to load attendance.');
      }
    }catch(cause){setError(cause instanceof Error?cause.message:'Attendance records could not be loaded.');}
    finally{setLoading(false);}
  },[sessionId,independentClassId]);
  useEffect(()=>{void load();},[load]);
  const exportCsv=()=>{
    const rowsOut=[['Participant','Role','Joined','Left','Duration (minutes)'],...rows.map(row=>[
      row.display_name,row.participant_role,new Date(row.joined_at).toISOString(),
      row.left_at?new Date(row.left_at).toISOString():'Still in class',String(Math.round(Number(row.duration_seconds)/60)),
    ])];
    const csv=rowsOut.map(row=>row.map(value=>`"${String(value).replaceAll('"','""')}"`).join(',')).join('\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='class-attendance.csv';link.click();URL.revokeObjectURL(url);
  };
  const totalMinutes=Math.round(rows.reduce((sum,row)=>sum+Number(row.duration_seconds),0)/60);
  return <Card><div className="section-heading"><div><h3>Attendance · {title}</h3><p className="muted">{rows.length} attendance record(s) · {totalMinutes} participant-minutes</p></div><div className="button-row"><Button variant="secondary" onClick={()=>void load()} disabled={loading}>Refresh</Button><Button variant="secondary" onClick={exportCsv} disabled={!rows.length}>Export CSV</Button></div></div>
    {error&&<p role="alert" className="identity-error">{error}</p>}
    {loading?<p role="status">Loading attendance…</p>:rows.length===0?<EmptyState title="No attendance records">Attendance appears when authorised participants enter the live classroom.</EmptyState>:<div className="table-scroll"><table><thead><tr><th>Participant</th><th>Role</th><th>Joined</th><th>Left</th><th>Duration</th></tr></thead><tbody>{rows.map(row=><tr key={row.attendance_id}><td>{row.display_name}</td><td>{row.participant_role.replaceAll('_',' ')}</td><td>{new Date(row.joined_at).toLocaleString()}</td><td>{row.left_at?new Date(row.left_at).toLocaleString():'In class'}</td><td>{Math.round(Number(row.duration_seconds)/60)} min</td></tr>)}</tbody></table></div>}
  </Card>;
}
