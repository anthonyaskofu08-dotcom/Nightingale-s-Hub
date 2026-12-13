import { requireSupabase } from './client';

export type ApprovedLearningResource = {
  id: string;
  title: string;
  slug: string;
  summary: string;
  content_markdown: string;
  resource_type: string;
  subject: string | null;
  programme_level: string | null;
  catalogue_path: Record<string, unknown>;
  concepts: string[];
  published_at: string | null;
};

export async function listApprovedLearningResources(): Promise<ApprovedLearningResource[]> {
  const { data, error } = await requireSupabase()
    .from('knowledge_library_resources')
    .select('id,title,slug,summary,content_markdown,resource_type,subject,programme_level,catalogue_path,concepts,published_at')
    .eq('publication_status', 'published')
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(250);
  if (error) throw error;
  return (data ?? []) as ApprovedLearningResource[];
}

export async function listSavedLearningResourceIds(): Promise<string[]> {
  const { data, error } = await requireSupabase()
    .from('student_saved_knowledge_resources')
    .select('resource_id')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row) => row.resource_id as string);
}

export async function saveLearningResource(resourceId: string): Promise<void> {
  const client = requireSupabase();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in to save learning resources.');

  const { error } = await client
    .from('student_saved_knowledge_resources')
    .upsert({ user_id: auth.user.id, resource_id: resourceId }, {
      onConflict: 'user_id,resource_id',
      ignoreDuplicates: true,
    });
  if (error) throw error;
}

export async function unsaveLearningResource(resourceId: string): Promise<void> {
  const { error } = await requireSupabase()
    .from('student_saved_knowledge_resources')
    .delete()
    .eq('resource_id', resourceId);
  if (error) throw error;
}
