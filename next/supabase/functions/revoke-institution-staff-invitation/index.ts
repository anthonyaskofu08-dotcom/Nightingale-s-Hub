import { preflight, publicError, readJson, requireAdmin, respond } from '../_shared/core.ts';

Deno.serve(async (request) => {
  const option=preflight(request); if(option)return option;
  try {
    const body=await readJson(request,4096);
    const institutionId=String(body.institutionId??'');
    const invitationId=String(body.invitationId??'');
    if(!institutionId||!invitationId)return respond({error:'Choose a pending staff invitation.'},400);
    const {admin,actorId}=await requireAdmin(request,institutionId);
    const source=await admin.from('institution_staff_invitations').select('institution_id,auth_user_id,status')
      .eq('id',invitationId).eq('institution_id',institutionId).maybeSingle();
    if(source.error||!source.data||source.data.status!=='pending')return respond({error:'Only a pending invitation can be revoked.'},404);
    const result=await admin.rpc('revoke_institution_staff_invitation',{p_actor_id:actorId,p_invitation_id:invitationId});
    if(result.error)return respond({error:'The staff invitation could not be revoked.'},409);
    await admin.auth.admin.updateUserById(source.data.auth_user_id,{ban_duration:'876000h'});
    return respond({revoked:true});
  } catch(error){return publicError(error);}
});
