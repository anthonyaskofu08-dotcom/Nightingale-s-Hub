import { requireSupabase } from './client';

export type StudentWorkspaceNote = {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
};

async function currentOwnerId() {
  const { data, error } = await requireSupabase().auth.getUser();
  if (error) throw error;
  if (!data.user) throw new Error('Sign in to access your private study notes.');
  return data.user.id;
}

export async function listStudentWorkspaceNotes(): Promise<StudentWorkspaceNote[]> {
  const ownerId = await currentOwnerId();
  const { data, error } = await requireSupabase()
    .from('study_workspace_notes')
    .select('id,title,content,updated_at')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false });

  if (error) throw error;

  return (data ?? []).map((note) => ({
    id: note.id,
    title: note.title,
    content: note.content,
    updatedAt: note.updated_at,
  }));
}

export async function createStudentWorkspaceNote(input: {
  title: string;
  content: string;
}): Promise<StudentWorkspaceNote> {
  const ownerId = await currentOwnerId();
  const { data, error } = await requireSupabase()
    .from('study_workspace_notes')
    .insert({ owner_id: ownerId, title: input.title.trim(), content: input.content.trim() })
    .select('id,title,content,updated_at')
    .single();

  if (error) throw error;

  return {
    id: data.id,
    title: data.title,
    content: data.content,
    updatedAt: data.updated_at,
  };
}

export async function deleteStudentWorkspaceNote(noteId: string): Promise<void> {
  const ownerId = await currentOwnerId();
  const { error } = await requireSupabase()
    .from('study_workspace_notes')
    .delete()
    .eq('id', noteId)
    .eq('owner_id', ownerId);

  if (error) throw error;
}
