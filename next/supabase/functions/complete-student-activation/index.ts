import { hashToken, normalizeIdentifier, preflight, rateLimitKeys, readJson, recordRateLimitFailure, clearIdentifierRateLimit, respond, serviceClient, trustedClientIp, randomToken } from '../_shared/core.ts';

const invalid = () => respond({ error: 'The activation code or official student details could not be verified.' }, 400);

function normalizePhone(value: unknown): string {
  const raw = String(value ?? '').trim().replace(/[()\s-]/g, '');
  if (!raw) return '';
  if (/^0[17]\d{8}$/.test(raw)) return '+254' + raw.slice(1);
  if (/^254[17]\d{8}$/.test(raw)) return '+' + raw;
  return raw;
}

Deno.serve(async (request) => {
  const option = preflight(request); if (option) return option;
  const admin = serviceClient();
  let buckets: string[] = [];
  let identifierBucket = '';
  try {
    const body = await readJson(request, 8 * 1024);
    const schoolCode = String(body.schoolCode ?? '').trim().toUpperCase().replace(/\s+/g, '');
    const admissionNumber = normalizeIdentifier(body.admissionNumber);
    const channel = body.channel === 'phone' ? 'phone' : body.channel === 'email' ? 'email' : null;
    const code = String(body.code ?? '').trim();
    const password = String(body.password ?? '');
    if (!schoolCode || !admissionNumber || !channel || !/^\d{6}$/.test(code) || password.length < 10 || password.length > 256) return invalid();

    const ip = trustedClientIp(request);
    identifierBucket = (await rateLimitKeys([`student-activation:verify:${schoolCode}:${admissionNumber}`]))[0];
    buckets = [identifierBucket, ...(ip ? await rateLimitKeys([`student-activation:verify-ip:${ip}`]) : [])];
    const limit = await checkRateLimit(admin, buckets);
    if (limit.blocked) return respond({ error: 'Too many attempts. Wait before requesting another code.' }, 429, { 'Retry-After': '60' });

    const institution = await admin.from('institutions').select('id,status').eq('school_code', schoolCode).maybeSingle();
    if (institution.error || !institution.data || institution.data.status !== 'published') {
      await recordRateLimitFailure(admin, buckets); return invalid();
    }
    const record = await admin.from('institutional_records')
      .select('id,current_data,verification_status,account_user_id')
      .eq('institution_id', institution.data.id).eq('account_type', 'student')
      .eq('normalized_identifier', admissionNumber).maybeSingle();
    if (record.error || !record.data || record.data.account_user_id || record.data.verification_status !== 'verified') {
      await recordRateLimitFailure(admin, buckets); return invalid();
    }

    let identity: { email: string } | { phone: string };
    let verifyType: 'email' | 'sms';
    if (channel === 'email') {
      const email = String(record.data.current_data?.official_email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { await recordRateLimitFailure(admin, buckets); return invalid(); }
      identity = { email }; verifyType = 'email';
    } else {
      const phone = normalizePhone(record.data.current_data?.official_phone);
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) { await recordRateLimitFailure(admin, buckets); return invalid(); }
      identity = { phone }; verifyType = 'sms';
    }

    const verified = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/verify`, {
      method: 'POST',
      headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY')!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: verifyType, ...identity, token: code }),
    });
    if (!verified.ok) { await recordRateLimitFailure(admin, buckets); return invalid(); }
    const session = await verified.json();
    const userId = String(session?.user?.id ?? '');
    if (!userId || !session?.access_token || !session?.refresh_token) { await recordRateLimitFailure(admin, buckets); return invalid(); }

    const validation = await admin.rpc('validate_institutional_student_activation_from_otp', {
      p_record_id: record.data.id,
      p_user_id: userId,
      p_channel: channel,
    });
    if (validation.error || validation.data !== true) { await recordRateLimitFailure(admin, buckets); return invalid(); }

    const updated = await admin.auth.admin.updateUserById(userId, {
      password,
      user_metadata: { ...(session.user.user_metadata ?? {}), display_name: String(record.data.current_data?.full_name ?? '').trim(), registration_path: 'institutional_student_activation' },
    });
    if (updated.error) { await recordRateLimitFailure(admin, buckets); return invalid(); }

    const tokenHash = await hashToken(randomToken());
    const activated = await admin.rpc('activate_institutional_student_from_otp', {
      p_record_id: record.data.id,
      p_user_id: userId,
      p_channel: channel,
      p_token_hash: tokenHash,
      p_display_name: String(record.data.current_data?.full_name ?? '').trim(),
    });
    if (activated.error) { await recordRateLimitFailure(admin, buckets); return invalid(); }

    await clearIdentifierRateLimit(admin, identifierBucket);
    return respond({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at,
    });
  } catch {
    if (buckets.length) { try { await recordRateLimitFailure(admin, buckets); } catch { /* Never log student identifiers, passwords or OTPs. */ } }
    return invalid();
  }
});
