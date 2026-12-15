import { requireSupabase } from './client';

export type LearningActivity = {
  id: string;
  activity_type: 'resource_opened' | 'assignment_submitted' | 'assignment_feedback' | 'assessment_submitted' | 'assessment_results';
  title: string;
  entity_id: string | null;
  occurred_at: string;
};

export async function listMyLearningActivity(): Promise<LearningActivity[]> {
  const { data, error } = await requireSupabase()
    .from('student_learning_activity')
    .select('id,activity_type,title,entity_id,occurred_at')
    .order('occurred_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as LearningActivity[];
}

export async function recordResourceOpened(resourceId: string): Promise<void> {
  const { error } = await requireSupabase().rpc('record_student_resource_open', { p_resource_id: resourceId });
  if (error) throw error;
}
