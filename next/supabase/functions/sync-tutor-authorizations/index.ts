import { preflight, respond, serviceClient, userClient, requireInstitutionPermission } from '../_shared/core.ts';

Deno.serve(async (request) => {
  const option = preflight(request); if (option) return option;
  try {
    const caller = userClient(request);
    const { data: auth, error } = await caller.auth.getUser();
    if (error || !auth.user) return respond({ error: 'Sign in to continue.' }, 401);
    const body = await request.json();
    const recordId = String(body.recordId ?? '');
    const service = serviceClient();
    const { data: record, error: recordError } = await service
      .from('institutional_records')
      .select('institution_id')
      .eq('id', recordId)
      .maybeSingle();
    if (recordError || !record) return respond({ error: 'The staff record could not be found.' }, 404);
    const { admin, actorId } = await requireInstitutionPermission(request, record.institution_id, 'staff.manage');
    const result = await admin.rpc('sync_tutor_authorizations', { p_actor_id: actorId, p_record_id: recordId });
    if (result.error) return respond({ error: 'Verified tutor subjects could not be applied. Check the record and institution permissions.' }, 409);
    return respond({ updatedSubjects: result.data });
  } catch { return respond({ error: 'Verified tutor subjects could not be applied.' }, 400); }
});
