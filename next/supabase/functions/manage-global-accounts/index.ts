import { preflight, readJson, respond, serviceClient, userClient } from '../_shared/core.ts';

const allowedRoles = [
  'independent_student',
  'tutor',
  'lecturer',
  'institution_admin',
  'institution_finance',
];

const institutionRoles = [
  'tutor',
  'lecturer',
  'institution_admin',
  'institution_finance',
];

const AUTH_BAN_DURATION = '876000h';
const ACCOUNT_PAGE_SIZE = 1000;
const QUERY_BATCH_SIZE = 100;
const QUERY_PAGE_SIZE = 1000;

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

async function setRoleStatuses(
  admin: ReturnType<typeof serviceClient>,
  userId: string,
  roleIds: string[],
  fromStatus: string,
  toStatus: string,
) {
  if (!roleIds.length) return { ok: true, changedIds: [] as string[] };

  const { data, error } = await admin
    .from('role_assignments')
    .update({ status: toStatus })
    .eq('user_id', userId)
    .eq('status', fromStatus)
    .in('id', roleIds)
    .select('id');

  const changedIds = (data ?? []).map((row) => row.id as string);
  return {
    ok: !error && changedIds.length === roleIds.length,
    changedIds,
  };
}

async function rollbackRoleStatuses(
  admin: ReturnType<typeof serviceClient>,
  userId: string,
  roleIds: string[],
  fromStatus: string,
  toStatus: string,
) {
  if (!roleIds.length) return true;
  const result = await setRoleStatuses(admin, userId, roleIds, fromStatus, toStatus);
  return result.ok;
}

