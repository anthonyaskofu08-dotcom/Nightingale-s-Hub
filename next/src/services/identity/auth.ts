import type { Session, User } from '@supabase/supabase-js';
import { requireSupabase } from '../supabase/client';

export type AccountRole = 'independent_student' | 'independent_lecturer' | 'independent_staff' | 'institution_staff' | 'institutional_student' | 'tutor' | 'lecturer' | 'institution_admin' | 'institution_finance' | 'global_admin';
export type AcademicChoice = { programmeId: string; learningLevelId: string };



export async function registerIndependentLecturer(input: { name: string; email: string; password: string }) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      emailRedirectTo: `${window.location.origin}/`,
      data: {
        display_name: input.name.trim(),
        registration_path: 'independent_lecturer',
      },
    },
  });
  if (error) throw error;
  if (data.session) {
    const { error: completionError } = await client.rpc('complete_independent_lecturer_registration');
    if (completionError) throw completionError;
  }
  return data;
}

export async function registerIndependentStaff(input: { name: string; email: string; password: string }) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      emailRedirectTo: `${window.location.origin}/`,
      data: {
        display_name: input.name.trim(),
        registration_path: 'independent_staff',
      },
    },
  });
  if (error) throw error;
  if (data.session) {
    const { error: completionError } = await client.rpc('complete_independent_staff_registration');
    if (completionError) {
      if (completionError.code === 'PGRST202' || completionError.code === '42883' || completionError.code === '42P01') {
        throw new Error('School staff registration is not enabled in the connected database yet. The staff delegation migration must be applied first.');
      }
      throw completionError;
    }
  }
  return data;
}

export async function registerIndependentStudent(input: { name: string; email: string; password: string } & AcademicChoice) {
  const client = requireSupabase();

  const { data, error } = await client.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      emailRedirectTo: `${window.location.origin}/`,
      data: {
        display_name: input.name.trim(),
        registration_path: 'independent_student',
        programme_id: input.programmeId,
        learning_level_id: input.learningLevelId
      }
    },
  });

  if (error) throw error;

  if (data.user && data.session) {
    const { error: profileError } = await client.functions.invoke('complete-independent-registration', {
      body: {
        programmeId: input.programmeId,
        learningLevelId: input.learningLevelId
      },
    });

    if (profileError) throw profileError;
  }

  return data;
}


export async function registerInstitutionApplicant(input: { institutionName: string; institutionType: string; location: string; officialContact: string; applicantName: string; email: string; password: string }) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signUp({ email: input.email.trim(), password: input.password, options: { emailRedirectTo: `${window.location.origin}/`, data: {
    display_name: input.applicantName.trim(), registration_path: 'institution_applicant',
    institution_application: { institution_name: input.institutionName.trim(), institution_type: input.institutionType.trim(), location: input.location.trim(), official_contact: input.officialContact.trim() },
  } } });
  if (error) throw error;
  if (data.session) {
    const { error: submitError } = await client.functions.invoke('submit-institution-registration', { body: {} });
    if (submitError) throw submitError;
  }
  return data;
}

export async function loginIndependent(email: string, password: string) {
  const { data, error } = await requireSupabase().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  return data;
}

export async function loginInstitutional(input: { institutionId?: string; schoolCode?: string; identifier: string; accountType: 'student' | 'tutor'; password: string }) {
  const { data, error } = await requireSupabase().functions.invoke('institutional-login', { body: input });
  if (error) throw error;
  if (!data?.access_token || !data?.refresh_token) throw new Error('Unable to sign in with those details.');
  const { data: sessionData, error: sessionError } = await requireSupabase().auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
  if (sessionError) throw sessionError;
  return sessionData;
}

export async function requestStudentActivation(input: { schoolCode: string; admissionNumber: string; channel: 'email' | 'phone' }) {
  const { data, error } = await requireSupabase().functions.invoke('request-student-activation', { body: input });
  if (error) throw error;
  return data;
}

export async function completeStudentActivation(input: { schoolCode: string; admissionNumber: string; channel: 'email' | 'phone'; code: string; password: string }) {
  const { data, error } = await requireSupabase().functions.invoke('complete-student-activation', { body: input });
  if (error) throw error;
  if (!data?.access_token || !data?.refresh_token) throw new Error('The activation code could not be verified.');
  const { data: sessionData, error: sessionError } = await requireSupabase().auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
  if (sessionError) throw sessionError;
  return sessionData.session;
}

