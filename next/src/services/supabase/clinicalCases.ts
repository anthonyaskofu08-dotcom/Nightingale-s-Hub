import { requireSupabase } from './client';

export type ClinicalCase = {
  id: string;
  title: string;
  summary: string;
  scenario_markdown: string;
  subject: string;
  programme_level: string | null;
  topic: string | null;
  learning_outcomes: string[];
  reflection_prompts: string[];
  publication_status: 'draft' | 'published' | 'withdrawn';
  published_at: string | null;
};

export type CaseWork = { case_study_id: string; answers: Record<string, string>; status: 'in_progress' | 'completed'; updated_at: string };

export async function listClinicalCases(includeDrafts = false): Promise<ClinicalCase[]> {
  let query = requireSupabase().from('clinical_case_studies').select('*').order('updated_at', { ascending: false }).limit(200);
  if (!includeDrafts) query = query.eq('publication_status', 'published');
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ClinicalCase[];
}

export async function listMyCaseWork(): Promise<CaseWork[]> {
  const { data, error } = await requireSupabase().from('student_case_study_work').select('case_study_id,answers,status,updated_at');
  if (error) throw error;
  return (data ?? []) as CaseWork[];
}

export async function saveCaseWork(caseId: string, answers: Record<string, string>, completed = false): Promise<void> {
  const { error } = await requireSupabase().rpc('save_case_study_work', {
    p_case_id: caseId,
    p_answers: answers,
    p_status: completed ? 'completed' : 'in_progress',
  });
  if (error) throw error;
}

export async function saveClinicalCase(input: Omit<ClinicalCase, 'id' | 'published_at'> & { id?: string }): Promise<void> {
  const client = requireSupabase();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in to manage clinical cases.');
  const record = {
    title: input.title.trim(), summary: input.summary.trim(), scenario_markdown: input.scenario_markdown.trim(),
    subject: input.subject.trim(), programme_level: input.programme_level?.trim() || null, topic: input.topic?.trim() || null,
    learning_outcomes: input.learning_outcomes, reflection_prompts: input.reflection_prompts,
    publication_status: input.publication_status,
    published_at: input.publication_status === 'published' ? new Date().toISOString() : null,
  };
  const result = input.id
    ? await client.from('clinical_case_studies').update(record).eq('id', input.id)
    : await client.from('clinical_case_studies').insert({ ...record, created_by: auth.user.id });
  if (result.error) throw result.error;
}
