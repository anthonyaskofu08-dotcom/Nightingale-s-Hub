import { preflight, publicError, requireInstitutionPermission, respond, serviceClient } from '../_shared/core.ts';

Deno.serve(async (request) => {
  const option = preflight(request); if (option) return option;
  try {
    const body = await request.json(); const admin = serviceClient();
    const found = await admin.from('institutional_records').select('*').eq('id', String(body.recordId ?? '')).maybeSingle();
    if (!found.data) return respond({ error: 'The record could not be found.' }, 404);
    const permission = found.data.account_type === 'student' ? 'students.manage' : 'staff.manage';
    const { actorId, institutionId } = await requireInstitutionPermission(request, found.data.institution_id, permission);
    const input = body.changes;
    if (!input || typeof input !== 'object' || Array.isArray(input)) return respond({ error: 'Enter valid record corrections.' }, 400);
    const next = { ...found.data.current_data } as Record<string, unknown>;
    for (const key of ['full_name','year_of_study','subjects']) if (key in input) next[key] = String(input[key] ?? '').trim() || null;
    if (found.data.account_type === 'student' && found.data.account_user_id) {
      const requestedEmail = 'official_email' in input ? String(input.official_email ?? '').trim().toLowerCase() : String(found.data.current_data.official_email ?? '');
      const requestedPhoneRaw = ('official_phone' in input ? String(input.official_phone ?? '') : String(found.data.current_data.official_phone ?? '')).trim().replace(/[()\\s-]/g, '');
      const requestedPhone = requestedPhoneRaw ? (requestedPhoneRaw.startsWith('+') ? requestedPhoneRaw : requestedPhoneRaw.startsWith('0') ? '+254' + requestedPhoneRaw.slice(1) : requestedPhoneRaw.startsWith('254') ? '+' + requestedPhoneRaw : requestedPhoneRaw) : '';
      if (requestedEmail !== String(found.data.current_data.official_email ?? '') || requestedPhone !== String(found.data.current_data.official_phone ?? '')) {
        return respond({ error: 'Official contact changes for an activated account require a separately verified contact-update process.' }, 409);
      }
    }
    if ('official_email' in input) {
      const email = String(input.official_email ?? '').trim().toLowerCase();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return respond({ error: 'Enter a valid official email address.' }, 400);
      next.official_email = email || null;
    }
    if ('official_phone' in input) {
      const raw = String(input.official_phone ?? '').trim().replace(/[()\\s-]/g, '');
      const phone = raw ? (raw.startsWith('+') ? raw : raw.startsWith('0') ? '+254' + raw.slice(1) : raw.startsWith('254') ? '+' + raw : raw) : '';
      if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) return respond({ error: 'Enter a valid phone number, preferably with country code.' }, 400);
      next.official_phone = phone || null;
    }
    if (found.data.account_type === 'student' && !next.official_email && !next.official_phone) return respond({ error: 'Every student record needs an official registered email or phone number.' }, 400);
    if ('programme' in input || 'academic_level' in input) {
      if (found.data.account_type === 'student') {
        const [programme, level] = await Promise.all([
          admin.from('programmes').select('id,name').eq('name', String(input.programme ?? found.data.current_data.programme ?? '')).eq('active', true).maybeSingle(),
          admin.from('learning_levels').select('id,name').eq('name', String(input.academic_level ?? found.data.current_data.academic_level ?? '')).eq('active', true).maybeSingle(),
        ]);
        if (!programme.data || !level.data) return respond({ error: 'Choose an active programme and academic level.' }, 400);
        const offering = await admin.from('institution_programme_offerings').select('id').eq('institution_id', institutionId).eq('programme_id', programme.data.id).eq('status', 'active').maybeSingle();
        if (!offering.data) return respond({ error: 'That programme is not offered by this institution.' }, 400);
        next.programme = programme.data.name; next.programme_id = programme.data.id; next.academic_level = level.data.name; next.learning_level_id = level.data.id;
      } else {
        if ('programme' in input) next.programme_responsibility = String(input.programme ?? '').trim() || null;
      }
    }
    if (!String(next.full_name ?? '').trim()) return respond({ error: 'Full name is required.' }, 400);
    const update = await admin.rpc('update_institutional_record', { p_actor_id: actorId, p_record_id: found.data.id, p_next_data: next });
    if (update.error) return respond({ error: 'The record could not be updated and audited.' }, 409);
    return respond({ ...update.data, linkedAccountAccessChanged: false });
  } catch (error) { return publicError(error); }
});