export async function loginSchoolStaff(input: { schoolCode: string; staffNumber: string; password: string }) {
  const { data, error } = await requireSupabase().functions.invoke('institutional-login', {
    body: {
      accountType: 'staff',
      schoolCode: input.schoolCode.trim().toUpperCase(),
      staffNumber: input.staffNumber.trim(),
      password: input.password,
    },
  });
  if (error) {
    const details = error as unknown as { context?: { status?: number }; code?: string };
    if (details.context?.status === 404 || details.code === 'NOT_FOUND') {
      throw new Error('School staff sign-in is not enabled in the connected backend yet. The staff migration and institutional-login function must be deployed first.');
    }
    throw error;
  }
  if (!data?.access_token || !data?.refresh_token) throw new Error('Those school staff details could not be verified.');
  const { data: sessionData, error: sessionError } = await requireSupabase().auth.setSession({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
  });
  if (sessionError) throw sessionError;
  return sessionData;
}

export async function redeemInstitutionalInvitation(input: { token: string; identifier: string; password: string }) {
  const { data, error } = await requireSupabase().functions.invoke('redeem-institutional-invitation', { body: input });
  if (error) throw error;
  if (data?.access_token && data?.refresh_token) {
    const { data: sessionData, error: sessionError } = await requireSupabase().auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
    if (sessionError) throw sessionError;
    return sessionData;
  }
  return data;
}

export async function linkIndependentAccount(input: { token: string; identifier: string }) {
  const { data, error } = await requireSupabase().functions.invoke('link-existing-institutional-account', { body: input });
  if (error) throw error;
  return data;
}

export async function createInstitutionalRecord(input: Record<string, unknown>) {
  const { data, error } = await requireSupabase().functions.invoke('create-institutional-record', { body: input });
  if (error) throw error;
  return data;
}

export async function lookupInstitutionalRecord(input: { institutionId: string; accountType: 'student' | 'tutor'; identifier: string }) {
  const { data, error } = await requireSupabase().functions.invoke('lookup-institutional-record', { body: input });
  if (error) throw error;
  return data as { found: boolean; record?: { id: string; account_type: string; identifier: string; original_data: Record<string, unknown>; current_data: Record<string, unknown>; verified_data: Record<string, unknown> | null; verification_status: string; account_user_id: string | null; access_status: 'pending_activation' | 'active' | 'suspended' | 'revoked'; updated_at: string } };
}

export async function getTutorIdSettings(institutionId: string) {
  const { data, error } = await requireSupabase().functions.invoke('manage-tutor-id', { body: { action: 'get-settings', institutionId } });
  if (error) throw error;
  return data as { prefix: string; sequenceWidth: number };
}

export async function allocateTutorId(input: { institutionId: string; prefix: string }) {
  const { data, error } = await requireSupabase().functions.invoke('manage-tutor-id', { body: { ...input, action: 'allocate' } });
  if (error) throw error;
  return data as { identifier: string };
}

export async function verifyInstitutionalRecord(recordId: string) {
  const { data, error } = await requireSupabase().functions.invoke('verify-institutional-record', { body: { recordId } });
  if (error) throw error;
  return data;
}

export async function manageInstitutionalStudentStatus(input: { institutionId: string; recordId: string; action: 'suspend' | 'reinstate' | 'revoke'; reason: string }) {
  const { data, error } = await requireSupabase().functions.invoke('manage-institutional-student-status', { body: input });
  if (error) throw error;
  return data as { success: boolean; accessStatus: 'active' | 'suspended' | 'revoked' };
}

export async function updateInstitutionalRecord(recordId: string, changes: Record<string, unknown>) {
  const { data, error } = await requireSupabase().functions.invoke('update-institutional-record', { body: { recordId, changes } });
  if (error) throw error;
  return data;
}

export async function syncTutorAuthorizations(recordId: string) {
  const { data, error } = await requireSupabase().functions.invoke('sync-tutor-authorizations', { body: { recordId } });
  if (error) throw error;
  return data;
}

export async function createInstitutionalInvitation(input: Record<string, unknown>) {
  const { data, error } = await requireSupabase().functions.invoke('create-institutional-invitation', { body: input });
  if (error) throw error;
  return data;
}

export async function importInstitutionRecords(input: { records: Record<string, unknown>[]; importName: string; institutionId: string; clientImportId: string; chunkIndex: number }) {
  const { data, error } = await requireSupabase().functions.invoke('import-institution-records', { body: input });
  if (error) throw error;
  return data;
}

