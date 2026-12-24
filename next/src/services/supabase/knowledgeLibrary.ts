import { requireSupabase } from './client';

export type KnowledgeResource = {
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
  privacy_check_status: string;
  source_check_status: string;
  quality_check_status: string;
  publication_status: 'draft' | 'published' | 'withdrawn';
  publication_block_reason: string | null;
  generation_provider: string | null;
  generation_model: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  contributor: string;
  provenance?: Array<{
    source_kind: string;
    source_reference: string | null;
    source_title: string | null;
    source_license: string | null;
    permission_status: string;
    verification_status: string;
  }>;
};

export type KnowledgeResourceInput = Pick<
  KnowledgeResource,
  'title' | 'slug' | 'summary' | 'content_markdown' |
  'resource_type' | 'subject' | 'programme_level' | 'concepts'
>;

async function invokeManagement<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireSupabase().functions.invoke(
    'manage-knowledge-library',
    { body },
  );

  if (error) {
    const context = (error as { context?: { error?: string; message?: string } }).context;
    throw new Error(context?.error || context?.message || error.message);
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Invalid Knowledge Library response.');
  }

  if ('error' in data && typeof data.error === 'string') {
    throw new Error(data.error);
  }

  return data as T;
}

export async function listKnowledgeResources(): Promise<KnowledgeResource[]> {
  const result = await invokeManagement<{ resources?: KnowledgeResource[] }>({
    action: 'list',
  });
  return Array.isArray(result.resources) ? result.resources : [];
}

export async function updateKnowledgeResource(
  resourceId: string,
  input: KnowledgeResourceInput,
): Promise<void> {
  await invokeManagement({ action: 'update', resourceId, ...input });
}

export async function withdrawKnowledgeResource(resourceId: string): Promise<void> {
  await invokeManagement({ action: 'withdraw', resourceId });
}

export async function deleteKnowledgeResource(resourceId: string): Promise<void> {
  await invokeManagement({ action: 'delete', resourceId });
}

export type KnowledgePublicationReview = {
  privacy: boolean;
  sourceRights: boolean;
  medicalRelevance: boolean;
  educationalValue: boolean;
  clinicalSafety: boolean;
};

export async function publishKnowledgeResource(
  resourceId: string,
  review: KnowledgePublicationReview,
): Promise<void> {
  await invokeManagement({
    action: 'publish',
    resourceId,
    review,
  });
}
