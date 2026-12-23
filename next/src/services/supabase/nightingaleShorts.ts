
import { requireSupabase } from './client';
import { getStableUploadPath, uploadStorageFile, type UploadProgress } from './resumableUpload';

export type ShortsRole = 'student' | 'lecturer' | 'global_admin';
export type ShortsModerationStatus =
  | 'pending'
  | 'processing'
  | 'approved'
  | 'flagged'
  | 'rejected'
  | 'failed';

export type NightingaleShort = {
  id: string;
  ownerId: string;
  uploaderDisplayName: string | null;
  uploaderRole: string | null;
  title: string;
  description: string;
  category: string;
  programme: string | null;
  unit: string | null;
  topic: string | null;
  storagePath: string;
  mimeType: string;
  fileSize: number;
  durationSeconds: number;
  transcript: string | null;
  moderationStatus: ShortsModerationStatus;
  medicalRelevance: 'medical' | 'non_medical' | 'uncertain' | null;
  moderationConfidence: number | null;
  moderationReason: string | null;
  moderationLabels: string[];
  publishedAt: string | null;
  createdAt: string;
  removedAt: string | null;
};

export type ShortInput = Pick<
  NightingaleShort,
  'title' | 'description' | 'category'
> & {
  programme?: string;
  unit?: string;
  topic?: string;
};

const BUCKET = 'nightingale-shorts';
const MAX_FILE_SIZE = 100 * 1024 * 1024;
const ALLOWED_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
];

function mapRow(row: Record<string, unknown>): NightingaleShort {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    uploaderDisplayName: row.uploader_display_name
      ? String(row.uploader_display_name)
      : null,
    uploaderRole: row.uploader_role
      ? String(row.uploader_role)
      : null,
    title: String(row.title),
    description: String(row.description ?? ''),
    category: String(row.category),
    programme: row.programme ? String(row.programme) : null,
    unit: row.unit ? String(row.unit) : null,
    topic: row.topic ? String(row.topic) : null,
    storagePath: String(row.storage_path),
    mimeType: String(row.mime_type),
    fileSize: Number(row.file_size),
    durationSeconds: Number(row.duration_seconds),
    transcript: row.transcript ? String(row.transcript) : null,
    moderationStatus: row.moderation_status as ShortsModerationStatus,
    medicalRelevance:
      (row.medical_relevance as NightingaleShort['medicalRelevance']) ?? null,
    moderationConfidence:
      row.moderation_confidence == null
        ? null
        : Number(row.moderation_confidence),
    moderationReason: row.moderation_reason
      ? String(row.moderation_reason)
      : null,
    moderationLabels: Array.isArray(row.moderation_labels)
      ? row.moderation_labels.map(String)
      : [],
    publishedAt: row.published_at ? String(row.published_at) : null,
    createdAt: String(row.created_at),
    removedAt: row.removed_at ? String(row.removed_at) : null,
  };
}

function safeFilename(name: string) {
  return (
    name.normalize('NFKD')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(-120) || 'video'
  );
}

