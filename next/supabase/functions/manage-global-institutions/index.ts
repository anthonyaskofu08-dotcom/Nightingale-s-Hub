import { preflight, readJson, respond, serviceClient, userClient } from '../_shared/core.ts';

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
    const body = await readJson(request, 16 * 1024);
    const action = String(body.action ?? '');
    if (action === 'create_with_admin') {
      const name = String(body.name ?? '').trim();
      const institutionType = String(body.institutionType ?? '').trim();
      const location = String(body.location ?? '').trim();
      const officialContact = String(body.officialContact ?? '').trim();
      const adminName = String(body.adminName ?? '').trim();
      const adminEmail = String(body.adminEmail ?? '').trim().toLowerCase();
      if (!name || name.length > 180 || !institutionType || institutionType.length > 80 ||
          !location || location.length > 180 || !officialContact || officialContact.length > 254 ||
          !adminName || adminName.length > 150 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) || adminEmail.length > 254) {
        return respond({ error: 'Complete the school and administrator details with a valid email.' }, 400);
      }

      // Supabase Auth Admin exposes paginated listUsers rather than getUserByEmail.
      // Check every page so an existing account is never silently re-invited or duplicated.
      let existingAccount = false;
      for (let page = 1; ; page += 1) {
        const users = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (users.error) {
          return respond({ error: 'Existing administrator accounts could not be checked. No school was created.' }, 500);
        }
        const pageUsers = users.data.users ?? [];
        if (pageUsers.some((user) => user.email?.trim().toLowerCase() === adminEmail)) {
          existingAccount = true;
          break;
        }
        if (pageUsers.length < 1000) break;
      }
      if (existingAccount) {
        return respond({ error: 'That email already belongs to an account. Use the existing-account access workflow instead of sending a new invitation.' }, 409);
      }

      const createdInstitution = await admin.from('institutions').insert({
        name, institution_type: institutionType, location, official_contact: officialContact,
        status: 'published', updated_at: new Date().toISOString(),
      }).select('id,school_code').single();
      if (createdInstitution.error || !createdInstitution.data) {
        return respond({ error: 'The school record could not be created.' }, 500);
      }
      const institutionId = createdInstitution.data.id as string;

      const invitation = await admin.auth.admin.inviteUserByEmail(adminEmail, {
        data: { display_name: adminName, institution_id: institutionId, invited_role: 'institution_admin' },
      });
      if (invitation.error || !invitation.data.user) {
        await admin.from('institutions').delete().eq('id', institutionId);
        return respond({ error: invitation.error?.message ?? 'The administrator invitation could not be sent.' }, 502);
      }
      const adminUserId = invitation.data.user.id;
      const profile = await admin.from('profiles').upsert({ id: adminUserId, display_name: adminName });
      const assignment = profile.error ? { error: profile.error } : await admin.from('role_assignments').insert({
        user_id: adminUserId, role: 'institution_admin', institution_id: institutionId,
        status: 'active', granted_by: actorId,
      });
      const membership = profile.error || assignment.error ? { error: profile.error ?? assignment.error } : await admin
        .from('institution_memberships')
        .insert({ user_id: adminUserId, institution_id: institutionId, status: 'active' });
      if (profile.error || assignment.error || membership.error) {
        await admin.from('institution_memberships').delete().eq('user_id', adminUserId).eq('institution_id', institutionId);
        await admin.from('role_assignments').delete().eq('user_id', adminUserId).eq('institution_id', institutionId);
        await admin.auth.admin.deleteUser(adminUserId);
        await admin.from('institutions').delete().eq('id', institutionId);
        return respond({ error: 'School setup could not be completed. The incomplete school and invitation were rolled back.' }, 500);
      }
      const audit = await admin.from('audit_events').insert({
        actor_id: actorId, institution_id: institutionId, action: 'institution_created_with_admin',
        target_type: 'institution', target_id: institutionId, outcome: 'success',
        metadata: { institution_name: name, administrator_email: adminEmail, administrator_user_id: adminUserId },
      });
      if (audit.error) {
        await admin.from('institution_memberships').delete().eq('user_id', adminUserId).eq('institution_id', institutionId);
        await admin.from('role_assignments').delete().eq('user_id', adminUserId).eq('institution_id', institutionId);
        await admin.auth.admin.deleteUser(adminUserId);
        await admin.from('institutions').delete().eq('id', institutionId);
        return respond({ error: 'The audit record could not be saved. The school setup was rolled back.' }, 500);
      }
      return respond({ success: true, institutionId, schoolCode: createdInstitution.data.school_code, administratorUserId: adminUserId, invitationSent: true });
    }

    const institutionId = String(body.institutionId ?? '').trim();

    if (!institutionId || institutionId.length > 100) {
      return respond({ error: 'Select a valid institution.' }, 400);
    }
    if (!['suspend', 'reactivate'].includes(action)) {
      return respond({ error: 'Choose a supported institution action.' }, 400);
    }

    const { data: institution, error: institutionError } = await admin
      .from('institutions')
      .select('id,name,status')
      .eq('id', institutionId)
      .maybeSingle();

    if (institutionError) {
      return respond({ error: 'The institution status could not be checked.' }, 500);
    }
    if (!institution) {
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

      // Reactivation must correspond to the latest successful lifecycle event.
      // An older suspension record must never override a later status decision.
      const { data: latestEvent, error: lifecycleError } = await admin
        .from('audit_events')
        .select('action,metadata,created_at')
        .eq('target_type', 'institution')
        .eq('target_id', institutionId)
        .in('action', ['institution_suspended', 'institution_reactivated'])
        .eq('outcome', 'success')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lifecycleError || !latestEvent || latestEvent.action !== 'institution_suspended') {
        return respond({ error: 'The latest institution history does not confirm an outstanding suspension. Manual review is required.' }, 409);
      }

      const metadata = latestEvent.metadata as Record<string, unknown> | null;
      const recordedPrevious = metadata?.previous_status;
      const recordedNext = metadata?.next_status;

      if ((recordedPrevious !== 'approved' && recordedPrevious !== 'published') ||
          recordedNext !== 'suspended') {
        return respond({ error: 'The recorded prior institution status is invalid. Manual review is required.' }, 409);
      }

      previousStatus = 'suspended';
      nextStatus = recordedPrevious;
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
    const message = cause instanceof Error ? cause.message : 'The institution action could not be completed.';
    const status = message === 'unauthorized' || message.startsWith('Sign in') ? 401
      : message.includes('not authorized') ? 403
      : message === 'payload too large' || message === 'invalid request' ? 400
      : 500;
    return respond({ error: message }, status);
  }
});
