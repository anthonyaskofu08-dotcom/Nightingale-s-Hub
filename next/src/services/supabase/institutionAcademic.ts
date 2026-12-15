import { requireSupabase } from './client';

export type AcademicUnit = { id: string; code: string; name: string; description: string; subject_area: string; programme_id: string; learning_level_id: string; default_year_of_study: number | null };
export type AcademicTerm = { id: string; academic_year: string; semester: string; starts_on: string | null; ends_on: string | null; status: 'planned' | 'active' | 'closed' };
export type UnitOffering = { id: string; institution_id: string; academic_term_id: string; academic_unit_id: string; programme_id: string; learning_level_id: string; year_of_study: number; class_name: string; status: 'active' | 'closed'; academic_units: { code: string; name: string }; institution_academic_terms: { academic_year: string; semester: string }; programmes: { name: string }; learning_levels: { name: string } };
export type InstitutionalAccount = { user_id: string; identifier: string; name: string; role: 'student' | 'lecturer' };
export type MyTeachingUnit = { id: string; unit_offering_id: string; institution_unit_offerings: UnitOffering };
export type MyStudentUnit = { id: string; status: string; unit_offering_id: string; institution_unit_offerings: UnitOffering };
export type AllocatedStudent = { student_user_id: string; admission_number: string; display_name: string; enrolment_status: string };
export type HistoricalAcademicResult = { id: string; institution_id: string; student_id: string; unit_code: string; unit_name: string; academic_year: string; semester: string; score: number | null; maximum_score: number | null; grade: string; credits: number | null; source_reference: string; supersedes_id: string | null; recorded_at: string };

const offeringFields = 'id,institution_id,academic_term_id,academic_unit_id,programme_id,learning_level_id,year_of_study,class_name,status,academic_units(code,name),institution_academic_terms(academic_year,semester),programmes(name),learning_levels(name)';

