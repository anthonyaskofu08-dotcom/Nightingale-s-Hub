import { createClient as createAuthClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { checkRateLimit, clearIdentifierRateLimit, normalizeIdentifier, preflight, rateLimitKeys, readJson, recordRateLimitFailure, respond, serviceClient, syntheticEmail, trustedClientIp } from '../_shared/core.ts';

const failure = () => respond({ error: 'Those account details could not be verified.' }, 400);

Deno.serve(async (request) => {
  const option = preflight(request); if (option) return option;
  const admin = serviceClient();
  let buckets: string[] = [];
  let identifierBucket = '';
  try {
    const body = await readJson(request, 16 * 1024);
    const accountType = body.accountType === 'tutor' ? 'tutor'
      : body.accountType === 'student' ? 'student'
      : body.accountType === 'staff' ? 'staff' : null;
    let institutionId = String(body.institutionId ?? '');
    const schoolCode = accountType === 'staff' || accountType === 'student' ? String(body.schoolCode ?? '').trim().toUpperCase().replace(/\s+/g,'') : '';
    if (accountType === 'student' && schoolCode) {
      const school = await admin.from('institutions').select('id').eq('school_code', schoolCode).maybeSingle();
      institutionId = school.data?.id ?? '';
    }
    const identifier = normalizeIdentifier(accountType === 'staff' ? body.staffNumber : body.identifier);
    const password = String(body.password ?? '');
    if (!accountType || (accountType === 'student' ? !schoolCode : !institutionId && !schoolCode) || !identifier || !password || password.length > 256) return failure();

    const ip = trustedClientIp(request);
    const institutionKey = schoolCode || institutionId;
    identifierBucket = (await rateLimitKeys([`institutional-login:id:${institutionKey}:${accountType}:${identifier}`]))[0];
    buckets = [identifierBucket, ...(ip ? await rateLimitKeys([`institutional-login:institution-ip:${institutionKey}:${ip}`, `institutional-login:ip:${ip}`]) : [])];
    const limit = await checkRateLimit(admin, buckets);
    if (limit.blocked) {
      const seconds = Math.max(1, Math.ceil((new Date(limit.retryAt ?? Date.now()).getTime() - Date.now()) / 1000));
      return respond({ error: 'Those account details could not be verified. Try again later.' }, 429, { 'Retry-After': String(seconds) });
    }

    let eligibleUserId: string | null = null;
    if (accountType === 'staff') {
      const institution = await admin.from('institutions')
        .select('id,status').eq('school_code',schoolCode).maybeSingle();
      if (!institution.error && institution.data && ['published','approved'].includes(institution.data.status)) {
        const staff = await admin.from('institution_staff_directory').select('user_id')
          .eq('institution_id',institution.data.id)
          .eq('normalized_staff_number',identifier).eq('status','active').maybeSingle();
        const userId = staff.data?.user_id;
        if (!staff.error && userId) {
          const [membership, roles, delegated] = await Promise.all([
            admin.from('institution_memberships').select('id')
              .eq('institution_id',institution.data.id).eq('user_id',userId).eq('status','active').maybeSingle(),
            admin.from('role_assignments').select('id,role')
              .eq('institution_id',institution.data.id).eq('user_id',userId).eq('status','active')
              .in('role',['institution_staff','lecturer','tutor']),
            admin.from('institution_staff_access').select('id')
              .eq('institution_id',institution.data.id).eq('user_id',userId).eq('status','active'),
          ]);
          const hasTeachingRole = Boolean(roles.data?.some((row) => row.role === 'lecturer' || row.role === 'tutor'));
          const hasDelegatedStaffRole = Boolean(
            roles.data?.some((row) => row.role === 'institution_staff') && delegated.data?.length
          );
          if (!membership.error && !roles.error && !delegated.error && membership.data && (hasTeachingRole || hasDelegatedStaffRole)) {
            eligibleUserId = userId;
          }
        }
      }
    } else {
      const record = await admin.from('institutional_records')
        .select('account_user_id,verification_status')
        .eq('institution_id', institutionId)
        .eq('account_type', accountType)
        .eq('normalized_identifier', identifier)
        .maybeSingle();
      if (!record.error && record.data?.account_user_id && record.data.verification_status === 'verified') {
        const institution = await admin.from('institutions').select('status').eq('id', institutionId).maybeSingle();
        const role = await admin.from('role_assignments').select('id')
          .eq('user_id', record.data.account_user_id).eq('institution_id', institutionId)
          .in('role', accountType === 'student' ? ['institutional_student'] : ['tutor','lecturer'])
          .eq('status', 'active').maybeSingle();
        const membership = await admin.from('institution_memberships').select('id')
          .eq('user_id', record.data.account_user_id).eq('institution_id', institutionId)
          .eq('status', 'active').maybeSingle();
        if (['published','approved'].includes(institution.data?.status ?? '') && role.data && membership.data) {
          eligibleUserId = record.data.account_user_id;
        }
      }
    }

    // Always execute the Auth password grant, even for an unknown or inactive ID,
    // to reduce identifier timing differences. Failures remain indistinguishable.
    let authIdentity: { email: string } | { phone: string } = { email: syntheticEmail(crypto.randomUUID()) };
    if (eligibleUserId) {
      const user = await admin.auth.admin.getUserById(eligibleUserId);
      if (!user.error && user.data.user?.email && user.data.user.email_confirmed_at) authIdentity = { email: user.data.user.email };
      else if (!user.error && user.data.user?.phone && user.data.user.phone_confirmed_at) authIdentity = { phone: user.data.user.phone };
      else eligibleUserId = null;
    }
    const authClient = createAuthClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: login, error: loginError } = await authClient.auth.signInWithPassword({ ...authIdentity, password });
    if (loginError || !login.session || !eligibleUserId) {
      await recordRateLimitFailure(admin, buckets);
      return failure();
    }
    await clearIdentifierRateLimit(admin, identifierBucket);
    return respond({
      access_token: login.session.access_token,
      refresh_token: login.session.refresh_token,
      expires_at: login.session.expires_at,
    });
  } catch {
    if (buckets.length) { try { await recordRateLimitFailure(admin, buckets); } catch { /* no secrets or credentials are logged */ } }
    return failure();
  }
});