async function readVideoDuration(file: File): Promise<number> {
  const url = URL.createObjectURL(file);

  try {
    return await new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';

      video.onloadedmetadata = () => {
        if (!Number.isFinite(video.duration)) {
          reject(new Error('The video duration could not be determined.'));
          return;
        }

        resolve(video.duration);
      };

      video.onerror = () => {
        reject(new Error('The selected file is not a readable video.'));
      };

      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function getNightingaleShortsUserId(): Promise<string> {
  const { data, error } = await requireSupabase().auth.getUser();

  if (error) throw error;
  if (!data.user) throw new Error('Sign in to continue.');

  return data.user.id;
}

export async function listNightingaleShorts(
  role: ShortsRole,
): Promise<NightingaleShort[]> {
  const client = requireSupabase();

  if (role === 'global_admin') {
    const { data, error } = await client
      .from('nightingale_shorts')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;

    return (data ?? []).map((row) =>
      mapRow(row as Record<string, unknown>),
    );
  }

  const userId = await getNightingaleShortsUserId();

  const [feed, own] = await Promise.all([
    client
      .from('nightingale_shorts')
      .select('*')
      .eq('moderation_status', 'approved')
      .is('removed_at', null)
      .eq('visibility', 'public')
      .order('published_at', { ascending: false }),

    client
      .from('nightingale_shorts')
      .select('*')
      .eq('owner_id', userId)
      .order('created_at', { ascending: false }),
  ]);

  if (feed.error) throw feed.error;
  if (own.error) throw own.error;

  const rows = new Map<string, Record<string, unknown>>();

  for (const row of [...(feed.data ?? []), ...(own.data ?? [])]) {
    rows.set(String(row.id), row as Record<string, unknown>);
  }

  return [...rows.values()]
    .map(mapRow)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function uploadNightingaleShort(
  file: File,
  input: ShortInput,
  onUploadProgress?: UploadProgress,
) {
  const client = requireSupabase();

  if (!input.title.trim()) {
    throw new Error('Enter a title for your video.');
  }

  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error('Upload an MP4, WebM or MOV video.');
  }

  if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
    throw new Error('Video files must be no larger than 100 MB.');
  }

  const duration = await readVideoDuration(file);

  if (
    !Number.isFinite(duration) ||
    duration < 30 ||
    duration > 300
  ) {
    throw new Error(
      'Videos must be between 30 seconds and 5 minutes long.',
    );
  }

  const { data: auth, error: authError } =
    await client.auth.getUser();

  if (authError) throw authError;
  if (!auth.user) {
    throw new Error('Sign in before uploading a video.');
  }

  // Only active student, teaching and Global Admin roles may contribute.
  const allowedUploaderRoles = [
    'global_admin',
    'lecturer',
    'tutor',
    'institutional_student',
    'independent_student',
  ];
  const { data: roleRows, error: roleError } = await client
    .from('role_assignments')
    .select('role')
    .eq('user_id', auth.user.id)
    .eq('status', 'active')
    .in('role', allowedUploaderRoles);

  if (roleError) throw roleError;

  const activeRoles = new Set((roleRows ?? []).map((row) => String(row.role)));
  const uploaderRole = allowedUploaderRoles.find((candidate) => activeRoles.has(candidate));
  if (!uploaderRole) {
    throw new Error('An active student, tutor, lecturer or Global Administrator account is required to upload a video.');
  }

  const path = getStableUploadPath(BUCKET, auth.user.id, file);

  await uploadStorageFile(client, BUCKET, path, file, {
    cacheControl: '3600',
    contentType: file.type,
    onProgress: onUploadProgress,
  });

  const { data: row, error: insertError } = await client
    .from('nightingale_shorts')
    .insert({
      owner_id: auth.user.id,
      uploader_display_name: String(
        auth.user.user_metadata?.display_name ??
        auth.user.email ??
        'Platform user',
      ),
      uploader_role: uploaderRole,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      programme: input.programme?.trim() || null,
      unit: input.unit?.trim() || null,
      topic: input.topic?.trim() || null,
      storage_path: path,
      mime_type: file.type,
      file_size: file.size,
      duration_seconds: Math.round(duration),
    })
    .select('id')
    .single();

  if (insertError) {
    const { error: cleanupError } = await client.storage
      .from(BUCKET)
      .remove([path]);

    if (cleanupError) {
      throw new Error(
        `The video record could not be created, and its uploaded file could not be cleaned up. Please contact support. Original error: ${insertError.message}`,
      );
    }

    throw insertError;
  }

  // Retry screening once if the first invocation fails.
  // The uploaded video remains private and unpublished unless approved.
  let lastError: string | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data: moderation, error: moderationError } =
      await client.functions.invoke(
        'moderate-nightingale-short',
        { body: { short_id: row.id } },
      );

    if (!moderationError && !moderation?.error) {
      return moderation as {
        success: boolean;
        status: ShortsModerationStatus;
        message: string;
        reason?: string;
      };
    }

    lastError = moderationError?.message ??
      String(moderation?.error ?? 'Screening could not be completed.');

    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }

  throw new Error(
    `Your video has been uploaded and saved, but remains unpublished because automated screening did not complete. Reference: ${row.id}. You can retry screening later. Details: ${lastError}`,
  );
}

