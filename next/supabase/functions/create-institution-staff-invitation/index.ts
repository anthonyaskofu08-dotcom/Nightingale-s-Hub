import { configuredAppOrigin, preflight, publicError, readJson, requireAdmin, respond } from '../_shared/core.ts';

Deno.serve(async (request) => {
  const option = preflight(request); if (option) return option;
  try {
    const body = await readJson(request, 16 * 1024);
    const institutionId = String(body.institutionId ?? '');
    const email = String(body.email ?? '').trim().toLowerCase();
    const displayName = String(body.displayName ?? '').trim();
    const category = body.staffCategory === 'teaching' ? 'teaching' : body.staffCategory === 'non_teaching' ? 'non_teaching' : '';
    const teachingRole = category === 'teaching' ? 'tutor' : null;
    const accessProfile = category === 'non_teaching' && ['registrar','finance_officer','student_affairs_officer','matron','librarian','ict_technician','procurement_officer','human_resources_officer','secretary','stores_officer','maintenance_officer','security_officer','groundskeeper','driver'].includes(String(body.accessProfile)) ? String(body.accessProfile) : null;
    const appointments = Array.isArray(body.appointments) ? body.appointments.slice(0,12) : [];
    const department = String(body.department ?? '').trim().slice(0,120);
    const jobTitle = String(body.jobTitle ?? '').trim().slice(0,80);
    const programmeId = String(body.programmeId ?? '').trim() || null;
    if (!institutionId || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || displayName.length<2 || displayName.length>160 || !category || (category==='teaching' && !teachingRole) || (category==='non_teaching' && !accessProfile)) {
      return respond({error:'Complete the staff email, name, category and assigned role.'},400);
    }
    const {admin,actorId}=await requireAdmin(request,institutionId);
    const origin=configuredAppOrigin();
    if(!origin)return respond({error:'Staff invitation email is not configured.'},503);

    let userId:string;
    let alreadyVerified=false;
    const existing=await admin.rpc('lookup_auth_user_by_email',{
      p_actor_id:actorId,p_institution_id:institutionId,p_email:email,
    });
    if(existing.error)return respond({error:'The staff account could not be checked.'},503);
    const existingUser=(existing.data??[])[0] as {user_id:string;email_confirmed_at:string|null}|undefined;
    if(existingUser) {
      userId=existingUser.user_id;
      alreadyVerified=Boolean(existingUser.email_confirmed_at);
      if(!alreadyVerified) {
        const pending=await admin.from('institution_staff_invitations').select('id')
          .eq('institution_id',institutionId).eq('auth_user_id',userId).eq('status','pending')
          .gt('expires_at',new Date().toISOString()).maybeSingle();
        if(pending.error)return respond({error:'The pending staff invitation could not be checked.'},503);
        if(pending.data)return respond({error:'A staff invitation is already active for this email.'},409);
        const resent=await admin.auth.admin.inviteUserByEmail(email,{
          data:{display_name:displayName,registration_path:'institution_staff_invitation'},
          redirectTo:origin,
        });
        if(resent.error||!resent.data.user)return respond({error:'The verification invitation could not be resent. Check the Auth email configuration.'},502);
      } else {
        const activeRoles=await admin.from('role_assignments').select('role,institution_id').eq('user_id',userId).eq('status','active');
        if(activeRoles.error)return respond({error:'Existing account permissions could not be checked.'},503);
        if((activeRoles.data??[]).some((r)=>r.role==='global_admin'||r.role==='institution_admin'||r.role==='institution_finance'||r.role==='independent_student'||r.role==='institutional_student'||(r.institution_id!==institutionId && ['institution_staff','lecturer','tutor'].includes(r.role)))) {
          return respond({error:'This email is already linked to an incompatible or another institution account.'},409);
        }
      }
    } else {
      const invited=await admin.auth.admin.inviteUserByEmail(email,{
        data:{display_name:displayName,registration_path:'institution_staff_invitation'},
        redirectTo:origin,
      });
      if(invited.error||!invited.data.user) return respond({error:'The invitation email could not be sent. Check the email address and Auth email configuration.'},502);
      userId=invited.data.user.id;
    }

    const expiresAt=new Date(Date.now()+60*60*1000).toISOString();
    const created=await admin.rpc('create_institution_staff_invitation',{
      p_actor_id:actorId,p_institution_id:institutionId,p_auth_user_id:userId,p_email:email,
      p_display_name:displayName,p_department:department,p_job_title:jobTitle,
      p_staff_category:category,p_teaching_role:teachingRole,p_access_profile:accessProfile,p_programme_id:programmeId,p_expires_at:expiresAt,
    });
    if(created.error||!created.data?.id) {
      if(!alreadyVerified) await admin.auth.admin.deleteUser(userId);
      return respond({error:'The staff invitation could not be saved. No staff access has been granted.'},409);
    }
    const appointmentRows = await admin.rpc('set_institution_staff_invitation_appointments', {
      p_invitation_id: created.data.id, p_appointments: appointments,
    });
    if(appointmentRows.error) {
      await admin.rpc('revoke_institution_staff_invitation',{p_actor_id:actorId,p_invitation_id:created.data.id});
      return respond({error:'The staff appointments could not be saved. The invitation has been revoked; review the selected appointments and try again.'},400);
    }
    if(alreadyVerified) {
      const activated=await admin.rpc('finalize_institution_staff_invitation',{p_auth_user_id:userId});
      if(activated.error) return respond({error:'The verified account was saved, but its school access could not be activated. Ask the administrator to retry.'},409);
      const applied=await admin.rpc('apply_institution_staff_invitation_appointments',{p_auth_user_id:userId});
      if(applied.error) return respond({error:'The staff account is active, but its additional appointments could not be applied. Ask the administrator to review the staff record.'},409);
      return respond({status:'active',staffNumber:activated.data.staff_number});
    }
    return respond({status:'invited',staffNumber:created.data.staff_number,expiresAt});
  } catch(error) { return publicError(error); }
});