async function listAccounts(admin: ReturnType<typeof serviceClient>) {
  const users = [];
  let page = 1;

  while (true) {
    const result = await admin.auth.admin.listUsers({
      page,
      perPage: ACCOUNT_PAGE_SIZE,
    });

    if (result.error) {
      throw new Error('Accounts could not be loaded.');
    }

    const batch = result.data.users ?? [];
    users.push(...batch);
    if (batch.length < ACCOUNT_PAGE_SIZE) break;
    page += 1;
  }

  const profileMap = new Map<string, string>();
  const roleMap = new Map<string, Array<Record<string, unknown>>>();
  const ids = users.map((user) => user.id);

  for (let offset = 0; offset < ids.length; offset += QUERY_BATCH_SIZE) {
    const batchIds = ids.slice(offset, offset + QUERY_BATCH_SIZE);
    const profiles = await admin
      .from('profiles')
      .select('id,display_name')
      .in('id', batchIds);

    if (profiles.error) {
      throw new Error('Account profiles could not be loaded.');
    }

    for (const profile of profiles.data ?? []) {
      profileMap.set(profile.id, profile.display_name ?? '');
    }

    let rangeStart = 0;
    while (true) {
      const assignments = await admin
        .from('role_assignments')
        .select('id,user_id,role,institution_id,status,created_at')
        .in('user_id', batchIds)
        .order('created_at', { ascending: true })
        .range(rangeStart, rangeStart + QUERY_PAGE_SIZE - 1);

      if (assignments.error) {
        throw new Error('Account roles could not be loaded.');
      }

      const rows = assignments.data ?? [];
      for (const assignment of rows) {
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

      if (rows.length < QUERY_PAGE_SIZE) break;
      rangeStart += QUERY_PAGE_SIZE;
    }
  }

  return users.map((user) => ({
    id: user.id,
    email: user.email ?? '',
    created_at: user.created_at,
    last_sign_in_at: user.last_sign_in_at ?? null,
    display_name: profileMap.get(user.id) ?? '',
    roles: roleMap.get(user.id) ?? [],
    banned_until: user.banned_until ?? null,
  }));
}

async function rollbackCreatedAccount(
  admin: ReturnType<typeof serviceClient>,
  userId: string,
) {
  const roleDelete = await admin.from('role_assignments').delete().eq('user_id', userId);
  const profileDelete = await admin.from('profiles').delete().eq('id', userId);
  const authDelete = await admin.auth.admin.deleteUser(userId);
  return !roleDelete.error && !profileDelete.error && !authDelete.error;
}

function isCurrentlyBanned(user: { banned_until?: string | null }) {
  if (!user.banned_until) return false;
  const until = new Date(user.banned_until).getTime();
  return Number.isFinite(until) && until > Date.now();
}

Deno.serve(async (request) => {
  const option = preflight(request);
  if (option) return option;

  if (request.method !== 'POST') {
    return respond({ error: 'Method not allowed.' }, 405);
  }

  try {
    const { admin, actor } = await authorize(request);
    const body = await readJson(request, 64 * 1024);
    const action = String(body.action ?? '');

    if (action === 'list') {
      const accounts = await listAccounts(admin);
      return respond({ accounts });
    }

    if (action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const displayName = String(body.displayName ?? '').trim();
      const role = String(body.role ?? '');
      const institutionId = String(body.institutionId ?? '').trim() || null;

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
        return respond({ error: 'Enter a valid email address.' }, 400);
      }

      if (password.length < 10 || password.length > 128) {
        return respond({ error: 'The password must contain between 10 and 128 characters.' }, 400);
      }

      if (!displayName || displayName.length > 150) {
        return respond({ error: 'Enter a valid account name.' }, 400);
      }

      if (!allowedRoles.includes(role)) {
        return respond({ error: 'Choose a supported account type. Institutional student enrolment is managed through the institution workflow.' }, 400);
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
          .select('id,status')
          .eq('id', institutionId)
          .maybeSingle();

        if (institution.error || !institution.data) {
          return respond({ error: 'The selected institution could not be found.' }, 400);
        }
        if (!['approved', 'published'].includes(institution.data.status)) {
          return respond({ error: 'Accounts cannot be provisioned for an institution that is not approved or published.' }, 409);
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
        const rolledBack = await rollbackCreatedAccount(admin, userId);
        return respond({
          error: rolledBack
            ? 'Account setup failed. The incomplete account was rolled back.'
            : 'Account setup failed and automatic rollback was incomplete. Manual review is required.',
        }, 500);
      }

      try {
        await audit(admin, actor.id, 'account_created', userId, {
          role,
          institution_id: institutionId,
        });
      } catch {
        const rolledBack = await rollbackCreatedAccount(admin, userId);
        return respond({
          error: rolledBack
            ? 'Account creation was rolled back because the audit record could not be saved.'
            : 'The audit record failed and account rollback was incomplete. Manual review is required.',
        }, 500);
      }

      return respond({ created: true, userId });
    }

    const userId = String(body.userId ?? '').trim();
    if (!userId) return respond({ error: 'Select an account.' }, 400);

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
      if (isCurrentlyBanned(target.data.user)) {
        return respond({ error: 'This account is already suspended.' }, 409);
      }

      const roleIds = (targetRoles.data ?? [])
        .filter((item) => item.status === 'active')
        .map((item) => item.id as string);

      const changed = await setRoleStatuses(admin, userId, roleIds, 'active', 'suspended');
      if (!changed.ok) {
        const rolledBack = await rollbackRoleStatuses(admin, userId, changed.changedIds, 'suspended', 'active');
        return respond({
          error: rolledBack
            ? 'Account roles changed concurrently. Refresh the account and try again.'
            : 'Account role suspension was partial and rollback could not be confirmed. Manual review is required.',
        }, 409);
      }

      const banned = await admin.auth.admin.updateUserById(userId, {
        ban_duration: AUTH_BAN_DURATION,
      });

      if (banned.error) {
        const rolledBack = await rollbackRoleStatuses(admin, userId, changed.changedIds, 'suspended', 'active');
        return respond({
          error: rolledBack
            ? 'The account could not be suspended. Its role changes were rolled back.'
            : 'The account could not be suspended and role rollback could not be confirmed. Manual review is required.',
        }, 500);
      }

      try {
        await audit(admin, actor.id, 'account_suspended', userId, {
          suspended_role_assignment_ids: changed.changedIds,
        });
      } catch {
        const unbanned = await admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
        const rolesRestored = await rollbackRoleStatuses(admin, userId, changed.changedIds, 'suspended', 'active');
        return respond({
          error: !unbanned.error && rolesRestored
            ? 'Suspension was rolled back because the audit record could not be saved.'
            : 'The audit record failed and suspension rollback could not be fully confirmed. Manual review is required.',
        }, 500);
      }

      return respond({ updated: true });
    }

    if (action === 'activate') {
      if (!isCurrentlyBanned(target.data.user)) {
        return respond({ error: 'This account is not currently suspended.' }, 409);
      }

      const lastLifecycleEvent = await admin
        .from('audit_events')
        .select('action,outcome,metadata,created_at')
        .eq('target_type', 'account')
        .eq('target_id', userId)
        .in('action', ['account_suspended', 'account_activated'])
        .eq('outcome', 'success')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lastLifecycleEvent.error || !lastLifecycleEvent.data ||
          lastLifecycleEvent.data.action !== 'account_suspended') {
        return respond({ error: 'The latest account lifecycle event does not confirm an outstanding suspension. Manual review is required.' }, 409);
      }

      const metadata = lastLifecycleEvent.data.metadata as Record<string, unknown> | null;
      const roleIdsValue = metadata?.suspended_role_assignment_ids;
      if (!Array.isArray(roleIdsValue) ||
          roleIdsValue.some((id) => typeof id !== 'string')) {
        return respond({ error: 'The suspension record does not contain a valid role snapshot. Manual review is required.' }, 409);
      }
      const previousRoleIds = [...new Set(roleIdsValue as string[])];

      const currentRoleMap = new Map((targetRoles.data ?? []).map((item) => [item.id, item.status]));
      if (previousRoleIds.some((id) => currentRoleMap.get(id) !== 'suspended')) {
        return respond({ error: 'The original role state has changed since suspension. Manual review is required.' }, 409);
      }

      const restored = await setRoleStatuses(admin, userId, previousRoleIds, 'suspended', 'active');
      if (!restored.ok) {
        const rolledBack = await rollbackRoleStatuses(admin, userId, restored.changedIds, 'active', 'suspended');
        return respond({
          error: rolledBack
            ? 'Account roles changed concurrently. Refresh and try again.'
            : 'Account reactivation was partial and role rollback could not be confirmed. Manual review is required.',
        }, 409);
      }

      const enabled = await admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
      if (enabled.error) {
        const rolesSuspended = await rollbackRoleStatuses(admin, userId, restored.changedIds, 'active', 'suspended');
        return respond({
          error: rolesSuspended
            ? 'The account could not be reactivated. Its role changes were rolled back.'
            : 'The account could not be reactivated and role rollback could not be confirmed. Manual review is required.',
        }, 500);
      }

      try {
        await audit(admin, actor.id, 'account_activated', userId, {
          restored_role_assignment_ids: restored.changedIds,
        });
      } catch {
        const banned = await admin.auth.admin.updateUserById(userId, {
          ban_duration: AUTH_BAN_DURATION,
        });
        const rolesSuspended = await rollbackRoleStatuses(admin, userId, restored.changedIds, 'active', 'suspended');
        return respond({
          error: !banned.error && rolesSuspended
            ? 'Reactivation was rolled back because the audit record could not be saved.'
            : 'The audit record failed and reactivation rollback could not be fully confirmed. Manual review is required.',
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
        metadata: { email: target.data.user.email ?? '' },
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
          .eq('id', auditRecord.data.id)
          .eq('outcome', 'pending');

        return respond({
          error: auditUpdate.error
            ? 'Account removal failed and its pending audit record could not be reconciled. Manual review is required.'
            : 'The account could not be removed.',
        }, 500);
      }

      const auditUpdate = await admin.from('audit_events')
        .update({ outcome: 'success' })
        .eq('id', auditRecord.data.id)
        .eq('outcome', 'pending');

      if (auditUpdate.error) {
        return respond({
          removed: true,
          auditReconciliationRequired: true,
          message: 'The account was removed, but its audit record remains pending and requires reconciliation.',
        }, 200);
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
      : message === 'payload too large' || message === 'invalid request' ? 400
      : message === 'Accounts could not be loaded.' ||
        message === 'Account profiles could not be loaded.' ||
        message === 'Account roles could not be loaded.' ? 500
      : 400;
    return respond({ error: message }, status);
  }
});
