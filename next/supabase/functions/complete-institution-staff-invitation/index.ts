import { preflight, publicError, readJson, respond, serviceClient, userClient } from '../_shared/core.ts';

Deno.serve(async (request) => {
  const option=preflight(request); if(option)return option;
  try {
    const user=userClient(request);
    const {data:auth,error}=await user.auth.getUser();
    if(error||!auth.user||!auth.user.email||!auth.user.email_confirmed_at) return respond({error:'Verify your invitation email before continuing.'},401);
    const admin=serviceClient();
    const body=await readJson(request, 4096);
    const action=body.action==='details'?'details':'activate';
    if(action==='details') {
      const pending=await admin.from('institution_staff_invitations')
        .select('staff_number,staff_category,teaching_role,access_profile,institution_id,expires_at,status,institutions(school_code,name),institution_staff_invitation_appointments(role_title,appointment,programme_id)')
        .eq('auth_user_id',auth.user.id).eq('normalized_email',auth.user.email.toLowerCase())
        .eq('status','pending').gt('expires_at',new Date().toISOString()).maybeSingle();
      if(pending.error||!pending.data)return respond({error:'No valid staff invitation was found for this account.'},404);
      const institution=Array.isArray(pending.data.institutions)?pending.data.institutions[0]:pending.data.institutions;
      return respond({staffNumber:pending.data.staff_number,staffCategory:pending.data.staff_category,
        role:pending.data.teaching_role??pending.data.access_profile,
        appointments:(pending.data.institution_staff_invitation_appointments??[]).map((item)=>item.role_title),
        schoolCode:institution?.school_code??'',institutionName:institution?.name??''});
    }
    const result=await admin.rpc('finalize_institution_staff_invitation',{p_auth_user_id:auth.user.id});
    if(result.error)return respond({error:'Your staff invitation could not be activated. It may have expired or been revoked.'},409);
    const appointments=await admin.rpc('apply_institution_staff_invitation_appointments',{p_auth_user_id:auth.user.id});
    if(appointments.error)return respond({error:'Your account is active, but the additional staff appointments could not be activated. Contact your School Administrator.'},409);
    return respond({status:'active',...result.data});
  } catch(error){return publicError(error);}
});
