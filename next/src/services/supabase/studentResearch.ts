import { requireSupabase } from './client';

export type ResearchReference = {
  id: string;
  author: string;
  year: string;
  title: string;
  source: string;
  doiOrUrl: string;
};
export type ResearchProject = {
  id: string;
  title: string;
  linked_assignment_id: string | null;
  assignment_prompt: string;
  outline: string;
  editor_html: string;
  references_data: ResearchReference[];
  updated_at: string;
};

async function ownerId() {
  const { data, error } = await requireSupabase().auth.getUser();
  if (error) throw error;
  if (!data.user) throw new Error('Sign in to use Assignment Research.');
  return data.user.id;
}

export async function listResearchProjects(): Promise<ResearchProject[]> {
  const userId = await ownerId();
  const { data, error } = await requireSupabase().from('student_research_projects')
    .select('id,title,linked_assignment_id,assignment_prompt,outline,editor_html,references_data,updated_at')
    .eq('owner_id', userId).order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as ResearchProject[];
}

export async function createResearchProject(input: { title: string; prompt: string; linkedAssignmentId?: string | null }): Promise<ResearchProject> {
  const userId = await ownerId();
  const { data, error } = await requireSupabase().from('student_research_projects').insert({
    owner_id: userId,
    title: input.title.trim(),
    assignment_prompt: input.prompt.trim(),
    linked_assignment_id: input.linkedAssignmentId ?? null,
  }).select('id,title,linked_assignment_id,assignment_prompt,outline,editor_html,references_data,updated_at').single();
  if (error) throw error;
  return data as ResearchProject;
}

export async function updateResearchProject(projectId: string, changes: Partial<Pick<ResearchProject, 'title' | 'assignment_prompt' | 'outline' | 'editor_html' | 'references_data'>>): Promise<void> {
  const userId = await ownerId();
  const { error } = await requireSupabase().from('student_research_projects').update(changes)
    .eq('id', projectId).eq('owner_id', userId);
  if (error) throw error;
}

export async function deleteResearchProject(projectId: string): Promise<void> {
  const userId = await ownerId();
  const { error } = await requireSupabase().from('student_research_projects').delete()
    .eq('id', projectId).eq('owner_id', userId);
  if (error) throw error;
}
