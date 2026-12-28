import { checkRateLimit, normalizeIdentifier, preflight, rateLimitKeys, readJson, recordRateLimitFailure, respond, serviceClient, trustedClientIp } from '../_shared/core.ts';

const generic = (deliveryChannel?: 'email' | 'phone') => respond({ accepted: true, ...(deliveryChannel ? { deliveryChannel } : {}), message: 'If these details match an authorised student record, a one-time code has been sent to the official contact on file.' });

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
  try {
    const body = await readJson(request, 8 * 1024);
    const schoolCode = String(body.schoolCode ?? '').trim().toUpperCase().replace(/\s+/g, '');
    const admissionNumber = normalizeIdentifier(body.admissionNumber);
    const channel = body.channel === 'phone' ? 'phone' : body.channel === 'email' ? 'email' : null;
    if (!schoolCode || !admissionNumber || !channel) return generic();

    const ip = trustedClientIp(request);
    buckets = await rateLimitKeys([
      `student-activation:request:${schoolCode}:${admissionNumber}`,
      ...(ip ? [`student-activation:request-ip:${ip}`] : []),
    ]);
    const limit = await checkRateLimit(admin, buckets);
    if (limit.blocked) return respond({ error: 'Too many code requests. Wait before trying again.' }, 429, { 'Retry-After': '60' });

    const institution = await admin.from('institutions').select('id,status').eq('school_code', schoolCode).maybeSingle();
    if (institution.error || !institution.data || !['published','approved'].includes(institution.data.status)) {
      await recordRateLimitFailure(admin, buckets); return generic();
    }
    const record = await admin.from('institutional_records')
      .select('id,current_data,verification_status,account_user_id')
      .eq('institution_id', institution.data.id).eq('account_type', 'student')
      .eq('normalized_identifier', admissionNumber).maybeSingle();
    if (record.error || !record.data || record.data.account_user_id || record.data.verification_status !== 'verified') {
      await recordRateLimitFailure(admin, buckets); return generic();
    }

    const email = String(record.data.current_data?.official_email ?? '').trim().toLowerCase();
    const phone = normalizePhone(record.data.current_data?.official_phone);
    const hasEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const hasPhone = /^\+[1-9]\d{7,14}$/.test(phone);
    // Prefer the registered email when it exists so an existing independent
    // Nightingale account is linked instead of creating a second phone-only account.
    let deliveryChannel: 'email' | 'phone' = channel === 'phone' && !hasEmail ? 'phone' : 'email';
    if (deliveryChannel === 'email' && !hasEmail && hasPhone) deliveryChannel = 'phone';
    if ((deliveryChannel === 'email' && !hasEmail) || (deliveryChannel === 'phone' && !hasPhone)) {
      await recordRateLimitFailure(admin, buckets); return generic();
    }
    const sent = deliveryChannel === 'email'
      ? await admin.auth.signInWithOtp({ email, options: { shouldCreateUser: true, data: { registration_path: 'institutional_student_activation' } } })
      : await admin.auth.signInWithOtp({ phone, options: { shouldCreateUser: true, data: { registration_path: 'institutional_student_activation' } } });
    if (sent.error) {
      if (deliveryChannel === 'email' && hasPhone) {
        const fallback = await admin.auth.signInWithOtp({ phone, options: { shouldCreateUser: true, data: { registration_path: 'institutional_student_activation' } } });
        if (!fallback.error) deliveryChannel = 'phone';
        else { await recordRateLimitFailure(admin, buckets); return generic(); }
      } else { await recordRateLimitFailure(admin, buckets); return generic(); }
    }
    await recordRateLimitFailure(admin, buckets);
    return generic(deliveryChannel);
  } catch {
    if (buckets.length) { try { await recordRateLimitFailure(admin, buckets); } catch { /* Never log student identifiers or codes. */ } }
    return generic();
  }
});