export async function applyInstitutionImport(batchId: string, acceptedRowIds: string[], institutionId: string) {
  const { data, error } = await requireSupabase().functions.invoke('apply-institutional-import', { body: { batchId, acceptedRowIds, institutionId } });
  if (error) throw error;
  return data;
}

export async function getInstitutionImportRows(batchId: string) {
  const { data, error } = await requireSupabase().from('institutional_import_rows').select('id,batch_id,row_number,proposed_data,review_status,conflict_reason').eq('batch_id', batchId).order('row_number');
  if (error) throw error;
  return data ?? [];
}

export async function getPendingInstitutionImportBatches(institutionId: string) {
  const { data, error } = await requireSupabase().from('institutional_import_batches').select('id').eq('institution_id', institutionId).eq('status', 'review').order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []).map((row) => row.id as string);
}

export type InstitutionRecord = {
  id: string;
  institution_id: string;
  account_type: string;
  identifier: string;
  current_data: Record<string, unknown>;
  verification_status: string;
  account_user_id: string | null;
  access_status: 'pending_activation' | 'active' | 'suspended' | 'revoked';
  updated_at: string;
};

export async function getInstitutionRecords(institutionId: string): Promise<InstitutionRecord[]> {
  const { data, error } = await requireSupabase().from('institutional_records').select('id,institution_id,account_type,identifier,current_data,verification_status,account_user_id,access_status,updated_at').eq('institution_id', institutionId).order('updated_at', { ascending: false }).limit(500);
  if (error) throw error;
  return (data ?? []) as unknown as InstitutionRecord[];
}

