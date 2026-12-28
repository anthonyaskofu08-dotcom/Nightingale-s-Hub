import { preflight, publicError, readJson, requireInstitutionPermission, respond } from '../_shared/core.ts';

Deno.serve(async (request) => {
  const option = preflight(request); if (option) return option;
  try {
    const body = await readJson(request, 8 * 1024);
    const institutionId = String(body.institutionId ?? '');
    const recordId = String(body.recordId ?? '');
    const action = body.action === 'suspend' || body.action === 'reinstate' || body.action === 'revoke' ? body.action : '';
    const reason = String(body.reason ?? '').trim();
    if (!institutionId || !recordId || !action || reason.length < 3 || reason.length > 500) {
      return respond({ error: 'Provide a student record, access action and reason.' }, 400);
    }
    const { admin, actorId, institutionId: scopedInstitutionId } =
      await requireInstitutionPermission(request, institutionId, 'students.manage');
    const { data, error } = await admin.rpc('manage_institutional_student_status', {
      p_institution_id: scopedInstitutionId,
      p_record_id: recordId,
      p_action: action,
      p_reason: reason,
      p_actor_id: actorId,
    });
    if (error) return publicError(error);
    return respond({ success: true, accessStatus: data });
  } catch (error) {
    return publicError(error);
  }
});