export async function listMyTeachingUnits(): Promise<MyTeachingUnit[]> {
  const { data, error } = await requireSupabase().from('lecturer_unit_allocations')
    .select(`id,unit_offering_id,institution_unit_offerings(${offeringFields})`)
    .eq('status', 'active').order('allocated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as MyTeachingUnit[];
}

export async function listMyStudentUnits(): Promise<MyStudentUnit[]> {
  const { data, error } = await requireSupabase().from('student_unit_enrolments')
    .select(`id,status,unit_offering_id,institution_unit_offerings(${offeringFields})`)
    .in('status', ['enrolled','completed']).order('enrolled_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as MyStudentUnit[];
}

export async function listMyStudentUnitHistory(): Promise<MyStudentUnit[]> {
  const { data, error } = await requireSupabase().from('student_unit_enrolments')
    .select(`id,status,unit_offering_id,institution_unit_offerings(${offeringFields})`)
    .in('status', ['enrolled','completed','withdrawn']).order('enrolled_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as MyStudentUnit[];
}

export async function listAllocatedStudents(offeringId: string): Promise<AllocatedStudent[]> {
  const { data, error } = await requireSupabase().rpc('list_my_allocated_students', { p_unit_offering_id: offeringId });
  if (error) throw error;
  return (data ?? []) as AllocatedStudent[];
}

export async function loadInstitutionAcademic(institutionId: string) {
  const client = requireSupabase();
  const [units, terms, offerings, accounts, tutorAuthorizations, enrolments, allocations, historicalResults] = await Promise.all([
    client.from('academic_units').select('id,code,name,description,subject_area,programme_id,learning_level_id,default_year_of_study').eq('active', true).order('code'),
    client.from('institution_academic_terms').select('id,academic_year,semester,starts_on,ends_on,status').eq('institution_id', institutionId).order('starts_on', { ascending: false }),
    client.from('institution_unit_offerings').select('id,academic_term_id,academic_unit_id,programme_id,learning_level_id,year_of_study,class_name,status,academic_units(code,name),institution_academic_terms(academic_year,semester),programmes(name),learning_levels(name)').eq('institution_id', institutionId).order('created_at', { ascending: false }),
    client.from('institutional_records').select('account_type,identifier,account_user_id,current_data').eq('institution_id', institutionId).eq('verification_status', 'verified').not('account_user_id', 'is', null),
    client.from('tutor_authorizations').select('tutor_user_id').eq('institution_id', institutionId).eq('status', 'active'),
    client.from('student_unit_enrolments').select('id,student_id,unit_offering_id,status').eq('institution_id', institutionId),
    client.from('lecturer_unit_allocations').select('id,lecturer_id,unit_offering_id,status').eq('institution_id', institutionId),
    client.from('historical_academic_results').select('id,institution_id,student_id,unit_code,unit_name,academic_year,semester,score,maximum_score,grade,credits,source_reference,supersedes_id,recorded_at').eq('institution_id', institutionId).order('recorded_at', { ascending: false }),
  ]);
  for (const result of [units, terms, offerings, accounts, tutorAuthorizations, enrolments, allocations, historicalResults]) if (result.error) throw result.error;
  const rows = (accounts.data ?? []) as { account_type: string; identifier: string; account_user_id: string; current_data: Record<string, unknown> }[];
  const activeTutorIds = new Set((tutorAuthorizations.data ?? []).map((row) => row.tutor_user_id as string));
  const activeAccounts: InstitutionalAccount[] = rows.flatMap((row) => {
    if (row.account_type !== 'student' && row.account_type !== 'tutor') return [];
    if (row.account_type === 'tutor' && !activeTutorIds.has(row.account_user_id)) return [];
    const fullName = row.current_data.full_name;
    const displayName = (typeof fullName === 'string' && fullName.trim()) || [row.current_data.first_name, row.current_data.middle_name, row.current_data.last_name].filter((value): value is string => typeof value === 'string' && value.trim().length > 0).join(' ') || row.identifier;
    return [{ user_id: row.account_user_id, identifier: row.identifier, name: displayName, role: row.account_type === 'student' ? 'student' : 'lecturer' }];
  });
  return {
    units: (units.data ?? []) as AcademicUnit[], terms: (terms.data ?? []) as AcademicTerm[],
    offerings: (offerings.data ?? []) as unknown as UnitOffering[], accounts: activeAccounts,
    enrolments: enrolments.data ?? [], allocations: allocations.data ?? [], historicalResults: (historicalResults.data ?? []) as HistoricalAcademicResult[],
  };
}

export async function listMyHistoricalAcademicResults(): Promise<HistoricalAcademicResult[]> {
  const { data, error } = await requireSupabase().from('historical_academic_results')
    .select('id,institution_id,student_id,unit_code,unit_name,academic_year,semester,score,maximum_score,grade,credits,source_reference,supersedes_id,recorded_at')
    .order('academic_year', { ascending: false }).order('semester');
  if (error) throw error;
  return (data ?? []) as HistoricalAcademicResult[];
}

export async function recordHistoricalAcademicResult(input: {
  institutionId: string; studentId: string; offeringId: string | null; unitCode: string; unitName: string;
  academicYear: string; semester: string; score: number | null; maximumScore: number | null;
  grade: string; credits: number | null; sourceReference: string; supersedesId?: string | null;
}) {
  const { error } = await requireSupabase().rpc('record_historical_academic_result', {
    p_institution_id: input.institutionId, p_student_id: input.studentId, p_unit_offering_id: input.offeringId,
    p_unit_code: input.unitCode, p_unit_name: input.unitName, p_academic_year: input.academicYear,
    p_semester: input.semester, p_score: input.score, p_maximum_score: input.maximumScore,
    p_grade: input.grade, p_credits: input.credits, p_source_reference: input.sourceReference,
    p_supersedes_id: input.supersedesId ?? null,
  });
  if (error) throw error;
}

export async function createAcademicTerm(input: { institutionId: string; academicYear: string; semester: string; startsOn: string; endsOn: string }) {
  const client = requireSupabase();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in to create an academic term.');
  const { error } = await client.from('institution_academic_terms').insert({ institution_id: input.institutionId, academic_year: input.academicYear.trim(), semester: input.semester.trim(), starts_on: input.startsOn || null, ends_on: input.endsOn || null, created_by: auth.user.id });
  if (error) throw error;
}

export async function createUnitOffering(input: { institutionId: string; termId: string; unit: AcademicUnit; className: string; year: number }) {
  const client = requireSupabase();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in to create a unit offering.');
  const { error } = await client.from('institution_unit_offerings').insert({ institution_id: input.institutionId, academic_term_id: input.termId, academic_unit_id: input.unit.id, programme_id: input.unit.programme_id, learning_level_id: input.unit.learning_level_id, year_of_study: input.year, class_name: input.className.trim(), created_by: auth.user.id });
  if (error) throw error;
}

export async function enrollStudent(input: { institutionId: string; studentId: string; offeringId: string }) {
  const { error } = await requireSupabase().from('student_unit_enrolments').insert({ institution_id: input.institutionId, student_id: input.studentId, unit_offering_id: input.offeringId });
  if (error) throw error;
}

export async function closeStudentUnitEnrolment(enrolmentId: string, status: 'completed' | 'withdrawn') {
  const { error } = await requireSupabase().rpc('transition_student_unit_enrolment', { p_enrolment_id: enrolmentId, p_status: status });
  if (error) throw error;
}

export async function allocateLecturer(input: { institutionId: string; lecturerId: string; offeringId: string }) {
  const client = requireSupabase();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in to allocate a lecturer.');
  const { error } = await client.from('lecturer_unit_allocations').insert({ institution_id: input.institutionId, lecturer_id: input.lecturerId, unit_offering_id: input.offeringId, allocated_by: auth.user.id });
  if (error) throw error;
}
