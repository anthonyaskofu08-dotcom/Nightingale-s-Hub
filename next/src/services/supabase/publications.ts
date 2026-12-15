import { requireSupabase } from './client';

export type AcademicPublication = {
  id: string;
  title: string;
  publication_type: 'book' | 'journal_article' | 'research_paper' | 'guideline' | 'chapter' | 'other';
  authors: string[];
  publication_year: number | null;
  journal_or_publisher: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  doi: string | null;
  source_url: string | null;
  abstract: string;
  full_text: string;
  subject: string | null;
  publication_status: 'draft' | 'published' | 'withdrawn';
  published_at: string | null;
};

export async function listPublications(includeDrafts = false): Promise<AcademicPublication[]> {
  let query = requireSupabase().from('academic_publications').select('*').order('published_at', { ascending: false, nullsFirst: false }).limit(300);
  if (!includeDrafts) query = query.eq('publication_status', 'published');
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as AcademicPublication[];
}

export async function listSavedPublicationIds(): Promise<string[]> {
  const { data, error } = await requireSupabase().from('student_saved_publications').select('publication_id');
  if (error) throw error;
  return (data ?? []).map((row) => row.publication_id as string);
}

export async function toggleSavedPublication(id: string, saved: boolean): Promise<void> {
  const client = requireSupabase();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in to manage your reading list.');
  const result = saved
    ? await client.from('student_saved_publications').delete().eq('student_id', auth.user.id).eq('publication_id', id)
    : await client.from('student_saved_publications').insert({ student_id: auth.user.id, publication_id: id });
  if (result.error) throw result.error;
}

export async function savePublication(input: Omit<AcademicPublication, 'id' | 'published_at'> & { id?: string }): Promise<void> {
  const client = requireSupabase();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in to manage publications.');
  const row = {
    title: input.title.trim(), publication_type: input.publication_type, authors: input.authors,
    publication_year: input.publication_year, journal_or_publisher: input.journal_or_publisher?.trim() || null,
    volume: input.volume?.trim() || null, issue: input.issue?.trim() || null, pages: input.pages?.trim() || null,
    doi: input.doi?.trim() || null, source_url: input.source_url?.trim() || null,
    abstract: input.abstract.trim(), full_text: input.full_text.trim(), subject: input.subject?.trim() || null,
    publication_status: input.publication_status,
    published_at: input.publication_status === 'published' ? new Date().toISOString() : null,
  };
  const result = input.id
    ? await client.from('academic_publications').update(row).eq('id', input.id)
    : await client.from('academic_publications').insert({ ...row, created_by: auth.user.id });
  if (result.error) throw result.error;
}