export async function getInstitutionalInvitations(institutionId: string) {
  const client = requireSupabase();
  const [invites, setups] = await Promise.all([
    client.from('institutional_invitations').select('id,institution_id,record_id,account_type,intended_identifier,expires_at,consumed_at,revoked_at,created_at').eq('institution_id', institutionId).order('created_at', { ascending: false }).limit(200),
    client.from('institutional_account_tokens').select('id,institution_id,record_id,expires_at,consumed_at,revoked_at,created_at').eq('institution_id', institutionId).order('created_at', { ascending: false }).limit(200),
  ]);
  if (invites.error) throw invites.error;
  if (setups.error) throw setups.error;
  return [
    ...(invites.data ?? []).map((item) => ({ ...item, kind: 'invitation' as const, label: `${item.account_type} · ${item.intended_identifier}` })),
    ...(setups.data ?? []).map((item) => ({ ...item, kind: 'setup' as const, label: 'Administrator-created setup link' })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function revokeInstitutionalInvitation(id: string, kind: 'invitation' | 'setup') {
  const { data, error } = await requireSupabase().functions.invoke('revoke-institutional-invitation', { body: { id, kind } });
  if (error) throw error;
  return data;
}

export async function issueInstitutionalRecoveryLink(input: { institutionId: string; accountType: 'student' | 'tutor'; identifier: string; identityVerified: boolean; verificationMethod: string; caseReference: string }) {
  const { data, error } = await requireSupabase().functions.invoke('institutional-recovery-link', { body: input });
  if (error) throw error;
  return data;
}

export async function reviewInstitutionalRecovery(requestId: string, action: 'escalate' | 'close', evidenceMethod: string, evidenceReference: string) {
  const { data, error } = await requireSupabase().functions.invoke('review-institutional-recovery', { body: { requestId, action, evidenceMethod, evidenceReference } });
  if (error) throw error;
  return data;
}

export type InstitutionStaffAccess = {
  id: string;
  institution_id: string;
  user_id: string;
  access_profile: 'registrar' | 'head_of_department' | 'examinations_officer' | 'finance_officer' | 'student_affairs_officer' | 'matron' | 'timetable_coordinator' | 'principal' | 'deputy_principal' | 'clinical_instructor' | 'clinical_placement_coordinator' | 'skills_lab_instructor' | 'research_coordinator' | 'quality_assurance_officer' | 'ict_technician' | 'librarian' | 'procurement_officer' | 'human_resources_officer' | 'secretary' | 'stores_officer' | 'maintenance_officer' | 'security_officer' | 'groundskeeper' | 'driver';
  role_title: string;
  staff_number?: string | null;
  programme_id: string | null;
  status: 'active' | 'revoked';
  created_at: string;
  email?: string;
  display_name?: string;
};

function isMissingStaffAccessTable(error: { code?: string } | null | undefined) {
  return Boolean(error && (error.code === 'PGRST205' || error.code === '42P01'));
}

export async function getMyInstitutionStaffAccess() {
  const { data, error } = await requireSupabase()
    .from('institution_staff_access')
    .select('id,institution_id,user_id,access_profile,role_title,programme_id,status,created_at')
    .eq('status', 'active');
  if (isMissingStaffAccessTable(error)) return [] as InstitutionStaffAccess[];
  if (error) throw error;
  return (data ?? []) as InstitutionStaffAccess[];
}

export async function getInstitutionStaffAccess(institutionId: string) {
  const { data, error } = await requireSupabase().rpc('list_institution_staff_access', { p_institution_id: institutionId });
  if (error) throw error;
  return (data ?? []) as InstitutionStaffAccess[];
}

export type InstitutionStaffDirectoryEntry = {
  user_id: string;
  staff_number: string;
  email: string;
  display_name: string;
  department: string;
  job_title: string;
  status: 'active' | 'inactive' | 'suspended';
  responsibilities: string[];
  staff_category: 'teaching' | 'non_teaching';
  assigned_role: string | null;
};

export async function getInstitutionStaffDirectory(institutionId: string) {
  const { data, error } = await requireSupabase().rpc('list_institution_staff_directory', {
    p_institution_id: institutionId,
  });
  if (error) throw error;
  return (data ?? []) as InstitutionStaffDirectoryEntry[];
}

export async function allocateInstitutionStaffNumber(input: {
  institutionId: string;
  userId: string;
  department?: string;
  jobTitle?: string;
}) {
  const { data, error } = await requireSupabase().rpc('allocate_institution_staff_number', {
    p_institution_id: input.institutionId,
    p_user_id: input.userId,
    p_department: input.department ?? null,
    p_job_title: input.jobTitle ?? null,
  });
  if (error) throw error;
  return String(data);
}

export type AvailableStaffAccessProfile = {
  access_profile: InstitutionStaffAccess['access_profile'];
  label: string;
  description: string;
};

export async function getAvailableInstitutionStaffProfiles(institutionId: string) {
  const { data, error } = await requireSupabase().rpc('list_available_institution_staff_profiles', {
    p_institution_id: institutionId,
  });
  if (error) throw error;
  return (data ?? []) as AvailableStaffAccessProfile[];
}

export async function lookupAssignableInstitutionStaff(institutionId: string, email: string) {
  const { data, error } = await requireSupabase().rpc('find_assignable_institution_staff', {
    p_institution_id: institutionId,
    p_email: email.trim(),
  });
  if (error) throw error;
  return (data?.[0] ?? null) as { user_id: string; email: string; display_name: string; account_role: string } | null;
}

export async function manageInstitutionStaffAccess(input: {
  action: 'grant' | 'revoke';
  institutionId: string;
  userId: string;
  accessProfile: InstitutionStaffAccess['access_profile'];
  roleTitle?: string;
  programmeId?: string | null;
}) {
  const { data, error } = await requireSupabase().rpc('manage_institution_staff_access', {
    p_action: input.action,
    p_institution_id: input.institutionId,
    p_user_id: input.userId,
    p_access_profile: input.accessProfile,
    p_role_title: input.roleTitle ?? null,
    p_programme_id: input.programmeId ?? null,
  });
  if (error) throw error;
  return data;
}

export type InstitutionStaffAppointmentInput = { appointment: InstitutionStaffAccess['access_profile']; programmeId?: string | null; title?: string };

export async function manageInstitutionStaffAppointment(input: { action: 'grant' | 'revoke'; institutionId: string; userId: string; appointment: InstitutionStaffAccess['access_profile']; roleTitle?: string; programmeId?: string | null }) {
  const { data, error } = await requireSupabase().rpc('manage_institution_staff_appointment', {
    p_action: input.action, p_institution_id: input.institutionId, p_user_id: input.userId,
    p_appointment: input.appointment, p_role_title: input.roleTitle ?? null, p_programme_id: input.programmeId ?? null,
  });
  if (error) throw error;
  return data;
}

export type InstitutionStaffInvitation = {
  id: string;
  email: string;
  staff_number: string;
  staff_category: 'teaching' | 'non_teaching';
  teaching_role: 'tutor' | null;
  access_profile: InstitutionStaffAccess['access_profile'] | null;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expires_at: string;
  created_at: string;
};

export async function createInstitutionStaffInvitation(input: {
  institutionId: string;
  email: string;
  displayName: string;
  staffCategory: 'teaching' | 'non_teaching';
  teachingRole?: 'tutor';
  accessProfile?: InstitutionStaffAccess['access_profile'];
  appointments?: InstitutionStaffAppointmentInput[];
  programmeId?: string;
  department?: string;
  jobTitle?: string;
}) {
  const { data, error } = await requireSupabase().functions.invoke('create-institution-staff-invitation', { body: input });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data as { status: 'invited' | 'active'; staffNumber: string; expiresAt?: string };
}

export async function getInstitutionStaffInvitations(institutionId: string) {
  const { data, error } = await requireSupabase().from('institution_staff_invitations')
    .select('id,email,staff_number,staff_category,teaching_role,access_profile,status,expires_at,created_at')
    .eq('institution_id', institutionId).order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as InstitutionStaffInvitation[];
}

export async function revokeInstitutionStaffInvitation(institutionId: string, invitationId: string) {
  const { data, error } = await requireSupabase().functions.invoke('revoke-institution-staff-invitation', {
    body: { institutionId, invitationId },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function getInstitutionAdminInstitutions() {
  const client = requireSupabase();
  const [roles, delegated] = await Promise.all([
    client.from('role_assignments').select('institution_id').in('role', ['institution_admin','institution_staff','tutor','lecturer']).eq('status', 'active'),
    client.from('institution_staff_access').select('institution_id').eq('status', 'active'),
  ]);
  if (roles.error) throw roles.error;
  if (delegated.error && !isMissingStaffAccessTable(delegated.error)) throw delegated.error;
  const ids = [...new Set([
    ...(roles.data ?? []).map((row) => row.institution_id),
    ...(!delegated.error ? (delegated.data ?? []).map((row) => row.institution_id) : []),
  ].filter((id): id is string => Boolean(id)))];
  if (!ids.length) return [];
  const { data, error } = await client.from('institutions').select('id,name').in('id', ids);
  if (error) throw error;
  return data ?? [];
}

export async function getInstitutionProfile(institutionId: string) {
  const client = requireSupabase();
  const { data, error } = await client.from('institutions')
    .select('id,name,institution_type,location,official_contact,school_code,status')
    .eq('id', institutionId).single();
  if (!error) return data;
  if (error.code !== 'PGRST204' && error.code !== '42703') throw error;
  const fallback = await client.from('institutions')
    .select('id,name,institution_type,location,official_contact,status')
    .eq('id', institutionId).single();
  if (fallback.error) throw fallback.error;
  return { ...fallback.data, school_code: '' };
}

export async function saveInstitutionProfile(input: { institutionId: string; location: string; officialContact: string }) {
  const { data, error } = await requireSupabase().functions.invoke('update-institution-profile', { body: input });
  if (error) throw error;
  return data;
}

export async function getInstitutionProgrammeData(institutionId: string) {
  const client = requireSupabase();
  const [catalogue, offerings] = await Promise.all([
    client.from('programmes').select('id,name').eq('active', true).order('name'),
    client.from('institution_programme_offerings').select('id,programme_id,status,programmes(name)').eq('institution_id', institutionId).order('programme_id'),
  ]);
  if (catalogue.error) throw catalogue.error;
  if (offerings.error) throw offerings.error;
  return { catalogue: catalogue.data ?? [], offerings: offerings.data ?? [] };
}

export async function manageInstitutionProgramme(input: { institutionId: string; action: 'add' | 'activate' | 'deactivate'; programmeId?: string; offeringId?: string }) {
  const { data, error } = await requireSupabase().functions.invoke('manage-institution-programme', { body: input });
  if (error) throw error;
  return data;
}

export async function manageAcademicCatalogue(input: { kind: 'programme' | 'level'; action: 'add' | 'activate' | 'deactivate'; name?: string; id?: string; sortOrder?: number }) {
  const { data, error } = await requireSupabase().functions.invoke('manage-academic-catalogue', { body: input });
  if (error) throw error;
  return data;
}

export async function listLearningLevels() {
  const { data, error } = await requireSupabase().from('learning_levels').select('id,name,sort_order,active').order('sort_order');
  if (error) throw error;
  return data ?? [];
}

export async function requestPasswordRecovery(email: string) {
  const { error } = await requireSupabase().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/reset-password` });
  if (error) throw error;
}

export async function updateRecoveredPassword(password: string) {
  const client = requireSupabase();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session) throw new Error('Your recovery session is missing or expired. Request a new password reset link.');
  const { error } = await client.auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut() {
  const { error } = await requireSupabase().auth.signOut();
  if (error) throw error;
}

export type AuthSnapshot = { user: User | null; session: Session | null };
