import { preflight, publicError, requireInstitutionPermission, respond, serviceClient } from '../_shared/core.ts';

Deno.serve(async (request) => {
  const option = preflight(request); if (option) return option;
  try {
    const body = await request.json();
    const id = String(body.id ?? '');
    const kind = body.kind === 'setup' ? 'setup' : body.kind === 'invitation' ? 'invitation' : null;
    if (!id || !kind) return respond({ error: 'Choose a valid pending invitation.' }, 400);

    const service = serviceClient();
    const source = kind === 'invitation'
      ? await service.from('institutional_invitations').select('institution_id,record_id').eq('id', id).maybeSingle()
      : await service.from('institutional_account_tokens').select('institution_id,record_id').eq('id', id).maybeSingle();
    if (source.error || !source.data) return respond({ error: 'The invitation could not be found.' }, 404);

    const record = await service.from('institutional_records').select('account_type').eq('id', source.data.record_id).maybeSingle();
    if (record.error || !record.data) return respond({ error: 'The official record could not be found.' }, 404);
    const permission = record.data.account_type === 'student' ? 'students.manage' : 'staff.manage';
    const { admin, actorId } = await requireInstitutionPermission(request, source.data.institution_id, permission);

    const revoked = await admin.rpc('revoke_institutional_token', { p_actor_id: actorId, p_token_id: id, p_kind: kind });
    if (revoked.error) return respond({ error: 'The invitation could not be revoked.' }, 409);
    return respond({ revoked: true });
  } catch (error) { return publicError(error); }
});
