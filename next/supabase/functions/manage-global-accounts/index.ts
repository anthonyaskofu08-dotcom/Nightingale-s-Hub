import { preflight, respond, serviceClient, userClient } from '../_shared/core.ts';

const allowedRoles = [
  'independent_student',
  'institutional_student',
  'tutor',
  'lecturer',
  'institution_admin',
  'institution_finance',
];

const institutionRoles = [
  'institutional_student',
  'tutor',
  'lecturer',
  'institution_admin',
  'institution_finance',
];

async function authorize(request: Request) {
  const caller = userClient(request);
  const { data: auth, error } = await caller.auth.getUser();

  if (error || !auth.user) {
    throw new Error('Sign in with a global administrator account.');
  }

  const admin = serviceClient();
  const { data: role, error: roleError } = await admin
    .from('role_assignments')
    .select('id')
    .eq('user_id', auth.user.id)
    .eq('role', 'global_admin')
    .is('institution_id', null)
    .eq('status', 'active')
    .maybeSingle();

  if (roleError || !role) {
    throw new Error('This action is not authorized.');
  }

  return { admin, actor: auth.user };
}

async function audit(
  admin: ReturnType<typeof serviceClient>,
  actorId: string,
  action: string,
  targetId: string,
  metadata: Record<string, unknown> = {},
) {
  const { error } = await admin.from('audit_events').insert({
    actor_id: actorId,
    action,
    target_type: 'account',
    target_id: targetId,
    outcome: 'success',
    metadata,
  });

  if (error) throw new Error('The account action could not be audited.');
}