export async function getNightingaleShortUrl(
  storagePath: string,
): Promise<string> {
  const { data, error } = await requireSupabase()
    .storage
    .from(BUCKET)
    .createSignedUrl(storagePath, 3600);

  if (error) throw error;

  return data.signedUrl;
}

export async function updateNightingaleShort(
  id: string,
  input: Pick<
    ShortInput,
    'title' | 'description' | 'category' |
    'programme' | 'unit' | 'topic'
  >,
) {
  const { error } = await requireSupabase()
    .from('nightingale_shorts')
    .update({
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      programme: input.programme?.trim() || null,
      unit: input.unit?.trim() || null,
      topic: input.topic?.trim() || null,
    })
    .eq('id', id);

  if (error) throw error;
}

export async function deleteNightingaleShort(id: string) {
  const client = requireSupabase();

  const { data: row, error: readError } = await client
    .from('nightingale_shorts')
    .select('storage_path')
    .eq('id', id)
    .single();

  if (readError) throw readError;

  // Remove the stored video first. Keep its database record if
  // storage cleanup fails so the issue can be investigated.
  const { error: storageError } = await client.storage
    .from(BUCKET)
    .remove([row.storage_path]);

  if (storageError) {
    throw new Error(
      `The video file could not be removed. Its record has been retained. Details: ${storageError.message}`,
    );
  }

  const { error: deleteError } = await client
    .from('nightingale_shorts')
    .delete()
    .eq('id', id);

  if (deleteError) {
    throw new Error(
      `The stored video file was removed, but its database record could not be deleted. Please contact support. Details: ${deleteError.message}`,
    );
  }
}

export async function listSavedNightingaleShortIds(): Promise<string[]> {
  const client = requireSupabase();
  const userId = await getNightingaleShortsUserId();

  const { data, error } = await client
    .from('nightingale_short_saves')
    .select('short_id')
    .eq('user_id', userId);

  if (error) throw error;

  return (data ?? []).map((row) => String(row.short_id));
}

export async function toggleSavedNightingaleShort(
  id: string,
  saved: boolean,
) {
  const client = requireSupabase();
  const userId = await getNightingaleShortsUserId();

  if (saved) {
    const { error } = await client
      .from('nightingale_short_saves')
      .delete()
      .eq('short_id', id)
      .eq('user_id', userId);

    if (error) throw error;
  } else {
    const { error } = await client
      .from('nightingale_short_saves')
      .insert({
        short_id: id,
        user_id: userId,
      });

    if (error) throw error;
  }
}


export type ShortsModerationResult = {
  success: boolean;
  message: string;
  status?: string;
};

export async function retryNightingaleShortModeration(
  shortId: string,
): Promise<ShortsModerationResult> {
  await getNightingaleShortsUserId();

  const { data, error } = await requireSupabase().functions.invoke(
    'moderate-nightingale-short',
    {
      body: { short_id: shortId },
    },
  );

  if (error) {
    return {
      success: false,
      message: error.message || 'The moderation request failed.',
    };
  }

  if (!data?.success) {
    return {
      success: false,
      message:
        data?.error ||
        data?.message ||
        'The video could not be screened. Please try again.',
      status: data?.status,
    };
  }

  return {
    success: true,
    message: data?.message || 'Video moderation request completed.',
    status: data?.status,
  };
}
