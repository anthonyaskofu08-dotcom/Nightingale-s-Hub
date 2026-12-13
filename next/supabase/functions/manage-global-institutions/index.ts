import { preflight, respond, serviceClient, userClient } from '../_shared/core.ts';

type InstitutionStatus = 'approved' | 'published' | 'suspended';

async function authorize(request: Request) {
  const caller = userClient(request);
  const { data: auth, error } = await caller.auth.getUser();
  if (error || !auth.user) throw new Error('Sign in with a Global Administrator account.');

  const admin = serviceClient();
  const { data: role, error: roleError } = await admin
    .from('role_assignments')
    .select('id')
    .eq('user_id', auth.user.id)
    .eq('role', 'global_admin')
    .is('institution_id', null)
    .eq('status', 'active')
    .maybeSingle();

  if (roleError || !role) throw new Error('This action is not authorized.');
  return { admin, actorId: auth.user.id };
}

Deno.serve(async (request) => {
  const option = preflight(request);
  if (option) return option;

  if (request.method !== 'POST') {
    return respond({ error: 'Method not allowed.' }, 405);
  }

  try {
    const { admin, actorId } = await authorize(request);
    const body = await request.json();
    const action = String(body.action ?? '');
    const institutionId = String(body.institutionId ?? '').trim();

    if (!institutionId) return respond({ error: 'Select an institution.' }, 400);
    if (!['suspend', 'reactivate'].includes(action)) {
      return respond({ error: 'Choose a supported institution action.' }, 400);
    }

    const { data: institution, error: institutionError } = await admin
      .from('institutions')
      .select('id,name,status')
      .eq('id', institutionId)
      .maybeSingle();

    if (institutionError || !institution) {
      return respond({ error: 'The institution could not be found.' }, 404);
    }

    let previousStatus: InstitutionStatus;
    let nextStatus: InstitutionStatus;

    if (action === 'suspend') {
      if (!['approved', 'published'].includes(institution.status)) {
        return respond({ error: 'Only approved or published institutions can be suspended.' }, 409);
      }
      previousStatus = institution.status as InstitutionStatus;
      nextStatus = 'suspended';
    } else {
      if (institution.status !== 'suspended') {
        return respond({ error: 'Only suspended institutions can be reactivated.' }, 409);
      }

      const { data: suspension, error: suspensionError } = await admin
        .from('audit_events')
        .select('metadata,created_at')
        .eq('target_type', 'institution')
        .eq('target_id', institutionId)
        .eq('action', 'institution_suspended')
        .eq('outcome', 'success')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (suspensionError || !suspension) {
        return respond({ error: 'The original approved or published status cannot be verified. Manual review is required.' }, 409);
      }

      const recorded = suspension.metadata?.previous_status;
      if (recorded !== 'approved' && recorded !== 'published') {
        return respond({ error: 'The recorded prior institution status is invalid. Manual review is required.' }, 409);
      }
      previousStatus = 'suspended';
      nextStatus = recorded;
    }

    const { data: changed, error: updateError } = await admin
      .from('institutions')
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', institutionId)
      .eq('status', institution.status)
      .select('id')
      .maybeSingle();

    if (updateError || !changed) {
      return respond({ error: 'The institution status changed concurrently or could not be updated. Refresh and try again.' }, 409);
    }

    const auditAction = action === 'suspend' ? 'institution_suspended' : 'institution_reactivated';
    const { error: auditError } = await admin.from('audit_events').insert({
      actor_id: actorId,
      institution_id: institutionId,
      action: auditAction,
      target_type: 'institution',
      target_id: institutionId,
      outcome: 'success',
      metadata: {
        institution_name: institution.name,
        previous_status: previousStatus,
        next_status: nextStatus,
      },
    });

    if (auditError) {
      const rollback = await admin.from('institutions')
        .update({ status: institution.status, updated_at: new Date().toISOString() })
        .eq('id', institutionId)
        .eq('status', nextStatus)
        .select('id')
        .maybeSingle();
      if (rollback.error || !rollback.data) {
        return respond({ error: 'The audit record failed and the status rollback could not be confirmed. Manual intervention is required.' }, 500);
      }
      return respond({ error: 'The audit record could not be saved. The status change was rolled back.' }, 500);
    }

    return respond({
      success: true,
      institutionId,
      status: nextStatus,
      previousStatus: institution.status,
    });
  } catch (cause) {
    return respond({
      error: cause instanceof Error ? cause.message : 'The institution action could not be completed.',
    }, 403);
  }
});