Deno.serve(async (request) => {
  const option = preflight(request);
  if (option) return option;

  try {
    if (request.method !== 'POST') {
      return respond({ error: 'Method not allowed.' }, 405);
    }

    const { admin, actor } = await authorize(request);
    const body = await request.json();
    const action = String(body.action ?? '');

    if (action === 'list') {
      const users: Array<Record<string, unknown>> = [];

      let page = 1;

      while (true) {
        const result = await admin.auth.admin.listUsers({
          page,
          perPage: 1000,
        });

        if (result.error) {
          return respond({ error: 'Accounts could not be loaded.' }, 500);
        }

        const batch = result.data.users ?? [];
        users.push(...batch);

        if (batch.length < 1000) break;
        page++;
      }

      const ids = users.map((user) => user.id);
      const [profiles, assignments] = ids.length
        ? await Promise.all([
            admin.from('profiles').select('id,display_name').in('id', ids),
            admin.from('role_assignments')
              .select('id,user_id,role,institution_id,status,created_at')
              .in('user_id', ids),
          ])
        : [
            { data: [], error: null },
            { data: [], error: null },
          ];

      if (profiles.error || assignments.error) {
        return respond({ error: 'Account details could not be loaded.' }, 500);
      }

      const profileMap = new Map(
        (profiles.data ?? []).map((profile) => [profile.id, profile]),
      );

      const roleMap = new Map<string, unknown[]>();
      for (const assignment of assignments.data ?? []) {
        const current = roleMap.get(assignment.user_id) ?? [];
        current.push({
          id: assignment.id,
          role: assignment.role,
          institution_id: assignment.institution_id,
          status: assignment.status,
          created_at: assignment.created_at,
        });
        roleMap.set(assignment.user_id, current);
      }

      return respond({
        accounts: users.map((user) => ({
          id: user.id,
          email: user.email ?? '',
          created_at: user.created_at,
          last_sign_in_at: user.last_sign_in_at ?? null,
          display_name: profileMap.get(user.id)?.display_name ?? '',
          roles: roleMap.get(user.id) ?? [],
          banned_until: user.banned_until ?? null,
        })),
      });
    }

    if (action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const displayName = String(body.displayName ?? '').trim();
      const role = String(body.role ?? '');
      const institutionId = String(body.institutionId ?? '').trim() || null;

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return respond({ error: 'Enter a valid email address.' }, 400);
      }

      if (password.length < 10) {
        return respond({ error: 'The password must contain at least 10 characters.' }, 400);
      }

      if (!displayName || displayName.length > 150) {
        return respond({ error: 'Enter a valid account name.' }, 400);
      }

      if (!allowedRoles.includes(role)) {
        return respond({ error: 'Choose a valid account type.' }, 400);
      }

      if (institutionRoles.includes(role) && !institutionId) {
        return respond({ error: 'An institution ID is required for this account type.' }, 400);
      }

      if (!institutionRoles.includes(role) && institutionId) {
        return respond({ error: 'This account type cannot be assigned to an institution.' }, 400);
      }

      if (institutionId) {
        const institution = await admin
          .from('institutions')
          .select('id')
          .eq('id', institutionId)
          .maybeSingle();

        if (institution.error || !institution.data) {
          return respond({ error: 'The selected institution could not be found.' }, 400);
        }
      }

      const created = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: displayName },
      });

      if (created.error || !created.data.user) {
        return respond({
          error: created.error?.message ?? 'The account could not be created.',
        }, 409);
      }

      const userId = created.data.user.id;

      const profile = await admin.from('profiles').upsert({
        id: userId,
        display_name: displayName,
      });

      const assignment = profile.error
        ? { error: profile.error }
        : await admin.from('role_assignments').insert({
            user_id: userId,
            role,
            institution_id: institutionId,
            status: 'active',
            granted_by: actor.id,
          });

      if (profile.error || assignment.error) {
        await admin.auth.admin.deleteUser(userId);
        return respond({ error: 'Account setup failed. The incomplete account was rolled back.' }, 500);
      }

      try {
        await audit(admin, actor.id, 'account_created', userId, {
          role,
          institution_id: institutionId,
        });
      } catch {
        await admin.auth.admin.deleteUser(userId);
        return respond({
          error: 'Account creation was rolled back because the audit record could not be saved.',
        }, 500);
      }

      return respond({ created: true, userId });
    }

    const userId = String(body.userId ?? '').trim();

    if (!userId) {
      return respond({ error: 'Select an account.' }, 400);
    }

    if (userId === actor.id && ['suspend', 'remove'].includes(action)) {
      return respond({ error: 'You cannot suspend or remove your own account.' }, 400);
    }

    const targetRoles = await admin
      .from('role_assignments')
      .select('id,role,status')
      .eq('user_id', userId);

    if (targetRoles.error) {
      return respond({ error: 'The account roles could not be checked.' }, 500);
    }

    if ((targetRoles.data ?? []).some((item) => item.role === 'global_admin')) {
      return respond({ error: 'Global administrator accounts cannot be changed through this screen.' }, 403);
    }

    const target = await admin.auth.admin.getUserById(userId);

    if (target.error || !target.data.user) {
      return respond({ error: 'The selected account could not be found.' }, 404);
    }

    if (action === 'suspend') {
      const suspendedRoleIds = (targetRoles.data ?? [])
        .filter((item) => item.status === 'active')
        .map((item) => item.id);

      if (suspendedRoleIds.length) {
        const changedRoles = await admin
          .from('role_assignments')
          .update({ status: 'suspended' })
          .eq('user_id', userId)
          .in('id', suspendedRoleIds);

        if (changedRoles.error) {
          return respond({ error: 'The account roles could not be suspended.' }, 500);
        }
      }

      const banned = await admin.auth.admin.updateUserById(userId, {
        ban_duration: '876000h',
      });

      if (banned.error) {
        if (suspendedRoleIds.length) {
          await admin.from('role_assignments')
            .update({ status: 'active' })
            .eq('user_id', userId)
            .in('id', suspendedRoleIds);
        }

        return respond({ error: 'The account could not be suspended.' }, 500);
      }

      try {
        await audit(admin, actor.id, 'account_suspended', userId, {
          suspended_role_assignment_ids: suspendedRoleIds,
        });
      } catch {
        await admin.auth.admin.updateUserById(userId, {
          ban_duration: 'none',
        });

        if (suspendedRoleIds.length) {
          await admin.from('role_assignments')
            .update({ status: 'active' })
            .eq('user_id', userId)
            .in('id', suspendedRoleIds);
        }

        return respond({
          error: 'Suspension was rolled back because the audit record could not be saved.',
        }, 500);
      }

      return respond({ updated: true });
    }

    if (action === 'activate') {
      const lastSuspension = await admin
        .from('audit_events')
        .select('metadata')
        .eq('action', 'account_suspended')
        .eq('target_type', 'account')
        .eq('target_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lastSuspension.error) {
        return respond({ error: 'The previous account suspension could not be checked.' }, 500);
      }

      const suspensionMetadata = lastSuspension.data?.metadata as
        Record<string, unknown> | undefined;

      const previousRoleIds = Array.isArray(
        suspensionMetadata?.suspended_role_assignment_ids,
      )
        ? suspensionMetadata.suspended_role_assignment_ids.filter(
            (id): id is string => typeof id === 'string',
          )
        : [];

      const enabled = await admin.auth.admin.updateUserById(userId, {
        ban_duration: 'none',
      });

      if (enabled.error) {
        return respond({ error: 'The account could not be reactivated.' }, 500);
      }

      if (previousRoleIds.length) {
        const restored = await admin
          .from('role_assignments')
          .update({ status: 'active' })
          .eq('user_id', userId)
          .eq('status', 'suspended')
          .in('id', previousRoleIds);

        if (restored.error) {
          await admin.auth.admin.updateUserById(userId, {
            ban_duration: '876000h',
          });

          return respond({ error: 'The account roles could not be reactivated.' }, 500);
        }
      }

      try {
        await audit(admin, actor.id, 'account_activated', userId, {
          restored_role_assignment_ids: previousRoleIds,
        });
      } catch {
        if (previousRoleIds.length) {
          await admin.from('role_assignments')
            .update({ status: 'suspended' })
            .eq('user_id', userId)
            .in('id', previousRoleIds);
        }

        await admin.auth.admin.updateUserById(userId, {
          ban_duration: '876000h',
        });

        return respond({
          error: 'Reactivation was rolled back because the audit record could not be saved.',
        }, 500);
      }

      return respond({ updated: true });
    }
    if (action === 'remove') {
      const auditRecord = await admin.from('audit_events').insert({
        actor_id: actor.id,
        action: 'account_removed',
        target_type: 'account',
        target_id: userId,
        outcome: 'pending',
        metadata: {
          email: target.data.user.email ?? '',
        },
      }).select('id').single();

      if (auditRecord.error || !auditRecord.data) {
        return respond({
          error: 'The account removal could not be audited, so no deletion was attempted.',
        }, 500);
      }

      const removed = await admin.auth.admin.deleteUser(userId);

      if (removed.error) {
        const auditUpdate = await admin.from('audit_events')
          .update({
            outcome: 'failure',
            metadata: {
              email: target.data.user.email ?? '',
              error: removed.error.message,
            },
          })
          .eq('id', auditRecord.data.id);

        if (auditUpdate.error) {
          return respond({
            error: 'Account removal failed, and its audit outcome could not be updated.',
          }, 500);
        }

        return respond({ error: 'The account could not be removed.' }, 500);
      }

      const auditUpdate = await admin.from('audit_events')
        .update({ outcome: 'success' })
        .eq('id', auditRecord.data.id);

      if (auditUpdate.error) {
        return respond({
          error: 'The account was removed, but its audit outcome could not be updated. Review the pending audit record.',
        }, 500);
      }

      return respond({ removed: true });
    }

    return respond({ error: 'Choose a valid account action.' }, 400);
  } catch (cause) {
    const message = cause instanceof Error
      ? cause.message
      : 'The account operation could not be completed.';

    const status = message.includes('not authorized') ? 403
      : message.includes('Sign in') ? 401
      : 400;

    return respond({ error: message }, status);
  }
});
