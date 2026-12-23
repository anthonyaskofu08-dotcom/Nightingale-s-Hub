import { requireSupabase } from './client';
import { uploadStorageFile, type UploadProgress } from './resumableUpload';

export type TeachingMaterialInstitution = {
  id: string;
  name: string;
};

export type InstitutionTeachingMaterial = {
  id: string;
  institution_id: string;
  uploaded_by: string;
  title: string;
  description: string;
  category: string;
  programme: string | null;
  unit: string | null;
  topic: string | null;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  publication_status: 'draft' | 'published' | 'archived';
  created_at: string;
  updated_at: string;
};

const BUCKET = 'institution-teaching-materials';
const MAX_FILE_BYTES = 50 * 1024 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const MATERIAL_FIELDS =
  'id,institution_id,uploaded_by,title,description,category,programme,unit,topic,file_name,storage_path,mime_type,file_size,publication_status,created_at,updated_at';

export async function listMyTeachingMaterialInstitutions(): Promise<TeachingMaterialInstitution[]> {
  const client = requireSupabase();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in to access teaching materials.');

  const { data: roles, error: rolesError } = await client
    .from('role_assignments')
    .select('institution_id')
    .eq('user_id', auth.user.id)
    .eq('status', 'active')
    .in('role', ['lecturer', 'tutor'])
    .not('institution_id', 'is', null);
  if (rolesError) throw rolesError;

  const institutionIds = [...new Set((roles ?? [])
    .map((row) => row.institution_id as string | null)
    .filter((id): id is string => Boolean(id)))];
  if (!institutionIds.length) return [];

  const { data: memberships, error: membershipError } = await client
    .from('institution_memberships')
    .select('institution_id')
    .eq('user_id', auth.user.id)
    .eq('status', 'active')
    .in('institution_id', institutionIds);
  if (membershipError) throw membershipError;

  const activeIds = [...new Set((memberships ?? []).map((row) => row.institution_id as string))];
  if (!activeIds.length) return [];

  const { data, error } = await client
    .from('institutions')
    .select('id,name')
    .in('id', activeIds)
    .in('status', ['approved', 'published'])
    .order('name');
  if (error) throw error;
  return (data ?? []) as TeachingMaterialInstitution[];
}

export async function listInstitutionTeachingMaterials(): Promise<InstitutionTeachingMaterial[]> {
  const { data, error } = await requireSupabase()
    .from('institution_teaching_materials')
    .select(MATERIAL_FIELDS)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as InstitutionTeachingMaterial[];
}

export async function uploadInstitutionTeachingMaterial(input: {
  file: File;
  institutionId: string;
  title: string;
  description?: string;
  category: string;
  programme?: string;
  unit?: string;
  topic?: string;
  publicationStatus?: 'draft' | 'published';
  onUploadProgress?: UploadProgress;
}): Promise<InstitutionTeachingMaterial> {
  const client = requireSupabase();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Sign in before uploading teaching material.');

  if (!input.institutionId) throw new Error('Choose an authorised institution.');
  if (!input.title.trim()) throw new Error('Enter a title for this teaching material.');
  if (input.file.size <= 0 || input.file.size > MAX_FILE_BYTES) {
    throw new Error('Choose a file no larger than 50 MB.');
  }

  const extension = input.file.name.split('.').pop()?.toLowerCase() ?? '';
  const expectedMime = MIME_BY_EXTENSION[extension];
  if (!expectedMime) {
    throw new Error('Supported formats are PDF, DOCX, PPTX, TXT, JPG, PNG and WEBP.');
  }
  if (input.file.type && input.file.type !== expectedMime) {
    throw new Error('The selected file type does not match its file extension.');
  }

  const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${input.institutionId}/${auth.user.id}/${crypto.randomUUID()}-${safeName}`;
  await uploadStorageFile(client, BUCKET, storagePath, input.file, {
    cacheControl: '3600',
    contentType: expectedMime,
    onProgress: input.onUploadProgress,
  });

  const { data, error: insertError } = await client
    .from('institution_teaching_materials')
    .insert({
      institution_id: input.institutionId,
      uploaded_by: auth.user.id,
      title: input.title.trim(),
      description: (input.description ?? '').trim(),
      category: input.category.trim() || 'Lecture material',
      programme: input.programme?.trim() || null,
      unit: input.unit?.trim() || null,
      topic: input.topic?.trim() || null,
      file_name: input.file.name,
      storage_path: storagePath,
      mime_type: expectedMime,
      file_size: input.file.size,
      publication_status: input.publicationStatus ?? 'published',
    })
    .select(MATERIAL_FIELDS)
    .single();

  if (insertError) {
    const { error: cleanupError } = await client.storage.from(BUCKET).remove([storagePath]);
    if (cleanupError) {
      console.error('Teaching material metadata insert and storage cleanup failed:', cleanupError.message);
    }
    throw insertError;
  }

  return data as InstitutionTeachingMaterial;
}

export async function getInstitutionTeachingMaterialUrl(material: InstitutionTeachingMaterial): Promise<string> {
  const { data, error } = await requireSupabase().storage
    .from(BUCKET)
    .createSignedUrl(material.storage_path, 300);
  if (error) throw error;
  if (!data?.signedUrl) throw new Error('The teaching material could not be opened.');
  return data.signedUrl;
}

export async function deleteInstitutionTeachingMaterial(material: InstitutionTeachingMaterial): Promise<void> {
  const client = requireSupabase();
  const { error: storageError } = await client.storage.from(BUCKET).remove([material.storage_path]);
  if (storageError) throw storageError;

  const { error: rowError } = await client
    .from('institution_teaching_materials')
    .delete()
    .eq('id', material.id);
  if (rowError) throw rowError;
}
